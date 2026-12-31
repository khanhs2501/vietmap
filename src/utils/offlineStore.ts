import type { OfflineRoutePack } from '../types/map';

const DB_NAME = 'ban-do-viet-offline-v1';
const STORE_NAME = 'routes';
const DB_VERSION = 1;

const memoryFallback = new Map<string, OfflineRoutePack>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'query' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineRoutePack(pack: OfflineRoutePack): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.set(pack.query, pack);
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(pack);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    memoryFallback.set(pack.query, pack);
  }
}

export async function getOfflineRoutePack(query: string): Promise<OfflineRoutePack | null> {
  if (!query) return null;
  if (!hasIndexedDb()) {
    return memoryFallback.get(query) ?? null;
  }
  try {
    const db = await openDb();
    const res = await new Promise<OfflineRoutePack | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(query);
      req.onsuccess = () => resolve(req.result as OfflineRoutePack | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res ?? memoryFallback.get(query) ?? null;
  } catch {
    return memoryFallback.get(query) ?? null;
  }
}

export async function listOfflineRoutePacks(): Promise<OfflineRoutePack[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values()).sort((a, b) => b.savedAt - a.savedAt);
  }
  try {
    const db = await openDb();
    const items = await new Promise<OfflineRoutePack[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineRoutePack[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return Array.from(memoryFallback.values()).sort((a, b) => b.savedAt - a.savedAt);
  }
}

export async function deleteOfflineRoutePack(query: string): Promise<void> {
  memoryFallback.delete(query);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(query);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage errors
  }
}

export async function clearOfflineRoutePacks(): Promise<void> {
  memoryFallback.clear();
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage errors
  }
}
