import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '../types';
import { request } from './net';
import { normalizeUrl } from './providers';
import { useStore } from './store';

export type HealthKey = 'llm' | 'search' | 'relay' | 'tor';
export type HealthState = 'unset' | 'checking' | 'ok' | 'fail';
export interface Health {
  state: HealthState;
  detail: string;
}
export type HealthMap = Record<HealthKey, Health>;

export const HEALTH_LABEL: Record<HealthKey, string> = {
  llm: 'LLM server',
  search: 'Web search',
  relay: 'Relay',
  tor: 'Tor web search',
};

const base = (url: string) => url.trim().replace(/\/+$/, '').replace(/\/search$/, '');

async function ping(url: string, token = ''): Promise<Health> {
  try {
    await request(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} }, { quiet: true, timeoutMs: 6000 });
    return { state: 'ok', detail: 'Connected' };
  } catch (e) {
    return { state: 'fail', detail: (e as Error).message.split('\n')[0] };
  }
}

async function checkLlm(s: Settings): Promise<Health> {
  const root = normalizeUrl(s.serverUrl);
  const kind = s.detected;
  const paths = kind === 'ollama' ? ['/api/tags'] : kind === 'lmstudio' ? ['/api/v1/models'] : kind ? ['/v1/models'] : ['/api/tags', '/v1/models'];
  let last: Health = { state: 'fail', detail: 'No answer' };
  for (const p of paths) {
    last = await ping(root + p, s.apiKey);
    if (last.state === 'ok') break;
  }
  return last;
}

export async function checkAll(s: Settings): Promise<HealthMap> {
  const unset: Health = { state: 'unset', detail: 'Not set up in Settings' };
  const [llm, search, relay, tor] = await Promise.all([
    s.serverUrl.trim() ? checkLlm(s) : unset,
    s.searchType !== 'none' && s.searchUrl.trim()
      ? ping(base(s.searchUrl) + (s.searchType === 'searxng' ? '/healthz' : '/health'), s.searchType === 'proxy' ? s.searchToken : '')
      : unset,
    s.relayUrl.trim() ? ping(base(s.relayUrl) + '/health', s.relayToken) : unset,
    s.torSearchUrl.trim() ? ping(base(s.torSearchUrl) + '/health', s.torSearchToken) : unset,
  ]);
  return { llm, search, relay, tor };
}

const initial = (): HealthMap => ({
  llm: { state: 'checking', detail: 'Checking…' },
  search: { state: 'checking', detail: 'Checking…' },
  relay: { state: 'checking', detail: 'Checking…' },
  tor: { state: 'checking', detail: 'Checking…' },
});

/** Pings every configured service when mounted and whenever recheck() is called. */
export function useHealth(): { health: HealthMap; recheck: () => void } {
  const { settings: s } = useStore();
  const [health, setHealth] = useState<HealthMap>(initial);
  const run = useRef(0);
  const latest = useRef(s);
  latest.current = s;

  const recheck = useCallback(() => {
    const id = ++run.current;
    // Services that are set up show as "checking" until they answer; unset ones stay gray.
    setHealth((h) => {
      const next = { ...h };
      for (const k of Object.keys(next) as HealthKey[]) if (next[k].state !== 'unset') next[k] = { state: 'checking', detail: 'Checking…' };
      return next;
    });
    void checkAll(latest.current).then((r) => id === run.current && setHealth(r));
  }, []);

  // Only when a chat opens; after that, only when the status button is used.
  useEffect(() => recheck(), [recheck]);

  return { health, recheck };
}
