// Lumen side panel — bootstrap, navigation, model connection, incoming actions.
import { state, emit, on } from './state.js';
import { getSettings, saveSettings, onSettingsChanged, applyTheme } from '../shared/settings.js';
import * as ollama from '../shared/ollama.js';
import * as db from '../shared/db.js';
import * as fb from '../shared/firebase.js';
import { ICONS, h, $, iconBtn, toast } from '../shared/ui.js';
import { initPageTracking } from './pagectx.js';
import * as chat from './chat.js';
import * as history from './history.js';
import * as library from './library.js';
import * as settingsView from './settings.js';

const params = new URLSearchParams(location.search);
state.full = params.get('full') === '1';
if (state.full) document.documentElement.classList.add('full');

const VIEWS = { chat, history, library, settings: settingsView, setup: settingsView };

async function main() {
  state.settings = await getSettings();
  applyTheme(state.settings);
  $('.brand-logo').innerHTML = ICONS.logo;
  buildNav();
  updatePaused();

  onSettingsChanged((s) => {
    const prev = state.settings;
    state.settings = s;
    applyTheme(s);
    updatePaused();
    if (prev.ollamaUrl !== s.ollamaUrl || prev.model !== s.model || prev.visionModel !== s.visionModel) connect();
    emit('settings', s);
  });

  chat.mount($('#view-chat'));
  history.mount($('#view-history'));
  library.mount($('#view-library'));
  settingsView.mount($('#view-settings'), $('#view-setup'));

  $('#brand').onclick = () => { chat.newChat(); show('chat'); };
  $('#conn').onclick = () => show(state.conn.status === 'ok' ? 'settings' : 'setup');
  $('#resume').onclick = () => saveSettings({ enabled: true });

  await initPageTracking();
  show(params.get('view') || 'chat');
  connect();
  setInterval(() => { if (state.conn.status !== 'ok') connect(true); }, 15000);

  listenForPending();
  refreshDueBadge();
  db.onDbChange((e) => { if (e.store === 'cards' || e.op === 'wipe') refreshDueBadge(); scheduleSync(); });
  scheduleSync(4000);
  setInterval(() => scheduleSync(0), 3 * 60 * 1000);
}

/* ---------------- Navigation ---------------- */

function buildNav() {
  const nav = $('#nav');
  nav.append(
    iconBtn('plus', 'New chat', () => { chat.newChat(); show('chat'); }, 'nav-new'),
    iconBtn('history', 'History', () => toggle('history'), 'nav-history'),
    h('span', { class: 'nav-badge-wrap' }, iconBtn('library', 'Library — flashcards, snaps, memory', () => toggle('library'), 'nav-library'), h('span', { class: 'badge hidden', id: 'due-badge' })),
    iconBtn('settings', 'Settings', () => toggle('settings'), 'nav-settings'),
  );
}

function toggle(view) { show(state.view === view ? 'chat' : view); }

export function show(view) {
  if (!VIEWS[view]) view = 'chat';
  state.view = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  document.querySelectorAll('#nav .icon-btn').forEach((b) => b.classList.remove('active'));
  const btn = document.querySelector(`.nav-${view}`);
  if (btn) btn.classList.add('active');
  VIEWS[view].onShow?.(view);
}
on('navigate', (v) => show(v));

function updatePaused() {
  $('#paused').classList.toggle('hidden', state.settings.enabled !== false);
}

async function refreshDueBadge() {
  const due = (await db.dueCards()).length;
  const b = $('#due-badge');
  b.textContent = due > 99 ? '99+' : String(due);
  b.classList.toggle('hidden', !due);
}

/* ---------------- Model connection ---------------- */

let connecting = false;
export async function connect(quiet = false) {
  if (connecting) return;
  connecting = true;
  if (!quiet) setConn({ status: 'checking' });
  try {
    const s = state.settings;
    const p = await ollama.ping(s.ollamaUrl);
    if (!p.ok) {
      state.models = [];
      state.model = state.visionModel = '';
      setConn({ status: p.kind === 'cors' ? 'cors' : 'offline', error: p.error });
      return;
    }
    const models = await ollama.listModels(s.ollamaUrl);
    state.models = models;
    const names = models.map((m) => m.name);
    state.model = s.model && names.includes(s.model) ? s.model : ollama.pickChatModel(models);
    state.visionModel = s.visionModel && names.includes(s.visionModel) ? s.visionModel : ollama.pickVisionModel(models);
    if (!state.model) { setConn({ status: 'nomodel', version: p.version }); return; }
    setConn({ status: 'ok', version: p.version });
    if (s.preloadModel) ollama.preload(s.ollamaUrl, state.model, s.keepAlive, s.numCtx);
  } catch (e) {
    setConn({ status: e.kind === 'cors' ? 'cors' : 'offline', error: e.message });
  } finally {
    connecting = false;
  }
}

function setConn(c) {
  state.conn = { ...state.conn, ...c };
  const dot = $('#conn-dot'), label = $('#conn-label');
  dot.className = 'dot';
  dot.classList.toggle('hidden', state.conn.status === 'ok');
  switch (state.conn.status) {
    case 'ok': dot.classList.add('ok'); label.textContent = shortModel(state.model); break;
    case 'checking': dot.classList.add('warn', 'pulse'); label.textContent = 'Connecting…'; break;
    case 'nomodel': dot.classList.add('warn'); label.textContent = 'No model'; break;
    case 'cors': dot.classList.add('err'); label.textContent = 'Blocked'; break;
    default: dot.classList.add('err'); label.textContent = 'Offline';
  }
  emit('conn', state.conn);
}

export const shortModel = (m = '') => m.replace(/:latest$/, '');

/* ---------------- Pending actions from pages (Ask / Snap) ---------------- */

async function listenForPending() {
  const consume = async (p) => {
    if (!p || Date.now() - p.ts > 2 * 60 * 1000) return;
    await chrome.storage.session.remove('pending');
    show('chat');
    chat.handlePending(p);
  };
  let lastId = null;
  const once = (p) => { if (!p || p.id === lastId) return; lastId = p.id; consume(p); };
  // Listen first, then read — so nothing that arrives in between is missed.
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes.pending?.newValue) once(changes.pending.newValue);
  });
  const { pending } = await chrome.storage.session.get('pending');
  once(pending);
}

/* ---------------- Cloud sync ---------------- */

let syncTimer = null;
export function scheduleSync(delay = 6000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    const cfg = state.settings.firebase;
    if (!cfg?.enabled || !(await fb.currentUser())) return;
    try {
      const r = await fb.syncNow(cfg);
      emit('synced', r);
    } catch (e) {
      emit('sync-error', e.message);
    }
  }, delay);
}

main().catch((e) => {
  console.error(e);
  toast('Lumen failed to start: ' + e.message, { type: 'error', timeout: 8000 });
});
