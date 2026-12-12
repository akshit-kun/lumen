// Firebase cloud sync over plain REST (no SDK, no bundler, MV3-safe).
// Auth: Email/Password (Firebase Auth). Data: Firestore at users/{uid}/{collection}/{id}.
// Each record is stored as { data: <JSON string>, updatedAt: <ms>, deleted: <bool> }.
import * as db from './db.js';

const AUTH_KEY = 'fbAuth';
const META_KEY = 'fbSyncMeta';

export const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}`;

export class SyncError extends Error {}

async function authState() {
  const { [AUTH_KEY]: a } = await chrome.storage.local.get(AUTH_KEY);
  return a || null;
}

export async function currentUser() {
  const a = await authState();
  return a ? { email: a.email, uid: a.uid } : null;
}

async function identity(cfg, path, body) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${path}?key=${encodeURIComponent(cfg.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, returnSecureToken: true }),
  });
  const j = await res.json();
  if (!res.ok) throw new SyncError(friendlyAuthError(j?.error?.message));
  return j;
}

function friendlyAuthError(code = '') {
  if (code.includes('EMAIL_EXISTS')) return 'That email already has an account — use Sign in.';
  if (code.includes('INVALID_LOGIN_CREDENTIALS') || code.includes('INVALID_PASSWORD') || code.includes('EMAIL_NOT_FOUND')) return 'Wrong email or password.';
  if (code.includes('WEAK_PASSWORD')) return 'Password must be at least 6 characters.';
  if (code.includes('OPERATION_NOT_ALLOWED')) return 'Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method.';
  if (code.includes('API_KEY') || code.includes('API key')) return 'Invalid Firebase API key.';
  if (code.includes('CONFIGURATION_NOT_FOUND')) return 'Authentication isn’t set up in this Firebase project yet (Console → Authentication → Get started).';
  return code || 'Authentication failed.';
}

async function saveAuth(j, email) {
  const a = {
    uid: j.localId,
    email: email || j.email,
    idToken: j.idToken || j.id_token,
    refreshToken: j.refreshToken || j.refresh_token,
    expiresAt: Date.now() + (Number(j.expiresIn || j.expires_in || 3600) - 60) * 1000,
  };
  await chrome.storage.local.set({ [AUTH_KEY]: a });
  return a;
}

export async function signUp(cfg, email, password) {
  return saveAuth(await identity(cfg, 'signUp', { email, password }), email);
}

export async function signIn(cfg, email, password) {
  return saveAuth(await identity(cfg, 'signInWithPassword', { email, password }), email);
}

export async function signOut() {
  await chrome.storage.local.remove([AUTH_KEY, META_KEY]);
}

async function token(cfg) {
  let a = await authState();
  if (!a) throw new SyncError('Not signed in.');
  if (Date.now() < a.expiresAt) return a;
  const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(a.refreshToken)}`,
  });
  const j = await res.json();
  if (!res.ok) throw new SyncError('Session expired — please sign in again.');
  a = await saveAuth({ ...j, localId: j.user_id }, a.email);
  return a;
}

const docsBase = (cfg) => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents`;

async function fsFetch(cfg, url, init = {}) {
  const a = await token(cfg);
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.idToken}`, ...(init.headers || {}) } });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json())?.error?.message || msg; } catch {}
    if (res.status === 403) msg = 'Permission denied — paste the security rules from Settings into Firestore → Rules.';
    if (res.status === 404 && /database/i.test(msg)) msg = 'Firestore database not found — create one in Firebase Console → Firestore Database.';
    const err = new SyncError(msg);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// Firestore's per-field limit is 1 MiB of UTF-8 bytes — stay safely below it.
const MAX_BYTES = 950_000;
const byteLen = (s) => new TextEncoder().encode(s).length;

/** Build one Firestore write. `syncedAt` is stamped by the SERVER, so pulls never depend on device clocks. */
async function buildWrite(cfg, uid, item) {
  const name = `projects/${cfg.projectId}/databases/(default)/documents/users/${uid}/${item.store}/${item.id}`;
  let fields;
  if (item.op === 'delete') {
    fields = { data: { stringValue: '' }, updatedAt: { integerValue: String(Date.now()) }, deleted: { booleanValue: true } };
  } else {
    const rec = await db.get(item.store, item.id);
    if (!rec) return null; // already gone locally
    let data = JSON.stringify(rec);
    if (byteLen(data) > MAX_BYTES) data = JSON.stringify({ ...rec, image: undefined, _imageTooLarge: true });
    if (byteLen(data) > MAX_BYTES) return { tooLarge: true };
    fields = { data: { stringValue: data }, updatedAt: { integerValue: String(rec.updatedAt || Date.now()) }, deleted: { booleanValue: false } };
  }
  return { update: { name, fields }, updateTransforms: [{ fieldPath: 'syncedAt', setToServerValue: 'REQUEST_TIME' }] };
}

