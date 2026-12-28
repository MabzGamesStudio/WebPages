/** Small IndexedDB key/value stores. Failures mean "nothing stored". */
export type Store = 'states' | 'towns';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('geography-ar', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('states');
      request.result.createObjectStore('towns');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  store: Store,
  mode: IDBTransactionMode,
  action: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => {
      db.close();
      resolve(request.result);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export const put = (store: Store, key: string, value: unknown) => run(store, 'readwrite', (s) => s.put(value, key));
export const remove = (store: Store, key: string) => run(store, 'readwrite', (s) => s.delete(key));
export const clear = (store: Store) => run(store, 'readwrite', (s) => s.clear());
export const getAll = <T>(store: Store) => run<T[]>(store, 'readonly', (s) => s.getAll()).catch(() => [] as T[]);
