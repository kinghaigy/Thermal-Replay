import type { Flight } from '../igc/types';

const DB_NAME = 'thermal-vario-lab';
const STORE = 'flights';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = t.onabort = () => { db.close(); reject(t.error); };
  });
}

export const dbPutFlight = (f: Flight) => tx('readwrite', (s) => s.put(f)).then(() => undefined);
export const dbAllFlights = () => tx<Flight[]>('readonly', (s) => s.getAll());
export const dbClear = () => tx('readwrite', (s) => s.clear()).then(() => undefined);
