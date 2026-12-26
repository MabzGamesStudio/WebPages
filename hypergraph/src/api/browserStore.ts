/**
 * Project storage for the static build: the browser's IndexedDB stands in for the local server.
 * Projects are kept as JSON text (what the server would write), with a small summary next to each
 * so listing them does not read every project.
 */
import type { Project, ProjectSummary } from '../types';

const DATABASE = 'hypergraph';
const DATA = 'projects';
const SUMMARIES = 'summaries';

let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(DATA);
      request.result.createObjectStore(SUMMARIES, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      // let a newer version of the site upgrade the database while this tab is open
      request.result.onversionchange = () => {
        request.result.close();
        opening = null;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('Browser storage is not available'));
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

/** Runs one transaction and resolves with the request's result once it is committed. */
async function run<T>(mode: IDBTransactionMode, work: (transaction: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction([DATA, SUMMARIES], mode);
    const request = work(transaction);
    transaction.oncomplete = () => resolve(request ? request.result : (undefined as T));
    transaction.onabort = () => reject(transaction.error ?? new Error('Browser storage failed (it may be full)'));
  });
}

export const browserProjects = {
  list: async (): Promise<ProjectSummary[]> => {
    const all = await run<ProjectSummary[]>('readonly', (t) => t.objectStore(SUMMARIES).getAll());
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  load: async (id: string): Promise<unknown> => {
    const text = await run<string | undefined>('readonly', (t) => t.objectStore(DATA).get(id));
    if (text === undefined) throw new Error('Project not found');
    return JSON.parse(text) as unknown;
  },
  save: async (project: Project): Promise<{ ok: true }> => {
    const text = JSON.stringify(project);
    await run('readwrite', (t) => {
      t.objectStore(DATA).put(text, project.id);
      t.objectStore(SUMMARIES).put({ id: project.id, name: project.name, updatedAt: project.updatedAt });
    });
    return { ok: true };
  },
  remove: async (id: string): Promise<{ ok: true }> => {
    await run('readwrite', (t) => {
      t.objectStore(DATA).delete(id);
      t.objectStore(SUMMARIES).delete(id);
    });
    return { ok: true };
  },
};
