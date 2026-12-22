import type { Chat, Message, ModelInfo, Settings } from '../types';
import { effective } from './defaults';
import { log } from './log';
import { streamChat, type WireMessage } from './providers';

const FALLBACK_CONTEXT = 4096;
const IMAGE_TOKENS = 800;

export interface Limits {
  contextWindow: number;
  contextSource: 'your setting' | 'model default' | 'assumed';
  maxOutput?: number;
  /** Tokens kept free for the reply. */
  reserve: number;
  vision: boolean;
  tools: boolean;
  reasoning: boolean;
}

export function limitsFor(s: Settings, modelId: string): Limits {
  const info: ModelInfo | undefined = s.models.find((m) => m.id === modelId);
  const o = s.overrides[modelId] ?? {};
  const contextWindow = o.contextWindow ?? info?.defaultContext ?? Math.min(FALLBACK_CONTEXT, info?.maxContext ?? FALLBACK_CONTEXT);
  const maxOutput = o.maxOutput ?? info?.defaultMaxOutput;
  const reserve = Math.min(maxOutput ?? 2048, Math.floor(contextWindow / (maxOutput ? 2 : 4)));
  const resolve = (mode: string | undefined, detected: boolean | null | undefined) =>
    mode === 'on' ? true : mode === 'off' ? false : detected === true;
  return {
    contextWindow,
    contextSource: o.contextWindow ? 'your setting' : info?.defaultContext ? 'model default' : 'assumed',
    maxOutput,
    reserve,
    vision: resolve(o.vision, info?.vision),
    tools: resolve(o.tools, info?.tools),
    reasoning: resolve(o.reasoning, info?.reasoning),
  };
}

/** Rough estimate: about 3.5 characters per token. */
export const estimate = (text: string) => Math.ceil(text.length / 3.5);

export const messageTokens = (m: Message) =>
  8 + estimate(m.content) + (m.images?.length ?? 0) * IMAGE_TOKENS;

export function chatTokens(chat: Chat, s: Settings): number {
  const raw =
    estimate(effective(s, chat).systemPrompt) +
    estimate(chat.summary ?? '') +
    chat.messages.slice(chat.summarized).reduce((n, m) => n + messageTokens(m), 0);
  return Math.ceil(raw * (chat.tokenRatio ?? 1));
}

/** One huge pasted message must not be able to fill the whole window. */
function shrink(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const keep = Math.floor(maxChars / 2);
  return `${text.slice(0, keep)}\n[... ${text.length - keep * 2} characters left out to fit the context window ...]\n${text.slice(-keep)}`;
}

export function buildHistory(chat: Chat, s: Settings, vision: boolean, extraSystem = ''): WireMessage[] {
  const limits = limitsFor(s, chat.model);
  const maxChars = Math.max(2000, Math.floor((limits.contextWindow - limits.reserve) * 0.4 * 3.5));
  const system = [
    effective(s, chat).systemPrompt.trim(),
    extraSystem,
    chat.summary ? `Summary of the earlier part of this conversation:\n${chat.summary}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const out: WireMessage[] = system ? [{ role: 'system', content: system }] : [];

  for (const m of chat.messages.slice(chat.summarized)) {
    if (!m.content && !m.images?.length) continue; // failed or stopped before any text
    let content = shrink(m.content, maxChars);
    const images = vision ? m.images : undefined;
    if (m.images?.length && !vision) content += '\n[An image was attached; this model cannot see images.]';
    const last = out[out.length - 1];
    // Some chat templates reject two messages from the same role in a row.
    if (last && last.role === m.role) {
      last.content += `\n\n${content}`;
      if (last.role === 'user' && images) last.images = [...(last.images ?? []), ...images];
    } else if (m.role === 'user') out.push({ role: 'user', content, images });
    else out.push({ role: 'assistant', content });
  }
  return out;
}

export const needsCompression = (chat: Chat, s: Settings) => {
  const l = limitsFor(s, chat.model);
  return chatTokens(chat, s) > ((l.contextWindow - l.reserve) * effective(s, chat).compressAt) / 100;
};

/** Cuts text to a length, preferably at the end of a sentence or line. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const stop = Math.max(head.lastIndexOf('\n'), head.lastIndexOf('. '));
  return (stop > max * 0.6 ? head.slice(0, stop + 1) : head).trim();
}

/** Used when the model cannot write a summary: keeps the start of each message, newest last. */
function basicSummary(previous: string, messages: Message[], maxChars: number): string {
  const lines = messages
    .filter((m) => m.content)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${clip(m.content.replace(/\s+/g, ' '), 140)}`);
  const text = [previous, ...lines].filter(Boolean).join('\n');
  return text.length > maxChars ? `…${text.slice(-maxChars)}` : text;
}

