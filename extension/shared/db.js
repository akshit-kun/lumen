// Local-first storage (IndexedDB). Every write is also queued in an outbox for cloud sync.
const DB_NAME = 'lumen';
const VERSION = 1;
export const STORES = ['conversations', 'messages', 'snapshots', 'decks', 'cards', 'memories'];

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      const mk = (name, indexes = []) => {
        const s = d.createObjectStore(name, { keyPath: 'id' });
        for (const [n, k] of indexes) s.createIndex(n, k);
      };
      mk('conversations', [['updatedAt', 'updatedAt']]);
      mk('messages', [['convId', 'convId']]);
      mk('snapshots', [['createdAt', 'createdAt']]);
      mk('decks');
      mk('cards', [['deckId', 'deckId'], ['due', 'due']]);
      mk('memories');
      d.createObjectStore('outbox', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return open().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lumen-db') : null;
const listeners = new Set();
function emit(store, id, op) {
  const evt = { store, id, op };
  for (const l of listeners) l(evt);
  bc?.postMessage(evt);
}
bc && (bc.onmessage = (e) => { for (const l of listeners) l(e.data); });
export const onDbChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export const uid = () => (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));

export async function put(store, rec, { sync = true, touch = true } = {}) {
  if (touch) rec.updatedAt = Date.now();
  if (!rec.createdAt) rec.createdAt = rec.updatedAt || Date.now();
  await tx([store, 'outbox'], 'readwrite', (t) => {
    t.objectStore(store).put(rec);
    if (sync) t.objectStore('outbox').put({ key: `${store}:${rec.id}`, store, id: rec.id, op: 'put', at: Date.now() });
  });
  emit(store, rec.id, 'put');
  return rec;
}

export async function get(store, id) {
  return tx([store], 'readonly', (t) => req2p(t.objectStore(store).get(id)));
}

export async function all(store) {
  return tx([store], 'readonly', (t) => req2p(t.objectStore(store).getAll()));
}

export async function byIndex(store, index, value) {
  return tx([store], 'readonly', (t) => req2p(t.objectStore(store).index(index).getAll(value)));
}

export async function count(store) {
  return tx([store], 'readonly', (t) => req2p(t.objectStore(store).count()));
}

export async function del(store, id, { sync = true } = {}) {
  await tx([store, 'outbox'], 'readwrite', (t) => {
    t.objectStore(store).delete(id);
    if (sync) t.objectStore('outbox').put({ key: `${store}:${id}`, store, id, op: 'delete', at: Date.now() });
  });
  emit(store, id, 'delete');
}

/* ---------- Domain helpers ---------- */

export async function messagesOf(convId) {
  const list = await byIndex('messages', 'convId', convId);
  return list.sort((a, b) => a.createdAt - b.createdAt || (a.seq || 0) - (b.seq || 0));
}

export async function deleteConversation(id) {
  const msgs = await byIndex('messages', 'convId', id);
  for (const m of msgs) await del('messages', m.id);
  await del('conversations', id);
}

export async function conversations() {
  const list = await all('conversations');
  return list.sort((a, b) => (b.pinned - a.pinned) || b.updatedAt - a.updatedAt);
}

export async function dueCards(now = Date.now()) {
  const cards = await all('cards');
  return cards.filter((c) => (c.due || 0) <= now);
}

/* ---------- Outbox (for sync) ---------- */

export async function outbox() {
  return tx(['outbox'], 'readonly', (t) => req2p(t.objectStore('outbox').getAll()));
}
export async function clearOutbox(key) {
  return tx(['outbox'], 'readwrite', (t) => { t.objectStore('outbox').delete(key); });
}
export async function queueAllForSync() {
  for (const s of STORES) {
    const recs = await all(s);
    await tx(['outbox'], 'readwrite', (t) => {
      for (const r of recs) t.objectStore('outbox').put({ key: `${s}:${r.id}`, store: s, id: r.id, op: 'put', at: Date.now() });
    });
  }
}

/* ---------- Backup ---------- */

export async function exportAll() {
  const data = { app: 'lumen', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) data[s] = await all(s);
  return data;
}

export async function importAll(data) {
  if (data?.app !== 'lumen') throw new Error('Not a Lumen backup file.');
  let n = 0;
  for (const s of STORES) {
    for (const rec of data[s] || []) {
      const existing = await get(s, rec.id);
      if (!existing || (rec.updatedAt || 0) > (existing.updatedAt || 0)) {
        await put(s, rec, { touch: false });
        n++;
      }
    }
  }
  return n;
}

export async function wipeAll() {
  await tx([...STORES, 'outbox'], 'readwrite', (t) => {
    for (const s of [...STORES, 'outbox']) t.objectStore(s).clear();
  });
  emit('*', null, 'wipe');
}
