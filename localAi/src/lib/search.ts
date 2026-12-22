import type { SearchMode, Settings } from '../types';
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
export const torAvailable = (s: Settings) => s.torSearchUrl.trim() !== '';

/** Where a search should go for this mode, or null if that mode is not set up. */
export function searchTarget(s: Settings, mode: SearchMode) {
  if (mode === 'tor') return torAvailable(s) ? { type: 'proxy' as const, url: s.torSearchUrl, token: s.torSearchToken } : null;
  if (mode === 'on') return searchConfigured(s) ? { type: s.searchType, url: s.searchUrl, token: s.searchToken } : null;
  return null;
}

export async function webSearch(
  s: Settings,
  query: string,
  signal?: AbortSignal,
  privateQuery = false,
  mode: 'on' | 'tor' = 'on',
): Promise<SearchResult[]> {
  const target = searchTarget(s, mode);
  if (!target) throw new Error(mode === 'tor' ? 'Tor search is not set up in Settings' : 'Web search is not set up in Settings');
  const base = target.url.trim().replace(/\/+$/, '').replace(/\/search$/, '');
  const url =
    `${base}/search?q=${encodeURIComponent(query)}` + (target.type === 'searxng' ? '&format=json' : '');
  const headers: Record<string, string> = {};
  if (target.type === 'proxy' && target.token) headers.Authorization = `Bearer ${target.token}`;

  const res = await request(url, { headers, signal }, { label: mode === 'tor' ? 'Web search (Tor)' : 'Web search', timeoutMs: 20000, privateBody: privateQuery });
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
