// Reply relay: runs the whole reply (model and web search) on your server, so it carries on when the app is closed.
// Run it on the same machine as your LLM server (Node 22+):
//   UPSTREAM_URL=http://127.0.0.1:11434 RELAY_TOKEN=pick-something HOST=0.0.0.0 node server/relay.mjs
//
// What it keeps, in memory only (never on disk, never printed):
//   - stored chats: the reply, until the app has pulled and saved it. Then it is deleted.
//   - temporary chats: the chat and its reply, until N minutes after the app was last seen (set in Settings).
// Restarting the relay erases everything.
//
// Settings: UPSTREAM_URL (required), RELAY_TOKEN, PORT (8788), HOST (127.0.0.1), ALLOWED_ORIGIN (*),
//           MAX_JOB_MINUTES (20)
// For web search in relayed replies: SEARCH_URL, SEARCH_TOKEN, SEARCH_TYPE (proxy | searxng),
//           TOR_SEARCH_URL, TOR_SEARCH_TOKEN. The relay only ever contacts these addresses.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const env = process.env;
const PORT = Number(env.PORT ?? 8788);
const HOST = env.HOST ?? '127.0.0.1';
const MAX_JOB_MS = Number(env.MAX_JOB_MINUTES ?? 20) * 60000;
if (!env.UPSTREAM_URL) {
  console.error('Set UPSTREAM_URL, for example http://127.0.0.1:11434');
  process.exit(1);
}
const trim = (u = '') => u.replace(/\/+$/, '').replace(/\/search$/, '');
const upstream = env.UPSTREAM_URL.replace(/\/+$/, '');
const searchBackends = {
  on: env.SEARCH_URL && { url: trim(env.SEARCH_URL), token: env.SEARCH_TOKEN, type: env.SEARCH_TYPE ?? 'proxy' },
  tor: env.TOR_SEARCH_URL && { url: trim(env.TOR_SEARCH_URL), token: env.TOR_SEARCH_TOKEN, type: 'proxy' },
};
const PATHS = { ollama: '/api/chat', openai: '/v1/chat/completions' }; // fixed: this is not an open proxy
const MAX_ROUNDS = 4;
const MAX_CHATS = 300;

const chats = new Map(); // "client/chat" -> { client, chatId, temporary, snapshot, ttl, seen, job }
const jobs = new Map(); // jobId -> the same entry

const cors = {
  'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Upstream-Key',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Private-Network': 'true',
};

// ---------- storage ----------

function wake(job) {
  for (const w of job.waiters) w();
  job.waiters.clear();
}
function emit(job, event) {
  job.events.push(JSON.stringify(event));
  wake(job);
}
function dropJob(entry) {
  const job = entry.job;
  if (!job) return;
  job.ctrl.abort(); // stops the model if it is still generating
  clearTimeout(job.limit);
  job.dead = true;
  jobs.delete(job.id);
  entry.job = null;
  wake(job);
}
function dropChat(key) {
  const entry = chats.get(key);
  if (!entry) return;
  dropJob(entry);
  chats.delete(key);
}
function sweep() {
  const now = Date.now();
  for (const [key, e] of chats) if (e.temporary && now - e.seen > e.ttl) dropChat(key);
}
setInterval(sweep, 5000).unref();

const ttlMs = (minutes) => Math.min(120, Math.max(1, Number(minutes) || 5)) * 60000;

function entryFor(client, chatId, temporary) {
  const key = `${client}/${chatId}`;
  let e = chats.get(key);
  if (!e) {
    if (chats.size >= MAX_CHATS) throw Object.assign(new Error('The relay is full'), { code: 503 });
    e = { client, chatId, temporary, snapshot: null, ttl: ttlMs(5), seen: Date.now(), job: null };
    chats.set(key, e);
  }
  return e;
}

// ---------- generation ----------

async function* lines(response) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const parts = buffer.split('\n');
    buffer = parts.pop();
    for (const p of parts) if (p.trim()) yield p.trim();
  }
  if (buffer.trim()) yield buffer.trim();
}

const parseArgs = (raw) => {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
};

