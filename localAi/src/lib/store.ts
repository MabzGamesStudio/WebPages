import { useSyncExternalStore } from 'react';
import type { Chat, Settings } from '../types';
import * as db from './db';
import { log } from './log';
import { newId } from './providers';

const SETTINGS_KEY = 'localai.settings';

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: '',
  apiKey: '',
  serverType: 'auto',
  models: [],
  defaultModel: '',
  overrides: {},
  systemPrompt: '',
  compressAt: 75,
  keepRecent: 6,
  searchType: 'none',
  searchUrl: '',
  searchToken: '',
};

function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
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
  setState({ storageError: 'Chats could not be saved in this browser. See the log in Settings.' });

export async function initStore() {
  try {
    const stored = await db.loadChats();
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
  const chat: Chat = {
    id: newId(),
    title: temporary ? 'Temporary chat' : 'New chat',
    temporary,
    model: settings.defaultModel || settings.models[0]?.id || '',
    webSearch: false,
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

export function persist(id: string) {
  const chat = findChat(id);
  // Empty chats are not worth keeping; temporary chats are never written.
  if (chat && !chat.temporary && chat.messages.length) db.saveChat(chat).catch(storageFailed);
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
