import type { ModelInfo, ProviderKind, Reasoning, Settings } from '../types';
import { log } from './log';
import { HttpError, readLines, request } from './net';

const TIMEOUT = 15000;

export function normalizeUrl(input: string): string {
  let url = input.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '').replace(/\/(v1|api)$/i, '');
}

function headers(s: Settings): Record<string, string> {
  const h: Record<string, string> = {};
  if (s.apiKey) h.Authorization = `Bearer ${s.apiKey}`;
  return h;
}

const post = (s: Settings, body: unknown, signal?: AbortSignal): RequestInit => ({
  method: 'POST',
  headers: { ...headers(s), 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal,
});

async function getJson(s: Settings, path: string, quiet = false): Promise<any> {
  const res = await request(
    normalizeUrl(s.serverUrl) + path,
    { headers: headers(s) },
    { timeoutMs: TIMEOUT, quiet },
  );
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    log(quiet ? 'info' : 'error', `${path} did not return JSON. Is this the right server URL?`, text.slice(0, 500));
    throw new Error(`${path} did not return JSON`);
  }
}

async function probe(s: Settings, path: string): Promise<any | null> {
  try {
    return await getJson(s, path, true);
  } catch (e) {
    if (e instanceof HttpError && (e.status === 401 || e.status === 403)) throw e;
    return null;
  }
}

/** Works out what kind of server is at the URL. Throws if nothing answers. */
export async function detect(s: Settings): Promise<ProviderKind> {
  if (!normalizeUrl(s.serverUrl)) throw new Error('Enter a server URL first');
  if (s.serverType !== 'openai') {
    const tags = await probe(s, '/api/tags');
    if (Array.isArray(tags?.models)) return 'ollama';
    if (s.serverType === 'ollama') {
      await getJson(s, '/api/tags'); // logs the real error
      throw new Error('This does not look like an Ollama server');
    }
  }
  const lm = await probe(s, '/api/v1/models');
  if (Array.isArray(lm?.models)) return 'lmstudio';
  const props = await probe(s, '/props');
  if (props?.default_generation_settings) return 'llamacpp';
  const list = await getJson(s, '/v1/models');
  if (!Array.isArray(list?.data)) throw new Error('/v1/models did not return a model list');
  return 'openai';
}

const positive = (n: unknown): number | undefined =>
  typeof n === 'number' && n > 0 ? n : undefined;

async function ollamaModel(s: Settings, id: string): Promise<ModelInfo | null> {
  const info: ModelInfo = { id, vision: null, tools: null, reasoning: null };
  try {
    const res = await request(`${normalizeUrl(s.serverUrl)}/api/show`, post(s, { model: id }), {
      label: `Model details: ${id}`,
      timeoutMs: TIMEOUT,
    });
    const data = await res.json();
    if (Array.isArray(data.capabilities)) {
      // Embedding models cannot chat.
      if (!data.capabilities.includes('completion')) return null;
      info.vision = data.capabilities.includes('vision');
      info.tools = data.capabilities.includes('tools');
      info.reasoning = data.capabilities.includes('thinking');
    }
    const key = Object.keys(data.model_info ?? {}).find((k) => k.endsWith('.context_length'));
    if (key) info.maxContext = positive(data.model_info[key]);
    const params: string = data.parameters ?? '';
    info.defaultContext = positive(Number(params.match(/^num_ctx\s+(\d+)/m)?.[1]));
    info.defaultMaxOutput = positive(Number(params.match(/^num_predict\s+(\d+)/m)?.[1]));
  } catch (e) {
    log('warn', `Could not read details for ${id}; capabilities are unknown`, e);
  }
  return info;
}

/** The context size Ollama actually loaded the model with (depends on the server's VRAM and config). */
export async function ollamaLoadedContext(s: Settings, model: string): Promise<number | undefined> {
  const data = await probe(s, '/api/ps').catch(() => null);
  const found = data?.models?.find((m: any) => m.name === model || m.model === model);
  return positive(found?.context_length);
}

