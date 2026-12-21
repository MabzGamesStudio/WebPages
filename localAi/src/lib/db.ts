import type { Chat } from '../types';
import { log } from './log';

// Only stored (non-temporary) chats ever reach this file.
let dbPromise: Promise<IDBDatabase> | null = null;

function open() {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('localai', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('chats', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chats', mode);
    const req = op(tx.objectStore('chats'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const fail = (what: string) => (e: unknown) => {
  log('error', `Chat storage: could not ${what}`, e);
  throw e;
};

export const loadChats = () => run<Chat[]>('readonly', (s) => s.getAll()).catch(fail('load chats'));
export const saveChat = (c: Chat) => run('readwrite', (s) => s.put(c)).catch(fail('save the chat'));
export const removeChat = (id: string) => run('readwrite', (s) => s.delete(id)).catch(fail('delete the chat'));
export const clearChats = () => run('readwrite', (s) => s.clear()).catch(fail('delete chats'));
