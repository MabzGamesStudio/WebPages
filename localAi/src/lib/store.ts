import { useSyncExternalStore } from 'react';
import type { Chat, Settings } from '../types';
import * as db from './db';
import { log } from './log';
import { newId } from './providers';
import { resolveDefaults, toMode } from './defaults';

const SETTINGS_KEY = 'localai.settings';

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: '',
  apiKey: '',
  serverType: 'auto',
  models: [],
  overrides: {},
  rules: [],
  compressionModel: '',
  searchPrompt:
    'Use the web_search tool whenever the answer depends on real-world facts: current events, news, prices, versions, dates, people, products, places, statistics, or anything you are not certain about. Do not answer such questions from memory. Search first, then answer from the results and cite the URLs you used. You can skip searching for chit-chat, maths, writing and coding tasks that need no outside facts.',
  relayUrl: '',
  relayToken: '',
  relayTempMinutes: 5,
  searchType: 'none',
  searchUrl: '',
  searchToken: '',
  torSearchUrl: '',
  torSearchToken: '',
};

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    const merged: Settings = { ...DEFAULT_SETTINGS, ...saved };
    // Settings from the first version kept these three at the top level.
    const old: Record<string, unknown> = {};
    for (const k of ['systemPrompt', 'compressAt', 'keepRecent', 'defaultModel'])
      if (saved[k] !== undefined && saved[k] !== '') old[k === 'defaultModel' ? 'model' : k] = saved[k];
    if (Object.keys(old).length && !saved.rules)
      merged.rules = [{ id: 'all:*', chatType: 'all', model: '*', values: old }];
    merged.rules = merged.rules.map((r) =>
      r.values.webSearch === undefined ? r : { ...r, values: { ...r.values, webSearch: toMode(r.values.webSearch) } },
    );
    return merged;
  } catch (e) {
    log('warn', 'Saved settings could not be read; using defaults', e);
    return DEFAULT_SETTINGS;
  }
}

export interface State {
  settings: Settings;
  chats: Chat[];
  loaded: boolean;
  /** id of the chat currently generating, and what it is doing */
  busy: { chatId: string; status: string } | null;
  storageError: string;
}

let state: State = { settings: loadSettings(), chats: [], loaded: false, busy: null, storageError: '' };
const listeners = new Set<() => void>();

export const getState = () => state;

export function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useStore(): State {
  return useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, getState);
}

export function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  setState({ settings });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    log('error', 'Could not save settings', e);
  }
}

const storageFailed = () =>
  setState({ storageError: 'Chats could not be saved in this browser. See the browser console for details.' });

export async function initStore() {
  try {
    const stored = (await db.loadChats()).map((c) => ({ ...c, reasoning: c.reasoning ?? 'default', webSearch: toMode(c.webSearch) }));
    const ids = new Set(state.chats.map((c) => c.id));
    setState({ chats: [...state.chats, ...stored.filter((c) => !ids.has(c.id))], loaded: true });
  } catch {
    setState({ loaded: true });
    storageFailed();
  }
}

export function createChat(temporary: boolean): Chat {
  const { settings } = state;
  const now = Date.now();
  const wanted = resolveDefaults(settings, temporary, '').model;
  const model = settings.models.some((m) => m.id === wanted) ? wanted : (settings.models[0]?.id ?? '');
  const d = resolveDefaults(settings, temporary, model);
  const chat: Chat = {
    id: newId(),
    title: temporary ? 'Temporary chat' : 'New chat',
    temporary,
    model,
    webSearch: d.webSearch,
    reasoning: d.reasoning,
    messages: [],
    summarized: 0,
    createdAt: now,
    updatedAt: now,
  };
  setState({ chats: [chat, ...state.chats] });
  return chat;
}

export const findChat = (id: string) => state.chats.find((c) => c.id === id);

/** Applies a change in memory. Call persist() to write stored chats to disk. */
export function patchChat(id: string, fn: (c: Chat) => Partial<Chat>) {
  setState({ chats: state.chats.map((c) => (c.id === id ? { ...c, ...fn(c) } : c)) });
}

/** Writes a stored chat. Resolves false if it could not be saved. */
export async function persist(id: string): Promise<boolean> {
  const chat = findChat(id);
  // Empty chats are not worth keeping; temporary chats are never written.
  if (!chat || chat.temporary || !chat.messages.length) return true;
  try {
    await db.saveChat(chat);
    return true;
  } catch {
    storageFailed();
    return false;
  }
}

let onRemove: (id: string) => void = () => {};
export const setRemoveHandler = (fn: (id: string) => void) => (onRemove = fn);

export function deleteChat(id: string) {
  onRemove(id);
  setState({ chats: state.chats.filter((c) => c.id !== id) });
  db.removeChat(id).catch(storageFailed);
}

export function deleteAllStored() {
  state.chats.filter((c) => !c.temporary).forEach((c) => onRemove(c.id));
  setState({ chats: state.chats.filter((c) => c.temporary) });
  db.clearChats().catch(storageFailed);
}