/** One request to the model. Emits text as it arrives and returns the tool calls. */
async function round(job, api, body, key, separate) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(upstream + PATHS[api], { method: 'POST', headers, body: JSON.stringify(body), signal: job.ctrl.signal });
  if (!res.ok) throw new Error(`LLM server returned ${res.status}: ${(await res.text()).slice(0, 500)}`);
  const out = { content: '', calls: [], truncated: false, promptTokens: undefined };
  const partial = [];
  let finished = false;
  const text = (d) => {
    emit(job, { t: 'text', d: separate && !out.content ? `\n\n${d}` : d });
    out.content += d;
  };
  for await (let line of lines(res)) {
    if (api === 'openai') {
      if (line.startsWith('data:')) line = line.slice(5).trim();
      else if (!line.startsWith('{')) continue;
      if (line === '[DONE]') {
        finished = true;
        break;
      }
    }
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      continue;
    }
    if (data.error) throw new Error(typeof data.error === 'string' ? data.error : (data.error.message ?? 'LLM server error'));
    if (api === 'ollama') {
      const m = data.message ?? {};
      if (m.thinking) emit(job, { t: 'think', d: m.thinking });
      if (m.content) text(m.content);
      for (const c of m.tool_calls ?? [])
        out.calls.push({ id: c.id ?? randomBytes(6).toString('hex'), name: c.function.name, args: parseArgs(c.function.arguments) });
      if (data.done) {
        finished = true;
        out.truncated = data.done_reason === 'length';
        out.promptTokens = data.prompt_eval_count;
      }
    } else {
      const choice = data.choices?.[0];
      const delta = choice?.delta ?? choice?.message ?? {};
      const thought = delta.reasoning_content ?? delta.reasoning;
      if (typeof thought === 'string' && thought) emit(job, { t: 'think', d: thought });
      if (delta.content) text(delta.content);
      for (const c of delta.tool_calls ?? []) {
        const i = c.index ?? partial.length;
        partial[i] ??= { id: c.id ?? randomBytes(6).toString('hex'), name: '', args: '' };
        if (c.function?.name) partial[i].name = c.function.name;
        const a = c.function?.arguments;
        if (a) partial[i].args += typeof a === 'string' ? a : JSON.stringify(a);
      }
      if (choice?.finish_reason) {
        finished = true;
        out.truncated ||= choice.finish_reason === 'length';
      }
      if (data.usage?.prompt_tokens) out.promptTokens = data.usage.prompt_tokens;
    }
  }
  if (!finished) throw new Error('The LLM server closed the connection before the reply finished');
  for (const p of partial) if (p) out.calls.push({ id: p.id, name: p.name, args: parseArgs(p.args) });
  return out;
}