export async function fetchModels(s: Settings, kind: ProviderKind): Promise<ModelInfo[]> {
  if (kind === 'ollama') {
    const tags = await getJson(s, '/api/tags');
    const names: string[] = tags.models.map((m: any) => m.name ?? m.model);
    const models: (ModelInfo | null)[] = [];
    for (let i = 0; i < names.length; i += 4) {
      models.push(...(await Promise.all(names.slice(i, i + 4).map((n) => ollamaModel(s, n)))));
    }
    const usable = models.filter((m): m is ModelInfo => m !== null);
    for (const m of usable) m.defaultContext ??= await ollamaLoadedContext(s, m.id);
    return usable;
  }

  if (kind === 'lmstudio') {
    const data = await getJson(s, '/api/v1/models');
    return data.models
      .filter((m: any) => m.type !== 'embedding')
      .map((m: any): ModelInfo => ({
        id: m.key,
        vision: m.capabilities?.vision ?? null,
        tools: m.capabilities?.trained_for_tool_use ?? null,
        reasoning: m.capabilities ? !!m.capabilities.reasoning : null,
        maxContext: positive(m.max_context_length),
        defaultContext: positive(m.loaded_instances?.[0]?.config?.context_length),
      }));
  }

  const data = await getJson(s, '/v1/models');
  const props = kind === 'llamacpp' ? await probe(s, '/props') : null;
  return data.data.map((m: any): ModelInfo => ({
    id: m.id,
    vision: props?.modalities?.vision ?? null,
    tools: props?.chat_template_caps?.supports_tools ?? null,
    reasoning: null,
    defaultContext: positive(props?.default_generation_settings?.n_ctx),
    maxContext: positive(m.context_length ?? m.max_model_len ?? m.meta?.n_ctx_train),
    defaultMaxOutput: positive(props?.default_generation_settings?.params?.n_predict),
  }));
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export type WireMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string; images?: string[] }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; content: string; callId: string; name: string };

export interface ChatRequest {
  model: string;
  messages: WireMessage[];
  tools?: unknown[];
  contextWindow?: number; // only set when the user overrode it
  maxOutput?: number; // only set when the user overrode it
  /** Only send for models that can reason; some servers reject it otherwise. */
  reasoning?: Reasoning;
  /** Ollama only: seconds to keep the model loaded afterwards (0 = unload now). */
  keepAlive?: number;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onThinking?: (delta: string) => void;
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
  truncated: boolean;
  promptTokens?: number;
}

const RELAY_DONE = '{"relay_done":true}';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends the request through the relay, which keeps generating if this page is suspended
 * (for example Safari in the background). If the connection drops, or the page comes back to
 * the foreground, it reconnects and continues from the last line received.
 */
async function* relayLines(s: Settings, path: string, body: unknown, signal: AbortSignal | undefined, label: string) {
  const relay = s.relayUrl.trim().replace(/\/+$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (s.relayToken) headers.Authorization = `Bearer ${s.relayToken}`;
  if (s.apiKey) headers['X-Upstream-Key'] = s.apiKey;
  let jobId = '';
  let received = 0;
  let failures = 0;
  try {
    for (;;) {
      const attempt = new AbortController();
      const onUser = () => attempt.abort();
      const onVisible = () => {
        // Connections often die silently while suspended. Replace this one.
        if (document.visibilityState === 'visible' && jobId) attempt.abort();
      };
      signal?.addEventListener('abort', onUser);
      document.addEventListener('visibilitychange', onVisible);
      try {
        const res = jobId
          ? await request(`${relay}/jobs/${jobId}?from=${received}`, { headers, signal: attempt.signal }, { label: 'Resume reply', quiet: true, timeoutMs: 20000 })
          : await request(`${relay}/jobs`, { method: 'POST', headers, body: JSON.stringify({ path, body }), signal: attempt.signal }, { label, privateBody: true });
        jobId ||= res.headers.get('X-Job-Id') ?? '';
        if (!jobId) throw new Error('The relay did not return a job id. Is the relay URL correct?');
        for await (const line of readLines(res)) {
          if (line === RELAY_DONE) return;
          received++;
          failures = 0;
          yield line;
        }
        throw new Error('Relay stream ended before the reply was complete');
      } catch (e) {
        if (signal?.aborted) throw e;
        if (!jobId || (e as { status?: number }).status === 404 || ++failures > 15) throw e;
        log('warn', 'Lost the connection to the relay; resuming the reply', e instanceof Error ? e.message : String(e));
        while (document.visibilityState === 'hidden') await sleep(500);
        await sleep(Math.min(5000, 500 * failures));
      } finally {
        signal?.removeEventListener('abort', onUser);
        document.removeEventListener('visibilitychange', onVisible);
      }
    }
  } finally {
    // Frees the job, and stops the model if the user pressed Stop.
    if (jobId)
      fetch(`${relay}/jobs/${jobId}`, { method: 'DELETE', headers, keepalive: true }).catch(() => {});
  }
}

export const newId = () =>
  // crypto.randomUUID is unavailable on plain-HTTP LAN addresses.
  Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  try {
    return JSON.parse(String(raw || '{}'));
  } catch {
    log('warn', 'The model sent tool arguments that are not valid JSON');
    return {};
  }
}

function ollamaThink(model: string, r?: Reasoning): boolean | string | undefined {
  if (!r || r === 'default') return undefined;
  // gpt-oss only understands levels and cannot be switched off.
  if (/^gpt-oss/i.test(model)) return r === 'off' ? 'low' : r;
  return r !== 'off';
}

function toOllama(m: WireMessage) {
  if (m.role === 'tool') return { role: 'tool', content: m.content, tool_name: m.name };
  if (m.role === 'user')
    return { role: 'user', content: m.content, images: m.images?.map((u) => u.slice(u.indexOf(',') + 1)) };
  if (m.role === 'assistant')
    return {
      role: 'assistant',
      content: m.content,
      tool_calls: m.toolCalls?.map((c) => ({ function: { name: c.name, arguments: c.args } })),
    };
  return m;
}

