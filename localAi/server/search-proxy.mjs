// Tiny web-search proxy with no dependencies. Run it on your LLM machine (Node 22+):
//   node server/search-proxy.mjs
// Backend, picked from the environment: SEARXNG_URL, BRAVE_API_KEY, TAVILY_API_KEY,
// otherwise DuckDuckGo's HTML page (no key needed, but it can rate-limit or change).
// Other settings: PORT (8787), HOST (127.0.0.1), ALLOWED_ORIGIN, PROXY_TOKEN.
import { createServer } from 'node:http';

const {
  PORT = '8787',
  HOST = '127.0.0.1',
  ALLOWED_ORIGIN = '*',
  PROXY_TOKEN,
  SEARXNG_URL,
  BRAVE_API_KEY,
  TAVILY_API_KEY,
} = process.env;

const timeout = () => AbortSignal.timeout(15000);

async function json(url, init) {
  const res = await fetch(url, { ...init, signal: timeout() });
  if (!res.ok) throw new Error(`Search backend returned HTTP ${res.status}`);
  return res.json();
}

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();

async function search(q) {
  if (SEARXNG_URL) {
    const d = await json(`${SEARXNG_URL.replace(/\/$/, '')}/search?format=json&q=${encodeURIComponent(q)}`);
    return d.results.map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
  }
  if (BRAVE_API_KEY) {
    const d = await json(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}`, {
      headers: { 'X-Subscription-Token': BRAVE_API_KEY, Accept: 'application/json' },
    });
    return (d.web?.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: decode(r.description ?? '') }));
  }
  if (TAVILY_API_KEY) {
    const d = await json('https://api.tavily.com/search', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TAVILY_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, max_results: 6 }),
    });
    return d.results.map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
  }
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: timeout(),
  });
  const html = await res.text();
  const results = [];
  const pattern = /class="result__a" href="([^"]+)">([\s\S]*?)<\/a>(?:[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
  for (const [, href, title, snippet = ''] of html.matchAll(pattern)) {
    const link = new URL(decode(href), 'https://duckduckgo.com');
    const url = link.searchParams.get('uddg') ?? link.href;
    if (url.includes('duckduckgo.com/y.js')) continue; // adverts
    results.push({ title: decode(title), url, snippet: decode(snippet) });
  }
  if (!results.length && (res.status !== 200 || !html.includes('result')))
    throw new Error('DuckDuckGo blocked the request. Set SEARXNG_URL, BRAVE_API_KEY or TAVILY_API_KEY.');
  return results;
}

createServer(async (req, res) => {
  const headers = {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Private-Network': 'true',
    'Content-Type': 'application/json',
  };
  const send = (code, body) => res.writeHead(code, headers).end(JSON.stringify(body));
  if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
  const url = new URL(req.url, 'http://localhost');
  if (PROXY_TOKEN && req.headers.authorization !== `Bearer ${PROXY_TOKEN}`) return send(401, { error: 'Bad token' });
  if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });
  if (req.method !== 'GET' || url.pathname !== '/search') return send(404, { error: 'Not found' });
  const q = url.searchParams.get('q')?.slice(0, 400);
  if (!q) return send(400, { error: 'Missing q' });
  try {
    send(200, { results: (await search(q)).slice(0, 8) });
  } catch (e) {
    console.error(e);
    send(502, { error: e.message });
  }
}).listen(Number(PORT), HOST, () => console.log(`Search proxy on http://${HOST}:${PORT}`));
