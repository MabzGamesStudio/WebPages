import type { Settings } from '../types';
import { log } from './log';
import { request } from './net';

export const SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'web_search',
    description: 'Search the web for current or factual information. Returns titles, URLs and snippets.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'The search query' } },
      required: ['query'],
    },
  },
};

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export const searchConfigured = (s: Settings) => s.searchType !== 'none' && s.searchUrl.trim() !== '';

export async function webSearch(
  s: Settings,
  query: string,
  signal?: AbortSignal,
  privateQuery = false,
): Promise<SearchResult[]> {
  const base = s.searchUrl.trim().replace(/\/+$/, '').replace(/\/search$/, '');
  const url =
    `${base}/search?q=${encodeURIComponent(query)}` + (s.searchType === 'searxng' ? '&format=json' : '');
  const headers: Record<string, string> = {};
  if (s.searchType === 'proxy' && s.searchToken) headers.Authorization = `Bearer ${s.searchToken}`;

  const res = await request(url, { headers, signal }, { label: 'Web search', timeoutMs: 20000, privateBody: privateQuery });
  let data: any;
  try {
    data = await res.json();
  } catch (e) {
    log('error', 'Web search did not return JSON (SearXNG needs "json" under search.formats)', e);
    throw new Error('The search server did not return JSON');
  }
  if (!Array.isArray(data.results)) throw new Error('The search server returned no result list');
  return data.results
    .filter((r: any) => /^https?:\/\//i.test(r.url))
    .slice(0, 6)
    .map((r: any) => ({
      title: String(r.title ?? r.url).slice(0, 200),
      url: String(r.url),
      snippet: String(r.snippet ?? r.content ?? '').slice(0, 500),
    }));
}