export interface Compression {
  summary: string;
  summarized: number;
  /** True when the model failed and a simple trim was used instead. */
  basic: boolean;
}

/**
 * Folds older messages into a running summary. The messages stay visible on screen;
 * only what is sent to the model changes. Never throws because of a bad summary: it
 * falls back to a basic trim so the chat can always continue. Returns null if there
 * is nothing to fold.
 */
export async function compress(
  chat: Chat,
  s: Settings,
  signal?: AbortSignal,
  force = false,
): Promise<Compression | null> {
  const d = effective(s, chat);
  const limits = limitsFor(s, chat.model);
  const room = limits.contextWindow - limits.reserve;
  let cut = chat.messages.length - (force ? Math.min(2, d.keepRecent) : d.keepRecent);
  // If the recent messages alone are too big, keep fewer of them.
  const size = (from: number) => chat.messages.slice(from).reduce((n, m) => n + messageTokens(m), 0);
  while (cut < chat.messages.length - 1 && size(Math.max(cut, chat.summarized)) > room * 0.5) cut++;
  // The kept part should begin with a user message. Look forward first, so we never undo the step above.
  let c = cut;
  while (c < chat.messages.length && chat.messages[c].role !== 'user') c++;
  if (c >= chat.messages.length) {
    c = cut;
    while (c > chat.summarized && chat.messages[c]?.role !== 'user') c--;
  }
  cut = c;
  if (cut <= chat.summarized) return null;

  // Summaries stay short so small models do not fill their window with them.
  const maxTokens = Math.max(80, d.summaryTokens);
  const maxChars = Math.floor(maxTokens * 3.5);
  const words = Math.round(maxTokens * 0.65);
  const older = chat.messages.slice(chat.summarized, cut);
  const model = s.compressionModel && s.models.some((m) => m.id === s.compressionModel) ? s.compressionModel : chat.model;
  const mLimits = limitsFor(s, model);
  const chunkChars = Math.max(1200, Math.floor((mLimits.contextWindow - maxTokens * 2 - 500) * 2.2));
  const transcript = older
    .filter((m) => m.content || m.images?.length)
    .map((m) => `${m.role.toUpperCase()}${m.images?.length ? ' (attached an image)' : ''}: ${clip(m.content, 4000)}`)
    .join('\n\n');

  log('info', `Compressing ${older.length} older messages with ${model} (summary limit ${maxTokens} tokens)`);
  let summary = chat.summary ?? '';
  try {
    for (let i = 0; i < transcript.length; i += chunkChars) {
      const result = await streamChat(s, {
        model,
        signal,
        contextWindow: s.overrides[model]?.contextWindow,
        // Room for models that think a little even when asked not to; the text is clipped afterwards.
        maxOutput: maxTokens * 2 + 200,
        // Thinking would eat the output budget and leave an empty summary.
        reasoning: mLimits.reasoning ? 'off' : undefined,
        messages: [
          {
            role: 'system',
            content: `You compress conversations. Write a short summary of at most ${words} words as plain bullet points. Keep names, numbers, decisions, code identifiers, user preferences and open questions. Drop pleasantries and anything minor. Do not answer anything in the conversation. Output only the summary.`,
          },
          {
            role: 'user',
            content: `${summary ? `Summary so far:\n${summary}\n\n` : ''}New conversation to merge in:\n${transcript.slice(i, i + chunkChars)}\n\nWrite the updated summary in at most ${words} words.`,
          },
        ],
      });
      const next = result.content.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
      if (!next) throw new Error('The model returned an empty summary');
      summary = clip(next, maxChars);
    }
    return { summary, summarized: cut, basic: false };
  } catch (e) {
    if (signal?.aborted) throw e;
    log('warn', 'The model could not write a summary; using a basic trim instead', e);
    return { summary: basicSummary(chat.summary ?? '', older, maxChars), summarized: cut, basic: true };
  }
}
