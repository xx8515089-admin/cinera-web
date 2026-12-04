// The iframe checkpoint bridge is synchronous, including during pagehide.
const values = new Map<string, string>();
const storeName = "entries";
let database: IDBDatabase | undefined;
let ready: Promise<void> | undefined;
let updates: BroadcastChannel | undefined;
const owns = (key: string) => key.startsWith("story:") || key.startsWith("history:") || key.startsWith('["home-init-v1",');

function legacyKeys() {
  try { return Object.keys(localStorage).filter(owns); } catch { return []; }
}

function legacy(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* Keep the current session usable if storage is full. */ }
}

export function preparePlaybackCache() {
  return ready ??= new Promise<void>(resolve => {
    let open: IDBOpenDBRequest;
    try { open = indexedDB.open("cinera-playback", 1); }
    catch { resolve(); return; }
    open.onupgradeneeded = () => open.result.createObjectStore(storeName);
    open.onerror = () => resolve();
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const migrated = new Map<string, string>();
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (row) {
          values.set(String(row.key), row.value);
          row.continue();
          return;
        }
        for (const key of legacyKeys()) {
          const value = localStorage.getItem(key);
          if (value === null) continue;
          migrated.set(key, value);
          if (!values.has(key)) store.put(value, key);
        }
      };
      tx.onabort = () => { db.close(); values.clear(); resolve(); };
      tx.oncomplete = () => {
        database = db;
        for (const [key, value] of migrated) {
          if (!values.has(key)) values.set(key, value);
          if (localStorage.getItem(key) === value) legacy(key, null);
        }
        resolve();
      };
      if (typeof BroadcastChannel === "function") {
        updates = new BroadcastChannel("cinera-playback-updates");
        updates.onmessage = ({data}) => {
          if (typeof data !== "string" || !owns(data)) return;
          const read = db.transaction(storeName).objectStore(storeName).get(data);
          const before = values.get(data);
          read.onsuccess = () => {
            if (values.get(data) !== before) return;
            if (read.result === undefined) values.delete(data);
            else values.set(data, read.result);
          };
        };
      }
    };
  });
}

function write(key: string, value: string | null) {
  if (value === null) values.delete(key);
  else values.set(key, value);
  if (!database) { legacy(key, value); return; }
  const tx = database.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  if (value === null) store.delete(key);
  else store.put(value, key);
  tx.oncomplete = () => updates?.postMessage(key);
  tx.onabort = () => console.warn("Playback progress could not be saved to IndexedDB.");
}

export const playbackCache = {
  getItem(key: string) {
    if (database || values.has(key)) return values.get(key) ?? null;
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem: write,
  removeItem(key: string) { write(key, null); },
  keys() { return database ? [...values.keys()] : [...new Set([...values.keys(), ...legacyKeys()])]; },
};