function toOpenAi(m: WireMessage) {
  if (m.role === 'tool') return { role: 'tool', content: m.content, tool_call_id: m.callId };
  if (m.role === 'user' && m.images?.length)
    return {
      role: 'user',
      content: [
        { type: 'text', text: m.content },
        ...m.images.map((url) => ({ type: 'image_url', image_url: { url } })),
      ],
    };
  if (m.role === 'assistant')
    return {
      role: 'assistant',
      content: m.content,
      tool_calls: m.toolCalls?.length
        ? m.toolCalls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: JSON.stringify(c.args) },
          }))
        : undefined,
    };
  return { role: m.role, content: m.content };
}

/** Sends one streaming chat request to either API style. */
export async function streamChat(s: Settings, req: ChatRequest): Promise<ChatResult> {
  const ollama = s.detected === 'ollama';
  const base = normalizeUrl(s.serverUrl);
  const out: ChatResult = { content: '', toolCalls: [], truncated: false };

  const body: Record<string, unknown> = ollama
    ? {
        model: req.model,
        messages: req.messages.map(toOllama),
        stream: true,
        tools: req.tools,
        options: { num_ctx: req.contextWindow, num_predict: req.maxOutput },
        think: ollamaThink(req.model, req.reasoning),
        keep_alive: req.keepAlive,
      }
    : {
        model: req.model,
        messages: req.messages.map(toOpenAi),
        stream: true,
        stream_options: { include_usage: true },
        tools: req.tools,
        max_tokens: req.maxOutput,
        ...(req.reasoning && req.reasoning !== 'default'
          ? {
              reasoning_effort: req.reasoning === 'off' ? 'none' : req.reasoning,
              chat_template_kwargs: { enable_thinking: req.reasoning !== 'off' },
            }
          : {}),
      };

  const path = ollama ? '/api/chat' : '/v1/chat/completions';
  const url = base + path;
  const label = `Chat (${req.model}, ${req.messages.length} messages${req.tools ? ', tools on' : ''}${s.relayUrl ? ', via relay' : ''})`;
  const lines = s.relayUrl.trim()
    ? relayLines(s, path, body, req.signal, label)
    : readLines(await request(url, post(s, body, req.signal), { label, privateBody: true }));

  const text = (d: string) => {
    out.content += d;
    req.onText?.(d);
  };
  const partial: { id: string; name: string; args: string }[] = [];
  let finished = false;

  for await (let line of lines) {
    if (!ollama) {
      if (!line.startsWith('data:')) {
        if (!line.startsWith('{')) continue; // SSE comments and event names
      } else line = line.slice(5).trim();
      if (line === '[DONE]') {
        finished = true;
        break;
      }
    }
    let data: any;
    try {
      data = JSON.parse(line);
    } catch {
      log('warn', 'Skipped a stream line that was not valid JSON');
      continue;
    }
    if (data.error) {
      const msg = typeof data.error === 'string' ? data.error : (data.error.message ?? JSON.stringify(data.error));
      log('error', 'The server reported an error during the reply', msg);
      throw new Error(msg);
    }

    if (ollama) {
      const m = data.message ?? {};
      if (m.thinking) req.onThinking?.(m.thinking);
      if (m.content) text(m.content);
      for (const c of m.tool_calls ?? [])
        out.toolCalls.push({ id: c.id ?? newId(), name: c.function.name, args: parseArgs(c.function.arguments) });
      if (data.done) {
        finished = true;
        out.truncated = data.done_reason === 'length';
        out.promptTokens = data.prompt_eval_count;
      }
    } else {
      const choice = data.choices?.[0];
      const delta = choice?.delta ?? choice?.message ?? {};
      const thought = delta.reasoning_content ?? delta.reasoning;
      if (typeof thought === 'string' && thought) req.onThinking?.(thought);
      if (delta.content) text(delta.content);
      for (const c of delta.tool_calls ?? []) {
        const i = c.index ?? partial.length;
        partial[i] ??= { id: c.id ?? newId(), name: '', args: '' };
        if (c.function?.name) partial[i].name = c.function.name;
        const a = c.function?.arguments;
        if (a) partial[i].args += typeof a === 'string' ? a : JSON.stringify(a);
      }
      if (choice?.finish_reason) {
        finished = true;
        if (choice.finish_reason === 'length') out.truncated = true;
      }
      if (data.usage?.prompt_tokens) out.promptTokens = data.usage.prompt_tokens;
    }
  }

  if (!finished) {
    log('error', 'The reply stream ended early (connection dropped or server stopped)', url);
    throw new Error('The connection closed before the reply finished.');
  }
  for (const p of partial) if (p) out.toolCalls.push({ id: p.id, name: p.name, args: parseArgs(p.args) });
  return out;
}