const commitUrl = (cfg) => `${docsBase(cfg)}:commit`;

async function pushAll(cfg, uid) {
  const queue = await db.outbox();
  let pushed = 0, skipped = 0;
  for (let i = 0; i < queue.length; i += 50) {
    const batch = queue.slice(i, i + 50);
    const prepared = [];
    for (const item of batch) {
      const w = await buildWrite(cfg, uid, item);
      if (!w || w.tooLarge) { if (w?.tooLarge) skipped++; await db.clearOutbox(item.key); continue; }
      prepared.push({ item, w });
    }
    if (!prepared.length) continue;
    try {
      await fsFetch(cfg, commitUrl(cfg), { method: 'POST', body: JSON.stringify({ writes: prepared.map((p) => p.w) }) });
      for (const p of prepared) await db.clearOutbox(p.item.key);
      pushed += prepared.length;
    } catch (e) {
      if (e.status !== 400) throw e; // auth / permission / network: stop and retry later
      // One bad record shouldn't block the rest: retry individually and skip the offenders.
      for (const p of prepared) {
        try {
          await fsFetch(cfg, commitUrl(cfg), { method: 'POST', body: JSON.stringify({ writes: [p.w] }) });
          pushed++;
        } catch (e2) {
          if (e2.status !== 400) throw e2;
          skipped++;
        }
        await db.clearOutbox(p.item.key);
      }
    }
  }
  return { pushed, skipped };
}

// Firestore timestamps have variable-length fractions; normalise for comparison.
const tsKey = (s = '') => {
  const m = s.match(/^(.*?)(?:\.(\d+))?Z$/);
  return m ? `${m[1]}.${(m[2] || '').padEnd(9, '0')}` : s;
};

async function pullStore(cfg, uid, store, since) {
  const url = `${docsBase(cfg)}/users/${uid}:runQuery`;
  let applied = 0, cursor = since || '';
  for (;;) {
    const q = { from: [{ collectionId: store }], orderBy: [{ field: { fieldPath: 'syncedAt' }, direction: 'ASCENDING' }], limit: 300 };
    if (cursor) q.where = { fieldFilter: { field: { fieldPath: 'syncedAt' }, op: 'GREATER_THAN', value: { timestampValue: cursor } } };
    const rows = await fsFetch(cfg, url, { method: 'POST', body: JSON.stringify({ structuredQuery: q }) });
    const docs = rows.map((r) => r.document).filter(Boolean);
    for (const doc of docs) {
      const id = decodeURIComponent(doc.name.split('/').pop());
      const synced = doc.fields?.syncedAt?.timestampValue || '';
      if (tsKey(synced) > tsKey(cursor)) cursor = synced;
      const ts = Number(doc.fields?.updatedAt?.integerValue || 0);
      const local = await db.get(store, id);
      if (doc.fields?.deleted?.booleanValue) {
        if (local && (local.updatedAt || 0) <= ts) { await db.del(store, id, { sync: false }); applied++; }
        continue;
      }
      if (local && (local.updatedAt || 0) >= ts) continue;
      try {
        const rec = JSON.parse(doc.fields.data.stringValue);
        if (rec._imageTooLarge && local?.image) rec.image = local.image;
        await db.put(store, rec, { sync: false, touch: false });
        applied++;
      } catch {}
    }
    if (docs.length < 300) break;
  }
  return { applied, cursor };
}

let syncing = null;

/** Push local changes, then pull remote changes. Safe to call often. */
export function syncNow(cfg) {
  if (syncing) return syncing;
  syncing = (async () => {
    if (!cfg?.enabled || !cfg.apiKey || !cfg.projectId) throw new SyncError('Cloud sync is not configured.');
    const a = await token(cfg);
    const { [META_KEY]: meta = {} } = await chrome.storage.local.get(META_KEY);
    const { pushed, skipped } = await pushAll(cfg, a.uid);
    const since = typeof meta.since === 'object' && meta.since ? meta.since : {};
    let pulled = 0;
    for (const store of db.STORES) {
      const prev = typeof since[store] === 'string' ? since[store] : '';
      const { applied, cursor } = await pullStore(cfg, a.uid, store, prev);
      since[store] = cursor;
      pulled += applied;
    }
    const result = { pushed, pulled, skipped, at: Date.now() };
    await chrome.storage.local.set({ [META_KEY]: { since, last: result } });
    return result;
  })().finally(() => { syncing = null; });
  return syncing;
}

export async function lastSync() {
  const { [META_KEY]: meta } = await chrome.storage.local.get(META_KEY);
  return meta?.last || null;
}
