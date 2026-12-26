// Reply relay: keeps generating when the browser goes away, and lets it catch up afterwards.
// Run it on the same machine as your LLM server (Node 22+):
//   UPSTREAM_URL=http://127.0.0.1:11434 RELAY_TOKEN=pick-something HOST=0.0.0.0 node server/relay.mjs
//
// The browser POSTs a chat request here instead of to the LLM server. The relay forwards it,
// buffers the streamed reply in memory, and sends it on. If the browser disconnects (Safari
// suspends the page, the phone locks), the relay keeps going. The browser reconnects and asks for
// everything after the last line it saw. Nothing is written to disk and request bodies are never logged.
//
// Settings: UPSTREAM_URL (required), RELAY_TOKEN, PORT (8788), HOST (127.0.0.1), ALLOWED_ORIGIN (*),
//           MAX_JOB_MINUTES (20)
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const {
  UPSTREAM_URL,
  RELAY_TOKEN,
  PORT = '8788',
  HOST = '127.0.0.1',
  ALLOWED_ORIGIN = '*',
  MAX_JOB_MINUTES = '20',
} = process.env;
if (!UPSTREAM_URL) {
  console.error('Set UPSTREAM_URL, for example http://127.0.0.1:11434');
  process.exit(1);
}
const upstream = UPSTREAM_URL.replace(/\/+$/, '');
const ALLOWED_PATHS = new Set(['/api/chat', '/v1/chat/completions']); // a fixed list: this is not an open proxy
const DONE = '{"relay_done":true}';
const MAX_BYTES = 25 * 1024 * 1024;
const jobs = new Map();

const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Upstream-Key',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'X-Job-Id',
  'Access-Control-Allow-Private-Network': 'true',
};

function wake(job) {
  for (const w of job.waiters) w();
  job.waiters.clear();
}

function finish(job, line) {
  if (job.done) return;
  if (line) job.lines.push(line);
  job.lines.push(DONE);
  job.done = true;
  clearTimeout(job.limit);
  job.cleanup = setTimeout(() => jobs.delete(job.id), 10 * 60 * 1000); // late clients can still catch up
  wake(job);
}

async function pump(job, response) {
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop();
      for (const p of parts) {
        const line = p.trim();
        if (!line) continue;
        job.bytes += line.length;
        job.lines.push(line);
      }
      if (job.bytes > MAX_BYTES) throw new Error('Reply too large');
      wake(job);
    }
    if (buffer.trim()) job.lines.push(buffer.trim());
    finish(job);
  } catch (e) {
    if (job.ctrl.signal.aborted && !job.timedOut) return finish(job); // cancelled by the client
    finish(job, JSON.stringify({ error: `Relay lost the LLM server: ${e.message}` }));
  }
}

async function serve(res, job, from) {
  let i = from;
  let closed = false;
  res.on('close', () => {
    closed = true;
    wake(job);
  });
  while (!closed) {
    while (i < job.lines.length && !closed) {
      if (!res.write(job.lines[i++] + '\n')) await new Promise((r) => res.once('drain', r).once('close', r));
    }
    if (job.done) break;
    await new Promise((r) => job.waiters.add(r));
  }
  res.end();
}

createServer(async (req, res) => {
  const reply = (code, body, extra = {}) =>
    res.writeHead(code, { ...cors, 'Content-Type': 'application/json', ...extra }).end(JSON.stringify(body));
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  if (RELAY_TOKEN && req.headers.authorization !== `Bearer ${RELAY_TOKEN}`) return reply(401, { error: 'Bad token' });
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/health') return reply(200, { ok: true });
  const match = url.pathname.match(/^\/jobs(?:\/([a-f0-9]{32}))?$/);
  if (!match) return reply(404, { error: 'Not found' });
  const job = match[1] ? jobs.get(match[1]) : undefined;

  if (req.method === 'POST' && !match[1]) {
    let raw = '';
    for await (const c of req) {
      raw += c;
      if (raw.length > 60e6) return reply(413, { error: 'Request too large' });
    }
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      return reply(400, { error: 'Invalid JSON' });
    }
    if (!ALLOWED_PATHS.has(input.path)) return reply(400, { error: 'Path not allowed' });
    const headers = { 'Content-Type': 'application/json' };
    if (req.headers['x-upstream-key']) headers.Authorization = `Bearer ${req.headers['x-upstream-key']}`;
    const id = randomBytes(16).toString('hex');
    const ctrl = new AbortController();
    let response;
    try {
      response = await fetch(upstream + input.path, { method: 'POST', headers, body: JSON.stringify(input.body), signal: ctrl.signal });
    } catch (e) {
      return reply(502, { error: `Cannot reach the LLM server at ${upstream}: ${e.message}` });
    }
    if (!response.ok) return reply(response.status, { error: (await response.text()).slice(0, 2000) });
    const j = { id, lines: [], done: false, waiters: new Set(), ctrl, bytes: 0, timedOut: false };
    j.limit = setTimeout(() => {
      j.timedOut = true;
      ctrl.abort();
    }, Number(MAX_JOB_MINUTES) * 60 * 1000);
    jobs.set(id, j);
    void pump(j, response);
    res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Job-Id': id });
    return serve(res, j, 0);
  }

  if (!job) return reply(404, { error: 'Unknown or expired job' });
  if (req.method === 'GET') {
    res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return serve(res, job, Math.max(0, Number(url.searchParams.get('from')) || 0));
  }
  if (req.method === 'DELETE') {
    job.ctrl.abort(); // stops the model if it is still generating
    clearTimeout(job.cleanup);
    jobs.delete(job.id);
    wake(job);
    return reply(200, { ok: true });
  }
  reply(405, { error: 'Method not allowed' });
}).listen(Number(PORT), HOST, () => console.log(`Relay on http://${HOST}:${PORT} -> ${upstream}`));
