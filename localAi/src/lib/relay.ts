import type { Chat, Settings, ToolStep } from '../types';
import { log } from './log';
import { readLines, request } from './net';
import { newId } from './providers';

export type RelayEvent =
  | { t: 'text' | 'think'; d: string }
  | { t: 'step'; step: ToolStep }
  | { t: 'done'; truncated: boolean; promptTokens?: number }
  | { t: 'error'; message: string }
  | { t: 'end' };

export interface RelayChat {
  chatId: string;
  temporary: boolean;
  snapshot: Chat | null;
  jobId?: string;
  msgId?: string;
}

export const relayOn = (s: Settings) => s.relayUrl.trim() !== '';
export const ttlMs = (s: Settings) => s.relayTempMinutes * 60000;

/** Identifies this browser to the relay, so devices do not see each other's chats. */
function clientId(): string {
  const key = 'localai.clientId';
  let id = localStorage.getItem(key);
  if (!id) {
    id = newId() + newId();
    localStorage.setItem(key, id);
  }
  return id;
}

const root = (s: Settings) => s.relayUrl.trim().replace(/\/+$/, '');

function headers(s: Settings): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (s.relayToken) h.Authorization = `Bearer ${s.relayToken}`;
  if (s.apiKey) h['X-Upstream-Key'] = s.apiKey;
  return h;
}

function call(s: Settings, method: string, path: string, body?: unknown, keepalive = false) {
  return request(
    root(s) + path,
    { method, headers: headers(s), body: body === undefined ? undefined : JSON.stringify(body), keepalive },
    { label: `Relay ${method}`, quiet: true, timeoutMs: 15000, privateBody: true },
  );
}

const mine = () => `/client/${clientId()}`;

export const listRelayChats = async (s: Settings): Promise<RelayChat[]> => (await call(s, 'GET', mine())).json();
export const ackJob = (s: Settings, jobId: string) => call(s, 'DELETE', `/jobs/${jobId}`);
export const dropRelayChat = (s: Settings, chatId: string) => call(s, 'DELETE', `${mine()}/chats/${chatId}`);
export const saveTemporary = (s: Settings, chat: Chat) =>
  call(s, 'PUT', `${mine()}/chats/${chat.id}`, { snapshot: chat, ttlMinutes: s.relayTempMinutes });
/** Tells the relay the app is still here, which restarts the countdown for temporary chats. */
export const touchRelay = (s: Settings) =>
  call(s, 'POST', `${mine()}/touch`, { ttlMinutes: s.relayTempMinutes }, true);

export async function testRelay(s: Settings): Promise<string> {
  const data = await (await call(s, 'GET', '/health')).json();
  if (data.version !== 2) throw new Error('The relay is an old version. Restart it with the new server/relay.mjs.');
  if (!data.llm) throw new Error('The relay answers, but it cannot reach the LLM server. Check its UPSTREAM_URL.');
  return `Relay connected and it can reach the LLM server. Web search on the relay: ${data.search ? 'ready' : 'not set (SEARCH_URL)'}. Tor search: ${data.tor ? 'ready' : 'not set (TOR_SEARCH_URL)'}.`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class RelayGone extends Error {}

export interface NewJob {
  chatId: string;
  body: Record<string, unknown>;
}

/**
 * Reads a relay job's events, starting it first when `start` is given. Reconnects for as long as
 * it takes; dropping the connection never stops the job. Only the caller ends a job, with ackJob.
 */
export async function followJob(
  s: Settings,
  jobId: string,
  start: NewJob | null,
  signal: AbortSignal,
  onEvent: (e: RelayEvent) => void,
) {
  let received = 0;
  let failures = 0;
  let pending = start;
  for (;;) {
    const attempt = new AbortController();
    const onStop = () => attempt.abort();
    // Connections often die silently while suspended, so replace it on return.
    const onVisible = () => document.visibilityState === 'visible' && !pending && attempt.abort();
    signal.addEventListener('abort', onStop);
    document.addEventListener('visibilitychange', onVisible);
    try {
      if (signal.aborted) attempt.abort();
      const res = await request(
        pending ? `${root(s)}${mine()}/chats/${pending.chatId}/reply` : `${root(s)}/jobs/${jobId}?from=${received}`,
        pending
          ? { method: 'POST', headers: headers(s), body: JSON.stringify(pending.body), signal: attempt.signal }
          : { headers: headers(s), signal: attempt.signal },
        { label: pending ? 'Relay reply' : 'Relay resume', quiet: true, privateBody: true, timeoutMs: 30000 },
      );
      pending = null;
      for await (const line of readLines(res)) {
        const event = JSON.parse(line) as RelayEvent;
        received++;
        failures = 0;
        if (event.t === 'end') return;
        onEvent(event);
      }
      throw new Error('The connection to the relay closed early');
    } catch (e) {
      if (signal.aborted) throw e;
      const status = (e as { status?: number }).status;
      if (status === 404) throw new RelayGone('The relay does not have this reply: the request never arrived, it expired, or the relay restarted.');
      if (status) throw e;
      // The request may have arrived even though the connection failed: ask for the job before giving up.
      pending = null;
      log('warn', 'Lost the connection to the relay; trying again', e instanceof Error ? e.message : String(e));
      while (document.visibilityState === 'hidden') await sleep(500);
      if (++failures > 20) throw new Error('Cannot reach the relay. The reply will be picked up when you come back.');
      await sleep(Math.min(5000, 500 * failures));
    } finally {
      signal.removeEventListener('abort', onStop);
      document.removeEventListener('visibilitychange', onVisible);
    }
  }
}