async function search(job, mode, query) {
  const backend = searchBackends[mode];
  if (!backend) throw new Error(`The relay has no ${mode === 'tor' ? 'TOR_SEARCH_URL' : 'SEARCH_URL'} set`);
  const url = `${backend.url}/search?q=${encodeURIComponent(query)}${backend.type === 'searxng' ? '&format=json' : ''}`;
  const res = await fetch(url, {
    headers: backend.token ? { Authorization: `Bearer ${backend.token}` } : {},
    signal: AbortSignal.any([job.ctrl.signal, AbortSignal.timeout(25000)]),
  });
  if (!res.ok) throw new Error(`Search returned HTTP ${res.status}`);
  const data = await res.json();
  return (data.results ?? [])
    .filter((r) => /^https?:\/\//i.test(r.url))
    .slice(0, 6)
    .map((r) => ({ title: String(r.title ?? r.url).slice(0, 200), url: String(r.url), snippet: String(r.snippet ?? r.content ?? '').slice(0, 500) }));
}

async function run(job, input, key) {
  const { api, body, search: mode, maxToolChars = 4000 } = input;
  const messages = [...body.messages];
  let produced = false;
  try {
    for (let n = 0; ; n++) {
      const request = { ...body, messages, tools: n < MAX_ROUNDS ? body.tools : undefined };
      const out = await round(job, api, request, key, produced);
      produced ||= !!out.content;
      if (!out.calls.length || !body.tools || n >= MAX_ROUNDS) {
        emit(job, { t: 'done', truncated: out.truncated, promptTokens: n === 0 ? out.promptTokens : undefined });
        break;
      }
      messages.push({
        role: 'assistant',
        content: out.content,
        tool_calls: out.calls.map((c) =>
          api === 'ollama'
            ? { function: { name: c.name, arguments: c.args } }
            : { id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } },
        ),
      });
      for (const call of out.calls) {
        const query = String(call.args.query ?? '').trim();
        let result = 'Error: unknown tool or missing query.';
        if (call.name === 'web_search' && query && mode) {
          const step = { id: randomBytes(6).toString('hex'), name: call.name, query, via: mode === 'tor' ? 'tor' : undefined };
          emit(job, { t: 'step', step: { ...step, status: 'running' } });
          try {
            const found = await search(job, mode, query);
            result = found.length ? found.map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}`).join('\n\n') : 'No results found.';
            emit(job, { t: 'step', step: { ...step, status: 'done', sources: found.map(({ title, url }) => ({ title, url })) } });
          } catch (e) {
            if (job.ctrl.signal.aborted) throw e;
            result = `Error: the web search failed (${e.message}). Tell the user the search did not work.`;
            emit(job, { t: 'step', step: { ...step, status: 'error', result: e.message } });
          }
        }
        const content = result.slice(0, Math.max(1000, maxToolChars));
        messages.push(api === 'ollama' ? { role: 'tool', content, tool_name: call.name } : { role: 'tool', content, tool_call_id: call.id });
      }
    }
  } catch (e) {
    if (!job.dead) emit(job, { t: 'error', message: job.ctrl.signal.aborted ? 'The relay stopped this reply (time limit)' : `Relay: ${e.message}` });
  } finally {
    clearTimeout(job.limit);
    if (!job.dead) {
      job.done = true;
      emit(job, { t: 'end' });
    }
  }
}

// ---------- HTTP ----------

async function serve(res, job, from) {
  let closed = res.destroyed;
  res.on('close', () => {
    closed = true;
    wake(job);
  });
  res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.flushHeaders();
  let i = from;
  while (!closed) {
    while (i < job.events.length && !closed) res.write(job.events[i++] + '\n');
    if (job.done || job.dead) break;
    await new Promise((r) => job.waiters.add(r));
  }
  res.end();
}

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 60e6) throw Object.assign(new Error('Request too large'), { code: 413 });
    parts.push(c);
  }
  try {
    return parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {};
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { code: 400 });
  }
}

async function handle(req, res) {
  const reply = (code, body) => res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  if (env.RELAY_TOKEN && req.headers.authorization !== `Bearer ${env.RELAY_TOKEN}`) return reply(401, { error: 'Bad token' });
  const url = new URL(req.url, 'http://x');
  const path = url.pathname;
  sweep();

  if (req.method === 'GET' && path === '/health') {
    const llm = await fetch(upstream + '/v1/models', { signal: AbortSignal.timeout(4000), headers: req.headers['x-upstream-key'] ? { Authorization: `Bearer ${req.headers['x-upstream-key']}` } : {} })
      .then((r) => r.ok)
      .catch(() => false);
    return reply(200, { ok: true, version: 2, llm, search: !!searchBackends.on, tor: !!searchBackends.tor });
  }

  let m = path.match(/^\/jobs\/([a-z0-9]{8,64})$/);
  if (m) {
    const entry = jobs.get(m[1]);
    if (!entry) return reply(404, { error: 'Unknown or expired job' });
    if (req.method === 'GET') return serve(res, entry.job, Math.max(0, Number(url.searchParams.get('from')) || 0));
    if (req.method === 'DELETE') {
      // The app has saved the reply, or pressed Stop. Stored chats leave nothing behind.
      dropJob(entry);
      if (!entry.temporary) chats.delete(`${entry.client}/${entry.chatId}`);
      return reply(200, { ok: true });
    }
  }

  m = path.match(/^\/client\/([a-z0-9]{8,64})(?:\/(touch)|\/chats\/([a-z0-9]{4,64})(\/reply)?)?$/);
  if (!m) return reply(404, { error: 'Not found' });
  const [, client, touch, chatId, isReply] = m;
  const mine = () => [...chats.values()].filter((e) => e.client === client);

  if (touch && req.method === 'POST') {
    const { ttlMinutes } = await readBody(req);
    for (const e of mine()) {
      e.seen = Date.now();
      if (ttlMinutes) e.ttl = ttlMs(ttlMinutes);
    }
    return reply(200, { ok: true });
  }
  if (!chatId && req.method === 'GET') {
    return reply(
      200,
      mine().map((e) => {
        e.seen = Date.now();
        return { chatId: e.chatId, temporary: e.temporary, snapshot: e.snapshot, jobId: e.job?.id, msgId: e.job?.msgId };
      }),
    );
  }
  const key = `${client}/${chatId}`;
  if (chatId && !isReply && req.method === 'DELETE') {
    dropChat(key);
    return reply(200, { ok: true });
  }
  if (chatId && !isReply && req.method === 'PUT') {
    const { snapshot, ttlMinutes } = await readBody(req);
    const e = entryFor(client, chatId, true);
    if (e.temporary) Object.assign(e, { snapshot, ttl: ttlMs(ttlMinutes), seen: Date.now() });
    return reply(200, { ok: true });
  }
  if (isReply && req.method === 'POST') {
    const input = await readBody(req);
    if (!PATHS[input.api] || !/^[a-z0-9]{8,64}$/.test(input.jobId ?? '') || !Array.isArray(input.body?.messages))
      return reply(400, { error: 'Bad request' });
    if (jobs.has(input.jobId)) return serve(res, jobs.get(input.jobId).job, 0);
    const e = entryFor(client, chatId, !!input.temporary);
    dropJob(e);
    e.temporary = !!input.temporary;
    e.snapshot = e.temporary ? input.snapshot : null; // stored chats live on the device
    e.ttl = ttlMs(input.ttlMinutes);
    e.seen = Date.now();
    const job = { id: input.jobId, msgId: input.msgId, events: [], waiters: new Set(), ctrl: new AbortController(), done: false, dead: false };
    job.limit = setTimeout(() => job.ctrl.abort(), MAX_JOB_MS);
    e.job = job;
    jobs.set(job.id, e);
    void run(job, input, req.headers['x-upstream-key']); // not tied to this connection
    return serve(res, job, 0);
  }
  reply(405, { error: 'Method not allowed' });
}

createServer((req, res) => {
  handle(req, res).catch((e) => {
    // No request details are printed, so chat text cannot end up in a log.
    if (res.headersSent) return res.end();
    res.writeHead(e.code ?? 500, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.code ? e.message : 'Relay error' }));
  });
}).listen(PORT, HOST, () => console.log(`Relay on http://${HOST}:${PORT} -> ${upstream}`));
