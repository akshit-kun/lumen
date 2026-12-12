// The chat view: thread rendering, composer, and the generation pipeline.
import { state, emit, on } from './state.js';
import { show, scheduleSync, shortModel, connect } from './app.js';
import { saveSettings } from '../shared/settings.js';
import * as ollama from '../shared/ollama.js';
import * as db from '../shared/db.js';
import { renderMarkdown, enhance, splitThinking, escapeHtml } from '../shared/markdown.js';
import { selectPageContext, estTokens, recall } from '../shared/context.js';
import {
  systemPrompt, TUTOR_MODES, SELECTION_ACTIONS, STUDY_ACTIONS, SLASH,
  QUIZ_SCHEMA, CARDS_SCHEMA, quizInstruction, cardsInstruction, titlePrompt, parseJsonLoose,
} from '../shared/prompts.js';
import { newCard } from '../shared/srs.js';
import { ICONS, h, $, $$, iconBtn, toast, modal, hostOf, favicon, timeAgo, download, promptDialog } from '../shared/ui.js';
import { currentTab, getPage, pageStatus, readable } from './pagectx.js';

let root, thread, scroller, input, sendBtn, attachRow, ctxbar, slashMenu, modeChip, modelChip, jumpBtn, thinkBtn;
let conv = null;
let messages = [];
let streaming = null; // { ctrl }
let attach = { quote: null, snaps: [] };
let queuedKind = null;      // quiz/flashcards prepared by an action but not yet sent
let contextOn = true;
const snapCache = new Map();

/* ================================================================== */
/* Mount                                                               */
/* ================================================================== */

export function mount(el) {
  root = el;
  contextOn = state.settings.includePageContext;

  ctxbar = h('div', { class: 'ctxbar' });
  thread = h('div', { class: 'thread' });
  scroller = h('div', { class: 'scroller' }, thread);
  jumpBtn = h('button', { class: 'jump hidden', title: 'Jump to latest', html: ICONS.down, onclick: () => scrollToEnd(true) });
  scroller.addEventListener('scroll', () => jumpBtn.classList.toggle('hidden', nearBottom()));

  input = h('textarea', { class: 'composer-input', rows: 1, placeholder: 'Ask anything, or type / for commands', spellcheck: 'true' });
  attachRow = h('div', { class: 'attachments' });
  sendBtn = h('button', { class: 'send', title: 'Send (Enter)', html: ICONS.send, onclick: () => (streaming ? stop() : submit()) });
  slashMenu = h('div', { class: 'slash hidden' });
  modeChip = h('button', { class: 'chip ghost-chip', onclick: openModeMenu });
  modelChip = h('button', { class: 'chip ghost-chip', onclick: openModelMenu });
  thinkBtn = iconBtn('brain', 'Deep think', () => {
    const on_ = !state.settings.deepThink;
    saveSettings({ deepThink: on_ });
    toast(on_ ? 'Deep think on — slower, better for hard maths & logic' : 'Deep think off — fast answers');
  }, 'sm think-btn');

  const composer = h('div', { class: 'composer' },
    attachRow,
    input,
    h('div', { class: 'composer-foot' },
      h('div', { class: 'foot-left' },
        iconBtn('snap', 'Snap a region of the page (Alt+Shift+S)', startSnap, 'sm'),
        thinkBtn,
        modeChip,
        modelChip),
      sendBtn));

  root.append(ctxbar, scroller, jumpBtn, h('div', { class: 'composer-wrap' }, slashMenu, composer,
    h('div', { class: 'footnote' }, h('span', { html: ICONS.bolt }), 'Runs on your own GPU — private & free')));

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  input.addEventListener('paste', onPaste);

  on('tab', renderCtxBar);
  on('page-status', () => { renderCtxBar(); if (!messages.length) renderThread(); });
  on('conn', () => { renderChips(); if (!messages.length) renderThread(); });
  on('settings', () => { renderChips(); });
  on('open-conversation', (id) => openConversation(id));
  on('attach-snap', (snap) => { addSnap(snap); show('chat'); });
  db.onDbChange((e) => {
    if (e.op === 'wipe') { conv = null; messages = []; renderThread(); }
    if (e.store === 'conversations' && conv && e.id === conv.id && e.op === 'delete') newChat();
    if (e.store === 'messages' || e.store === 'conversations') recallCache = null;
  });

  renderChips();
  renderCtxBar();
  renderThread();
}

export function onShow() { setTimeout(() => input?.focus(), 60); }

/* ================================================================== */
/* Context bar                                                         */
/* ================================================================== */

function renderCtxBar() {
  const t = currentTab();
  ctxbar.innerHTML = '';
  if (!t) return;
  const st = pageStatus();
  const ok = readable(t.url);
  let line = '';
  if (!ok) line = 'Browser page — not readable';
  else if (st.state === 'reading') line = `Reading${st.progress ? ' ' + st.progress : '…'}`;
  else if (st.state === 'ready') line = `${st.kind === 'pdf' ? 'PDF' : st.kind === 'gdoc' ? 'Google doc' : 'Page'} read · ${fmtNum(st.words)} words`;
  else if (st.state === 'empty' || st.state === 'error' || st.state === 'unavailable') line = st.reason || 'Not readable';
  else line = hostOf(t.url);

  const icon = h('img', { class: 'fav', src: t.favIconUrl || favicon(t.url), alt: '' });
  icon.onerror = () => icon.replaceWith(h('span', { class: 'fav', html: ICONS.page }));
  const on_ = contextOn && ok;
  ctxbar.append(
    h('div', { class: `ctx-page ${on_ ? '' : 'off'}`, title: t.url },
      icon,
      h('div', { class: 'ctx-text' },
        h('div', { class: 'ctx-title', text: t.title || hostOf(t.url) || 'Untitled' }),
        h('div', { class: `ctx-sub ${st.state === 'reading' ? 'shimmer' : ''}`, text: on_ ? line : (ok ? 'Page context off' : line) }))),
    ok ? iconBtn(contextOn ? 'eye' : 'eyeOff', contextOn ? 'Lumen is using this page as context — click to turn off' : 'Page context is off — click to turn on', () => {
      contextOn = !contextOn;
      renderCtxBar();
      toast(contextOn ? 'Using page as context' : 'Page context off for this chat');
    }, `sm ${contextOn ? 'active' : ''}`) : null,
  );
}

const fmtNum = (n) => (n || 0).toLocaleString();

/* ================================================================== */
/* Composer                                                            */
/* ================================================================== */

function renderChips() {
  const mode = TUTOR_MODES[state.settings.tutorMode] || TUTOR_MODES.explain;
  modeChip.innerHTML = `${ICONS.sparkles}<span>${mode.label}</span>${ICONS.chevron}`;
  modeChip.title = `Tutor style: ${mode.hint}`;
  const m = state.conn.status === 'ok' ? shortModel(state.model) : 'No model';
  modelChip.innerHTML = `<span class="dot ${state.conn.status === 'ok' ? 'ok' : 'err'}"></span><span class="model-name">${escapeHtml(m)}</span>${ICONS.chevron}`;
  modelChip.title = 'Choose model';
  // "Deep think" only makes sense for reasoning models (e.g. qwen3.5).
  const canThink = state.conn.status === 'ok' && ollama.supportsThinking(state.model);
  thinkBtn.classList.toggle('hidden', !canThink);
  thinkBtn.classList.toggle('active', canThink && !!state.settings.deepThink);
  thinkBtn.title = state.settings.deepThink ? 'Deep think is ON (slower, more careful) — click to turn off' : 'Deep think is off (fast) — click for hard maths & logic';
}

function popMenu(anchor, items, { onPick, title } = {}) {
  closeMenus();
  const menu = h('div', { class: 'menu' },
    title ? h('div', { class: 'menu-title', text: title }) : null,
    items.map((it) => h('button', { class: `menu-item ${it.on ? 'on' : ''}`, onclick: () => { closeMenus(); onPick(it); } },
      h('div', {}, h('div', { class: 'mi-label', text: it.label }), it.hint ? h('div', { class: 'mi-hint', text: it.hint }) : null),
      it.on ? h('span', { class: 'mi-check', html: ICONS.check }) : null)));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mh = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, r.top - mh - 6)}px`;
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  function outside(e) { if (!menu.contains(e.target)) { closeMenus(); } }
  menu._cleanup = () => document.removeEventListener('pointerdown', outside, true);
}
function closeMenus() { $$('.menu').forEach((m) => { m._cleanup?.(); m.remove(); }); }

function openModeMenu() {
  popMenu(modeChip, Object.entries(TUTOR_MODES).map(([id, m]) => ({ id, label: m.label, hint: m.hint, on: state.settings.tutorMode === id })), {
    title: 'Tutor style',
    onPick: (it) => saveSettings({ tutorMode: it.id }),
  });
}

function openModelMenu() {
  if (state.conn.status !== 'ok') { show('setup'); return; }
  const items = state.models.filter((m) => !/embed/i.test(m.name)).map((m) => ({
    id: m.name, label: shortModel(m.name),
    hint: [m.params, m.quant, ollama.isLikelyVision(m.name) ? 'vision' : ''].filter(Boolean).join(' · '),
    on: m.name === state.model,
  }));
  popMenu(modelChip, items, { title: 'Model', onPick: (it) => saveSettings({ model: it.id }) });
}

function autosize() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 220) + 'px';
}

function onInput() {
  autosize();
  const v = input.value;
  if (v.startsWith('/') && !v.includes(' ')) showSlash(v);
  else hideSlash();
}

let slashIdx = 0, slashItems = [];
function showSlash(q) {
  slashItems = SLASH.filter((s) => s.cmd.startsWith(q.toLowerCase()));
  if (!slashItems.length) return hideSlash();
  slashIdx = Math.min(slashIdx, slashItems.length - 1);
  slashMenu.innerHTML = '';
  slashItems.forEach((s, i) => slashMenu.append(h('button', {
    class: `slash-item ${i === slashIdx ? 'on' : ''}`,
    onmousedown: (e) => { e.preventDefault(); pickSlash(s); },
  }, h('span', { class: 'slash-cmd', text: s.cmd }), h('span', { class: 'slash-desc', text: s.desc }))));
  slashMenu.classList.remove('hidden');
}
function hideSlash() { slashMenu.classList.add('hidden'); slashIdx = 0; }
function pickSlash(s) {
  hideSlash();
  if (s.local === 'remember') { input.value = '/remember '; input.focus(); return; }
  input.value = '';
  autosize();
  send(s.prompt, { kind: s.kind });
}

function onKey(e) {
  if (!slashMenu.classList.contains('hidden')) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      slashIdx = (slashIdx + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length;
      showSlash(input.value);
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSlash(slashItems[slashIdx]); return; }
    if (e.key === 'Escape') { hideSlash(); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!streaming) submit();
  }
  if (e.key === 'Escape' && streaming) stop();
}

function onPaste(e) {
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (!item) return;
  e.preventDefault();
  const file = item.getAsFile();
  const reader = new FileReader();
  reader.onload = async () => {
    const image = await downscale(reader.result);
    const t = currentTab();
    const snap = await db.put('snapshots', { id: db.uid(), image, text: '', page: { url: t?.url || '', title: t?.title || 'Pasted image' } });
    addSnap(snap);
  };
  reader.readAsDataURL(file);
}

async function downscale(dataUrl, max = 1280) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}

function renderAttachments() {
  attachRow.innerHTML = '';
  if (attach.quote) {
    attachRow.append(h('div', { class: 'att-quote' },
      h('span', { class: 'att-quote-ico', html: ICONS.quote }),
      h('span', { class: 'att-quote-text', text: attach.quote.text }),
      iconBtn('close', 'Remove', () => { attach.quote = null; queuedKind = null; renderAttachments(); }, 'sm')));
  }
  for (const s of attach.snaps) {
    attachRow.append(h('div', { class: 'att-snap', title: s.text ? 'Snap (text detected)' : 'Snap' },
      h('img', { src: s.image, alt: 'snap', onclick: () => viewImage(s.image, s.text) }),
      s.text ? h('span', { class: 'att-snap-badge', text: 'Aa' }) : null,
      h('button', { class: 'att-x', html: ICONS.close, title: 'Remove', onclick: () => { attach.snaps = attach.snaps.filter((x) => x.id !== s.id); renderAttachments(); } })));
  }
  attachRow.classList.toggle('hidden', !attach.quote && !attach.snaps.length);
}

function addSnap(snap) {
  attach.snaps.push(snap);
  snapCache.set(snap.id, snap.image);
  renderAttachments();
  if (!input.value.trim()) {
    input.value = 'Explain what’s in this snap.';
    autosize();
  }
  input.focus();
  input.select();
}

async function startSnap() {
  const t = currentTab();
  if (!t) return;
  try {
    const r = await chrome.runtime.sendMessage({ type: 'lumen:snap-start', tabId: t.tabId });
    if (r && !r.ok) toast(r.error || 'Can’t snap this page', { type: 'error' });
  } catch (e) {
    toast('Can’t snap this page', { type: 'error' });
  }
}

/* ================================================================== */
/* Pending actions (from page / context menu / shortcuts)              */
/* ================================================================== */

export async function handlePending(p) {
  if (p.kind === 'ask') {
    const action = SELECTION_ACTIONS[p.mode] || SELECTION_ACTIONS.ask;
    // A selection from a different page than this chat's page starts a fresh chat.
    if (conv && messages.length && p.page?.url && conv.pageUrl && strip(conv.pageUrl) !== strip(p.page.url)) newChat();
    attach.quote = { text: p.text, surrounding: p.surrounding || '', page: p.page };
    renderAttachments();
    input.value = action.prompt();
    autosize();
    queuedKind = action.kind || null;
    const auto = p.mode === 'ask' ? state.settings.autoSendAsk : state.settings.autoSendQuickActions;
    if (auto) submit();
    else { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    return;
  }
  if (p.kind === 'snap') {
    const snap = await db.put('snapshots', { id: db.uid(), image: p.image, text: p.text || '', page: p.page });
    addSnap(snap);
    return;
  }
  if (p.kind === 'crop') {
    if (!p.screenshot) { toast('This page can’t be captured.', { type: 'error' }); return; }
    cropDialog(p.screenshot, async (image) => {
      const snap = await db.put('snapshots', { id: db.uid(), image, text: '', page: p.page });
      addSnap(snap);
    });
  }
}

const strip = (u = '') => u.split('#')[0];

function cropDialog(src, done) {
  const img = h('img', { src, draggable: 'false' });
  const box = h('div', { class: 'crop-box hidden' });
  const stage = h('div', { class: 'crop-stage' }, img, box);
  let start = null, rect = null;
  stage.addEventListener('pointerdown', (e) => {
    const r = img.getBoundingClientRect();
    start = { x: e.clientX - r.left, y: e.clientY - r.top };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!start) return;
    const r = img.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - r.left, r.width)), y = Math.max(0, Math.min(e.clientY - r.top, r.height));
    rect = { x: Math.min(start.x, x), y: Math.min(start.y, y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) };
    box.classList.remove('hidden');
    Object.assign(box.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
  });
  stage.addEventListener('pointerup', () => { start = null; });
  const crop = async (whole) => {
    const k = img.naturalWidth / img.getBoundingClientRect().width;
    const r = whole || !rect || rect.w < 6 ? { x: 0, y: 0, w: img.naturalWidth / k, h: img.naturalHeight / k } : rect;
    const c = document.createElement('canvas');
    const scale = Math.min(1, 1280 / Math.max(r.w * k, r.h * k));
    c.width = Math.round(r.w * k * scale); c.height = Math.round(r.h * k * scale);
    c.getContext('2d').drawImage(img, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, c.width, c.height);
    done(c.toDataURL('image/jpeg', 0.9));
  };
  modal({
    title: 'Snap a region',
    wide: true,
    body: h('div', {}, h('p', { class: 'muted small', text: 'This page blocks on-page overlays, so crop here. Drag to select.' }), stage),
    actions: [
      { label: 'Whole screen', run: () => crop(true) },
      { label: 'Use selection', primary: true, run: () => crop(false) },
    ],
  });
}

/* ================================================================== */
/* Conversations                                                       */
/* ================================================================== */

export function newChat() {
  if (streaming) stop();
  conv = null;
  messages = [];
  contextOn = state.settings.includePageContext;
  attach = { quote: null, snaps: [] };
  queuedKind = null;
  renderAttachments();
  renderCtxBar();
  renderThread();
  input && (input.value = '', autosize());
}

export async function openConversation(id) {
  if (streaming) stop();
  const c = await db.get('conversations', id);
  if (!c) return;
  conv = c;
  messages = await db.messagesOf(id);
  contextOn = c.contextOn ?? state.settings.includePageContext;
  attach = { quote: null, snaps: [] };
  renderAttachments();
  renderCtxBar();
  renderThread();
  show('chat');
  scrollToEnd(true);
}

async function ensureConversation(firstText) {
  if (conv) return conv;
  const t = currentTab();
  const page = attach.quote?.page || (t && readable(t.url) ? { url: t.url, title: t.title } : null);
  conv = await db.put('conversations', {
    id: db.uid(),
    title: firstText.replace(/\s+/g, ' ').slice(0, 60) || 'New chat',
    pageUrl: page?.url || '',
    pageTitle: page?.title || '',
    pinned: false,
    contextOn,
  });
  return conv;
}

async function touchConversation(patch = {}) {
  if (!conv) return;
  conv = await db.put('conversations', { ...conv, ...patch, contextOn });
}

/* ================================================================== */
/* Thread rendering                                                    */
/* ================================================================== */

function nearBottom() { return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80; }
function scrollToEnd(force = false) {
  if (force || nearBottom()) scroller.scrollTop = scroller.scrollHeight;
}

function renderThread() {
  thread.innerHTML = '';
  if (!messages.length) { thread.append(welcome()); return; }
  for (const m of messages) thread.append(renderMessage(m));
  requestAnimationFrame(() => scrollToEnd(true));
}

function greeting() {
  const hr = new Date().getHours();
  if (hr < 5) return 'Burning the midnight oil';
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function welcome() {
  const wrap = h('div', { class: 'welcome' });
  wrap.append(
    h('div', { class: 'hello' }, h('span', { class: 'hello-spark', html: ICONS.spark }), h('span', { text: greeting() })),
    h('div', { class: 'hello-sub', text: 'What are we learning today?' }));

  if (state.conn.status !== 'ok' && state.conn.status !== 'checking') {
    wrap.append(h('div', { class: 'setup-card' },
      h('div', { class: 'setup-card-title' }, h('span', { html: ICONS.power }), state.conn.status === 'nomodel' ? 'Download a model to begin' : 'Connect your local AI'),
      h('p', { class: 'muted', text: state.conn.status === 'nomodel'
        ? 'Ollama is running but has no models yet. One command and you’re ready.'
        : 'Lumen runs on Ollama — free and private on your own GPU. Setup takes about two minutes.' }),
      h('div', { class: 'row gap' },
        h('button', { class: 'btn primary', text: 'Open setup guide', onclick: () => show('setup') }),
        h('button', { class: 'btn', text: 'Retry', onclick: () => connect() }))));
  }

  const t = currentTab();
  if (t && readable(t.url)) {
    const st = pageStatus();
    wrap.append(h('div', { class: 'page-card' },
      h('img', { class: 'fav', src: t.favIconUrl || favicon(t.url), alt: '', onerror: (e) => e.target.remove() }),
      h('div', { class: 'page-card-text' },
        h('div', { class: 'page-card-title', text: t.title || hostOf(t.url) }),
        h('div', { class: 'page-card-sub', text: st.state === 'ready' ? `I’ve read this ${st.kind === 'pdf' ? 'PDF' : 'page'} (${fmtNum(st.words)} words) — ask me anything about it.` : st.state === 'reading' ? 'Reading this page…' : (st.reason || hostOf(t.url)) }))));

    const grid = h('div', { class: 'actions-grid' });
    for (const a of STUDY_ACTIONS) {
      grid.append(h('button', { class: 'action', onclick: () => send(a.prompt, { kind: a.kind, display: a.label }) },
        h('span', { class: 'action-ico', html: ICONS[a.icon] }), h('span', { text: a.label })));
    }
    wrap.append(grid);

    // Continue an earlier chat about this exact page.
    db.conversations().then((list) => {
      const prev = list.find((c) => c.pageUrl && strip(c.pageUrl) === strip(t.url));
      if (prev && !messages.length) {
        wrap.insertBefore(h('button', { class: 'continue', onclick: () => openConversation(prev.id) },
          h('span', { html: ICONS.history }),
          h('span', { class: 'continue-text' }, 'Continue ', h('b', { text: prev.title })),
          h('span', { class: 'faint', text: timeAgo(prev.updatedAt) })), grid);
      }
    });
  } else {
    wrap.append(h('p', { class: 'muted center', text: 'Open any article, PDF, or Google Doc and I’ll read it with you. You can still chat about anything here.' }));
  }

  db.dueCards().then((due) => {
    if (due.length && !messages.length) {
      wrap.append(h('button', { class: 'due-nudge', onclick: () => { show('library'); emit('review-due'); } },
        h('span', { html: ICONS.cards }), h('span', {}, h('b', { text: `${due.length} flashcard${due.length > 1 ? 's' : ''}` }), ' due for review'), h('span', { html: ICONS.chevronRight })));
    }
  });

  wrap.append(h('div', { class: 'tips' },
    h('div', {}, 'Highlight text on any page → ', h('b', { text: 'Ask' })),
    h('div', {}, h('span', { class: 'kbd', text: 'Alt' }), ' ', h('span', { class: 'kbd', text: 'Shift' }), ' ', h('span', { class: 'kbd', text: 'S' }), ' to snap a region')));
  return wrap;
}

function renderMessage(m) {
  return m.role === 'user' ? renderUser(m) : renderAssistant(m);
}

function renderUser(m) {
  const el = h('div', { class: 'msg user', dataset: { id: m.id } });
  const quote = m.attachments?.find((a) => a.type === 'quote');
  if (quote) {
    const q = h('div', { class: 'quote', title: 'Click to expand', onclick: () => q.classList.toggle('open') },
      h('span', { class: 'quote-src', text: quote.page?.title ? `From “${quote.page.title}”` : 'Selected text' }),
      h('div', { class: 'quote-text', text: quote.text }));
    el.append(q);
  }
  const snaps = (m.attachments || []).filter((a) => a.type === 'snap');
  if (snaps.length) {
    const row = h('div', { class: 'msg-snaps' });
    for (const s of snaps) {
      const img = h('img', { alt: 'snap', onclick: () => viewImage(img.src, s.text) });
      loadSnap(s.snapId).then((src) => { if (src) img.src = src; else img.replaceWith(h('div', { class: 'snap-missing', text: 'snap' })); });
      row.append(img);
    }
    el.append(row);
  }
  el.append(h('div', { class: 'bubble', text: m.display || m.content }));
  el.append(h('div', { class: 'msg-actions' },
    iconBtn('copy', 'Copy', () => copy(m.content), 'sm'),
    iconBtn('edit', 'Edit & resend', () => editMessage(m), 'sm')));
  return el;
}

async function loadSnap(id) {
  if (snapCache.has(id)) return snapCache.get(id);
  const s = await db.get('snapshots', id);
  const src = s?.image || '';
  snapCache.set(id, src);
  return src;
}

function renderAssistant(m) {
  const el = h('div', { class: 'msg assistant', dataset: { id: m.id } });
  if (m.meta?.page) {
    el.append(h('div', { class: 'grounded', title: m.meta.page.url || '' },
      h('span', { html: ICONS.page }),
      `${m.meta.page.mode === 'full' ? 'Read' : 'Used excerpts from'} `, h('b', { text: trim(m.meta.page.title || hostOf(m.meta.page.url), 48) }),
      m.meta.recall ? h('span', { class: 'faint', text: ` · recalled ${m.meta.recall} earlier note${m.meta.recall > 1 ? 's' : ''}` }) : null));
  }
  if (m.meta?.notice) el.append(h('div', { class: 'notice', html: renderMarkdown(m.meta.notice) }));

  if (m.kind === 'quiz' && m.data) el.append(renderQuiz(m));
  else if (m.kind === 'flashcards' && m.data) el.append(renderCards(m));
  else {
    const { thinking, answer } = splitThinking(m.content);
    const th = m.thinking || thinking;
    if (th) el.append(h('details', { class: 'thinking' }, h('summary', { text: 'Thought process' }), h('div', { class: 'thinking-body', text: th })));
    const body = h('div', { class: 'md body', html: renderMarkdown(answer) });
    enhance(body);
    el.append(body);
  }
  el.append(assistantFoot(m));
  return el;
}

const trim = (s = '', n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function assistantFoot(m) {
  const isLast = messages[messages.length - 1]?.id === m.id;
  const foot = h('div', { class: 'msg-foot' });
  const actions = h('div', { class: 'msg-actions' },
    iconBtn('copy', 'Copy', () => copy(m.kind === 'text' || !m.kind ? splitThinking(m.content).answer : plainOf(m)), 'sm'),
    m.kind !== 'quiz' && m.kind !== 'flashcards' ? iconBtn('speaker', 'Read aloud', (e) => speak(splitThinking(m.content).answer, e.currentTarget), 'sm') : null,
    iconBtn(m.saved ? 'bookmarkFill' : 'bookmark', m.saved ? 'Saved' : 'Save to library', async (e) => {
      m.saved = !m.saved;
      await db.put('messages', m);
      e.currentTarget.innerHTML = m.saved ? ICONS.bookmarkFill : ICONS.bookmark;
      e.currentTarget.classList.toggle('active', !!m.saved);
      toast(m.saved ? 'Saved to Library' : 'Removed from Library', { type: 'ok' });
    }, `sm ${m.saved ? 'active' : ''}`),
    !m.kind || m.kind === 'text' ? iconBtn('cards', 'Turn this answer into flashcards', () => send('Make flashcards from your previous answer.', { kind: 'flashcards', display: 'Make flashcards from that answer' }), 'sm') : null,
    isLast ? iconBtn('refresh', 'Regenerate', () => regenerate(), 'sm') : null,
  );
  foot.append(actions);
  if (state.settings.showStats && m.meta?.model) {
    const s = m.meta.stats;
    foot.append(h('span', { class: 'stats', text: [shortModel(m.meta.model), s?.tps ? `${s.tps.toFixed(0)} tok/s` : '', m.meta.stopped ? 'stopped' : ''].filter(Boolean).join(' · ') }));
  }
  return foot;
}

function plainOf(m) {
  if (m.kind === 'quiz') return m.data.questions.map((q, i) => `${i + 1}. ${q.question}\n${q.options.map((o, j) => `   ${'ABCD'[j]}) ${o}`).join('\n')}\n   Answer: ${'ABCD'[q.answer]} — ${q.explanation}`).join('\n\n');
  if (m.kind === 'flashcards') return m.data.cards.map((c) => `Q: ${c.front}\nA: ${c.back}`).join('\n\n');
  return m.content;
}

async function copy(text) {
  await navigator.clipboard.writeText(text);
  toast('Copied', { type: 'ok', timeout: 1200 });
}

let speaking = null;
function speak(md, btn) {
  if (speaking) { speechSynthesis.cancel(); speaking.classList.remove('active'); const was = speaking; speaking = null; if (was === btn) return; }
  const text = md.replace(/```[\s\S]*?```/g, ' (code block) ').replace(/\$\$?[^$]+\$\$?/g, ' (equation) ').replace(/[#*_`>|-]+/g, ' ').replace(/\[(.*?)\]\(.*?\)/g, '$1');
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.02;
  u.onend = () => { btn.classList.remove('active'); speaking = null; };
  speechSynthesis.speak(u);
  btn.classList.add('active');
  speaking = btn;
}

function viewImage(src, text) {
  modal({
    title: 'Snap',
    wide: true,
    body: h('div', { class: 'snap-view' },
      h('img', { src }),
      text ? h('details', {}, h('summary', { text: 'Text detected in this snap' }), h('pre', { class: 'snap-text', text })) : null),
  });
}

/* ---------------- Quiz ---------------- */

function renderQuiz(m) {
  const qs = m.data.questions || [];
  m.data.answers = m.data.answers || [];
  const wrap = h('div', { class: 'quiz' });
  const head = h('div', { class: 'quiz-head' },
    h('div', { class: 'quiz-title' }, h('span', { html: ICONS.quiz }), h('span', { text: m.data.title || 'Quick quiz' })),
    h('div', { class: 'quiz-score' }));
  wrap.append(head);
  const updateScore = () => {
    const answered = m.data.answers.filter((a) => a != null).length;
    const correct = qs.filter((q, i) => m.data.answers[i] === q.answer).length;
    head.querySelector('.quiz-score').textContent = answered ? `${correct}/${answered} correct${answered === qs.length ? (correct === qs.length ? ' · perfect! 🎉' : '') : ''}` : `${qs.length} questions`;
    if (answered === qs.length && !wrap.querySelector('.quiz-done')) {
      const pct = Math.round((correct / qs.length) * 100);
      wrap.append(h('div', { class: 'quiz-done' },
        h('div', { class: 'quiz-done-score', text: `${pct}%` }),
        h('div', {}, pct >= 80 ? 'Excellent — you’ve got this.' : pct >= 50 ? 'Good progress. Review the ones you missed.' : 'Worth another pass — want me to explain the tricky ones?'),
        h('div', { class: 'row gap wrap' },
          pct < 100 ? h('button', { class: 'btn sm', text: 'Explain my mistakes', onclick: () => {
            const wrong = qs.map((q, i) => ({ q, a: m.data.answers[i] })).filter((x) => x.a !== x.q.answer);
            send(`I got these quiz questions wrong. Explain each one so I really understand it:\n\n${wrong.map((x, i) => `${i + 1}. ${x.q.question}\nMy answer: ${x.q.options[x.a]}\nCorrect: ${x.q.options[x.q.answer]}`).join('\n\n')}`, { display: 'Explain my mistakes' });
          } }) : null,
          h('button', { class: 'btn sm', text: 'New quiz', onclick: () => send('Quiz me again with different questions.', { kind: 'quiz', display: 'Quiz me again' }) }),
          h('button', { class: 'btn sm', text: 'Save as flashcards', onclick: () => saveQuizAsCards(m) }))));
    }
  };
  qs.forEach((q, qi) => {
    const card = h('div', { class: 'quiz-q' }, h('div', { class: 'quiz-q-text' }, h('span', { class: 'qnum', text: `${qi + 1}` }), h('span', { class: 'md', html: renderMarkdown(q.question) })));
    const opts = h('div', { class: 'quiz-opts' });
    const expl = h('div', { class: 'quiz-expl hidden', html: renderMarkdown(q.explanation || '') });
    const paint = () => {
      const chosen = m.data.answers[qi];
      $$('.quiz-opt', opts).forEach((b, oi) => {
        b.disabled = chosen != null;
        b.classList.toggle('correct', chosen != null && oi === q.answer);
        b.classList.toggle('wrong', chosen === oi && oi !== q.answer);
      });
      expl.classList.toggle('hidden', chosen == null);
    };
    (q.options || []).forEach((o, oi) => {
      opts.append(h('button', { class: 'quiz-opt', onclick: async () => {
        m.data.answers[qi] = oi;
        paint();
        updateScore();
        await db.put('messages', m);
      } }, h('span', { class: 'opt-letter', text: 'ABCDEF'[oi] }), h('span', { class: 'md', html: renderMarkdown(String(o)) })));
    });
    card.append(opts, expl);
    wrap.append(card);
    paint();
  });
  updateScore();
  return wrap;
}

async function saveQuizAsCards(m) {
  const cards = m.data.questions.map((q) => ({ front: q.question, back: `${q.options[q.answer]} — ${q.explanation}` }));
  await saveCards(cards, m);
}

/* ---------------- Flashcards ---------------- */

function renderCards(m) {
  const cards = m.data.cards || [];
  m.data.selected = m.data.selected || cards.map(() => true);
  const wrap = h('div', { class: 'cardset' });
  wrap.append(h('div', { class: 'quiz-head' },
    h('div', { class: 'quiz-title' }, h('span', { html: ICONS.cards }), h('span', { text: `${cards.length} flashcards` })),
    h('span', { class: 'faint small', text: 'Tap a card to flip' })));
  const list = h('div', { class: 'cards-list' });
  cards.forEach((c, i) => {
    const fc = h('div', { class: 'fc' },
      h('label', { class: 'fc-check', onclick: (e) => e.stopPropagation() },
        h('input', { type: 'checkbox', checked: m.data.selected[i] ? true : null, onchange: (e) => { m.data.selected[i] = e.target.checked; } })),
      h('div', { class: 'fc-inner', onclick: () => fc.classList.toggle('flipped') },
        h('div', { class: 'fc-face fc-front md', html: renderMarkdown(c.front) }),
        h('div', { class: 'fc-face fc-back md', html: renderMarkdown(c.back) })));
    list.append(fc);
  });
  wrap.append(list);
  const saveBtn = h('button', { class: 'btn primary sm', onclick: () => saveCards(cards.filter((_, i) => m.data.selected[i]), m) },
    h('span', { html: ICONS.plus }), m.data.savedTo ? 'Saved ✓ — save again' : 'Save to deck');
  wrap.append(h('div', { class: 'row gap cards-actions' }, saveBtn,
    h('button', { class: 'btn sm', text: 'Review now', onclick: () => { show('library'); emit('review-due'); } })));
  return wrap;
}

async function saveCards(cards, m) {
  if (!cards.length) { toast('Select at least one card'); return; }
  const decks = await db.all('decks');
  const suggested = conv?.pageTitle ? trim(conv.pageTitle.replace(/ [-–|].*$/, ''), 50) : 'General';
  const sel = h('select', { class: 'input' },
    decks.map((d) => h('option', { value: d.id, text: d.name })),
    h('option', { value: '__new', text: '+ New deck…' }));
  const nameIn = h('input', { class: 'input', placeholder: 'Deck name', value: suggested });
  const existing = decks.find((d) => d.name === suggested);
  if (existing) sel.value = existing.id;
  else sel.value = '__new';
  const toggleName = () => nameIn.classList.toggle('hidden', sel.value !== '__new');
  sel.onchange = toggleName;
  toggleName();
  modal({
    title: `Save ${cards.length} card${cards.length > 1 ? 's' : ''}`,
    body: h('div', { class: 'stack' }, h('label', { class: 'small muted', text: 'Deck' }), sel, nameIn),
    actions: [
      { label: 'Cancel' },
      { label: 'Save', primary: true, run: async () => {
        let deckId = sel.value;
        if (deckId === '__new') {
          const d = await db.put('decks', { id: db.uid(), name: nameIn.value.trim() || 'General' });
          deckId = d.id;
        }
        for (const c of cards) await db.put('cards', { id: db.uid(), ...newCard(deckId, c.front, c.back, { convId: conv?.id, url: conv?.pageUrl }) });
        if (m) { m.data.savedTo = deckId; await db.put('messages', m); }
        toast(`Saved ${cards.length} card${cards.length > 1 ? 's' : ''} — review them in Library`, { type: 'ok' });
        scheduleSync();
      } },
    ],
  });
}

/* ================================================================== */
/* Sending & generation                                                */
/* ================================================================== */

async function submit() {
  const text = input.value.trim();
  if (!text && !attach.quote && !attach.snaps.length) return;
  if (text.startsWith('/remember')) {
    const fact = text.replace(/^\/remember\s*/, '').trim();
    if (fact) {
      await db.put('memories', { id: db.uid(), text: fact });
      toast('I’ll remember that', { type: 'ok' });
      input.value = ''; autosize();
    }
    return;
  }
  const slash = SLASH.find((s) => s.prompt && text.toLowerCase() === s.cmd);
  if (slash) { input.value = ''; autosize(); send(slash.prompt, { kind: slash.kind }); return; }
  const kind = queuedKind;
  queuedKind = null;
  input.value = '';
  autosize();
  hideSlash();
  send(text || 'Explain this.', { kind });
}

export async function send(text, { kind = null, display = null } = {}) {
  if (streaming) return;
  if (state.conn.status !== 'ok') {
    await connect();
    if (state.conn.status !== 'ok') {
      toast('Connect Ollama first', { type: 'error', action: { label: 'Setup', run: () => show('setup') } });
      return;
    }
  }
  await ensureConversation(display || text);
  const attachments = [];
  if (attach.quote) attachments.push({ type: 'quote', ...attach.quote });
  for (const s of attach.snaps) attachments.push({ type: 'snap', snapId: s.id, text: s.text || '' });
  for (const s of attach.snaps) await db.put('snapshots', { ...s, convId: conv.id });

  const userMsg = await db.put('messages', {
    id: db.uid(), convId: conv.id, role: 'user', content: text, display, attachments, request: kind || 'text', seq: messages.length,
  });
  attach = { quote: null, snaps: [] };
  renderAttachments();
  if (!messages.length) thread.innerHTML = '';
  messages.push(userMsg);
  thread.append(renderUser(userMsg));
  scrollToEnd(true);
  await generate();
}

async function regenerate() {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant' || streaming) return;
  await db.del('messages', last.id);
  messages.pop();
  thread.querySelector(`[data-id="${last.id}"]`)?.remove();
  await generate();
}

async function editMessage(m) {
  if (streaming) return;
  const idx = messages.findIndex((x) => x.id === m.id);
  if (idx < 0) return;
  for (const x of messages.slice(idx)) await db.del('messages', x.id);
  messages = messages.slice(0, idx);
  const q = m.attachments?.find((a) => a.type === 'quote');
  attach.quote = q ? { text: q.text, surrounding: q.surrounding, page: q.page } : null;
  attach.snaps = [];
  for (const s of (m.attachments || []).filter((a) => a.type === 'snap')) {
    const rec = await db.get('snapshots', s.snapId);
    if (rec) attach.snaps.push(rec);
  }
  queuedKind = m.request && m.request !== 'text' ? m.request : null;
  renderAttachments();
  renderThread();
  input.value = m.content;
  autosize();
  input.focus();
}

export function stop() {
  streaming?.ctrl.abort();
}

function setStreaming(on_) {
  sendBtn.innerHTML = on_ ? ICONS.stop : ICONS.send;
  sendBtn.classList.toggle('stop', on_);
  sendBtn.title = on_ ? 'Stop (Esc)' : 'Send (Enter)';
}

let recallCache = null;
async function pastMessages() {
  if (recallCache) return recallCache;
  const [msgs, convs] = await Promise.all([db.all('messages'), db.all('conversations')]);
  const titles = new Map(convs.map((c) => [c.id, c.title]));
  recallCache = msgs
    .filter((m) => (m.kind || 'text') === 'text' && m.content && m.content.length > 40)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 800)
    .map((m) => ({ ...m, convTitle: titles.get(m.convId) || '' }));
  return recallCache;
}

function userContentOf(m, { forHistory = false } = {}) {
  let s = '';
  const q = m.attachments?.find((a) => a.type === 'quote');
  if (q) {
    s += `Selected text from ${q.page?.title ? `"${q.page.title}"` : 'the page'}:\n"""\n${q.text.slice(0, forHistory ? 1500 : 8000)}\n"""\n`;
    if (!forHistory && q.surrounding && q.surrounding !== q.text) s += `Surrounding paragraph (for context):\n"""\n${q.surrounding}\n"""\n`;
    s += '\n';
  }
  const snaps = (m.attachments || []).filter((a) => a.type === 'snap');
  snaps.forEach((sn, i) => {
    if (sn.text) s += `Text found inside snapshot${snaps.length > 1 ? ` ${i + 1}` : ''}:\n"""\n${sn.text.slice(0, forHistory ? 800 : 5000)}\n"""\n\n`;
    else if (forHistory) s += `[attached a snapshot image]\n`;
  });
  s += m.content;
  return s;
}

function assistantContentOf(m) {
  if (m.kind === 'quiz' && m.data) return `[I gave a ${m.data.questions?.length || ''}-question quiz: ${m.data.questions?.map((q) => q.question).slice(0, 5).join(' | ')}]`;
  if (m.kind === 'flashcards' && m.data) return `[I made flashcards: ${m.data.cards?.map((c) => c.front).slice(0, 8).join(' | ')}]`;
  return splitThinking(m.content).answer;
}

async function generate() {
  const s = state.settings;
  const userMsg = messages[messages.length - 1];
  const kind = userMsg.request && userMsg.request !== 'text' ? userMsg.request : 'text';
  const ctrl = new AbortController();
  streaming = { ctrl };
  setStreaming(true);

  // Live assistant element
  const el = h('div', { class: 'msg assistant streaming' });
  const status = h('div', { class: 'gen-status' }, h('span', { class: 'gen-spark', html: ICONS.spark }), h('span', { class: 'gen-text shimmer', text: 'Reading…' }));
  const body = h('div', { class: 'md body' });
  el.append(status, body);
  thread.append(el);
  scrollToEnd(true);
  const setStatus = (t) => { status.querySelector('.gen-text').textContent = t; };

  let model = state.model;
  let notice = '';
  let pageMeta = null;
  let recallCount = 0;
  let images = [];

  try {
    /* ---- Images & model routing ---- */
    const snapAtts = (userMsg.attachments || []).filter((a) => a.type === 'snap');
    if (snapAtts.length) {
      const caps = await ollama.modelCapabilities(s.ollamaUrl, state.model);
      if (caps.includes('vision')) model = state.model;
      else if (state.visionModel) model = state.visionModel;
      else model = null;
      if (model) {
        for (const a of snapAtts) {
          const src = await loadSnap(a.snapId);
          if (src) images.push(src.split(',')[1]);
        }
      } else {
        model = state.model;
        const hasText = snapAtts.some((a) => a.text);
        notice = hasText
          ? 'No vision model installed, so I used the **text inside your snap**. For diagrams & images run `ollama pull qwen2.5vl:3b`.'
          : 'I can’t see images yet — no vision model is installed. Run `ollama pull qwen2.5vl:3b` (fits your GPU), then try again.';
      }
    }

    /* ---- Page context ---- */
    let page = null;
    const tab = currentTab();
    if (contextOn && tab && readable(tab.url)) {
      setStatus('Reading the page…');
      page = await getPage();
    }

    /* ---- Memory ---- */
    const memories = s.memoryEnabled ? await db.all('memories') : [];
    const query = [userMsg.content, userMsg.attachments?.map((a) => a.text || '').join(' ')].join(' ');
    let recalled = [];
    if (s.crossChatRecall) {
      const past = (await pastMessages()).filter((m) => m.convId !== conv.id);
      recalled = recall(query, past);
      recallCount = recalled.length;
    }

    /* ---- Budget ---- */
    const numCtx = s.numCtx || 8192;
    const reserve = kind === 'text' ? Math.min(2048, Math.floor(numCtx * 0.25)) : Math.min(3072, Math.floor(numCtx * 0.35));
    let userContent = userContentOf(userMsg);
    if (kind === 'quiz') userContent += `\n\n${quizInstruction(5)}`;
    if (kind === 'flashcards') userContent += `\n\n${cardsInstruction(8)}`;
    const baseSys = systemPrompt(s, { memories, recall: recalled, hasImages: images.length > 0 });
    const fixed = estTokens(baseSys) + estTokens(userContent) + images.length * 900 + 64;
    const pageBudget = Math.max(0, Math.floor((numCtx - reserve - fixed) * 0.62));
    let pageCtx = null;
    if (page?.text && pageBudget > 200) {
      pageCtx = selectPageContext(page, query, pageBudget);
      pageMeta = { url: page.url, title: page.title, mode: pageCtx.mode };
    }
    const sys = systemPrompt(s, { memories, page, pageCtx, recall: recalled, hasImages: images.length > 0 });
    let histBudget = numCtx - reserve - estTokens(sys) - estTokens(userContent) - images.length * 900 - 64;

    const history = [];
    for (let i = messages.length - 2; i >= 0 && histBudget > 0; i--) {
      const m = messages[i];
      const content = m.role === 'user' ? userContentOf(m, { forHistory: true }) : assistantContentOf(m);
      const t = estTokens(content) + 6;
      if (t > histBudget) break;
      histBudget -= t;
      history.unshift({ role: m.role, content });
    }

    const payload = [{ role: 'system', content: sys }, ...history, { role: 'user', content: userContent, ...(images.length ? { images } : {}) }];

    /* ---- Generate ---- */
    setStatus(images.length ? 'Looking at your snap…' : 'Thinking…');
    const slowTimer = setTimeout(() => setStatus('Loading the model onto your GPU — the first load after starting your PC can take up to a minute…'), 3500);
    let raf = 0, latest = '';
    const paint = () => {
      raf = 0;
      if (kind !== 'text') {
        const n = (latest.match(/"(question|front)"/g) || []).length;
        setStatus(kind === 'quiz' ? `Writing your quiz… ${n ? `${n} question${n > 1 ? 's' : ''}` : ''}` : `Writing flashcards… ${n ? n : ''}`);
        return;
      }
      const stick = nearBottom();
      const { thinking, answer, thinkingOpen } = splitThinking(latest);
      if (thinkingOpen || (thinking && !answer.trim())) { setStatus('Reasoning…'); return; }
      status.classList.add('hidden');
      body.innerHTML = renderMarkdown(answer);
      enhance(body, { final: false });
      if (stick) scrollToEnd(true);
    };
    const res = await ollama.chat({
      url: s.ollamaUrl,
      model,
      messages: payload,
      keepAlive: s.keepAlive,
      signal: ctrl.signal,
      format: kind === 'quiz' ? QUIZ_SCHEMA : kind === 'flashcards' ? CARDS_SCHEMA : undefined,
      options: { temperature: kind === 'text' ? s.temperature : 0.4, num_ctx: numCtx, ...(kind !== 'text' ? { num_predict: reserve } : {}) },
      // Reasoning only for normal answers when the learner turned on Deep think; quizzes/cards stay fast.
      think: kind === 'text' ? !!s.deepThink : false,
      onToken: (_, full) => { clearTimeout(slowTimer); latest = full; if (!raf) raf = requestAnimationFrame(paint); },
      onThinking: (_, full) => {
        clearTimeout(slowTimer);
        setStatus(`Reasoning… ${full.split(/\s+/).length} words of thought`);
      },
    });
    clearTimeout(slowTimer);
    cancelAnimationFrame(raf);

    /* ---- Persist ---- */
    let rec = {
      id: db.uid(), convId: conv.id, role: 'assistant', content: res.content, thinking: res.thinking || '', kind: 'text', seq: messages.length,
      meta: { model, stats: res.stats, page: pageMeta, recall: recallCount, notice },
    };
    if (kind !== 'text') {
      const data = parseJsonLoose(res.content);
      const valid = kind === 'quiz'
        ? data?.questions?.length && data.questions.every((q) => Array.isArray(q.options) && q.options.length >= 2)
        : data?.cards?.length;
      if (valid) {
        if (kind === 'quiz') data.questions.forEach((q) => { q.answer = answerIndex(q); });
        rec = { ...rec, kind, data, content: '' };
      } else {
        rec.content = `I tried to build that ${kind === 'quiz' ? 'quiz' : 'set of flashcards'} but the model’s output wasn’t valid. Try again, or switch to a larger model in Settings.`;
      }
    }
    rec = await db.put('messages', rec);
    messages.push(rec);
    const stick = nearBottom();
    const finalEl = renderAssistant(rec);
    el.replaceWith(finalEl);
    thread.querySelectorAll('.msg.assistant .icon-btn[title="Regenerate"]').forEach((b, i, all) => { if (i < all.length - 1) b.remove(); });
    if (rec.kind !== 'text') finalEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (stick) scrollToEnd(true);
    await touchConversation(conv.pageUrl ? {} : { pageUrl: pageMeta?.url || '', pageTitle: pageMeta?.title || '' });
    if (messages.length === 2) nameConversation(userMsg, rec);
    scheduleSync();
  } catch (e) {
    if (e.kind === 'aborted') {
      if (e.partial) {
        const rec = await db.put('messages', { id: db.uid(), convId: conv.id, role: 'assistant', content: e.partial, kind: 'text', seq: messages.length, meta: { model, page: pageMeta, stopped: true } });
        messages.push(rec);
        el.replaceWith(renderAssistant(rec));
      } else el.remove();
    } else {
      if (e.kind === 'offline' || e.kind === 'cors') connect(true);
      const info = ollama.explainError(e, s.ollamaUrl);
      el.classList.remove('streaming');
      el.innerHTML = '';
      el.append(h('div', { class: 'error-card' },
        h('div', { class: 'error-title' }, h('span', { html: ICONS.power }), info.title),
        h('div', { class: 'md', html: renderMarkdown(info.body) }),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn sm primary', text: 'Retry', onclick: () => { el.remove(); generate(); } }),
          h('button', { class: 'btn sm', text: 'Setup guide', onclick: () => show('setup') }))));
    }
  } finally {
    streaming = null;
    setStreaming(false);
  }
}

/** Models sometimes answer with a letter ("B") or the option text instead of an index — accept all three. */
function answerIndex(q) {
  const opts = q.options.map((o) => String(o).trim().toLowerCase());
  const a = q.answer;
  if (typeof a === 'number' && Number.isFinite(a)) return Math.max(0, Math.min(opts.length - 1, Math.round(a)));
  const s = String(a ?? '').trim();
  if (/^\d+$/.test(s)) return Math.max(0, Math.min(opts.length - 1, Number(s)));
  const letter = s.match(/^\(?([A-Fa-f])[).:]?(\s|$)/);
  if (letter) return Math.min(opts.length - 1, letter[1].toUpperCase().charCodeAt(0) - 65);
  const exact = opts.indexOf(s.toLowerCase());
  if (exact >= 0) return exact;
  const partial = opts.findIndex((o) => o && (o.includes(s.toLowerCase()) || s.toLowerCase().includes(o)));
  return partial >= 0 ? partial : 0;
}

async function nameConversation(u, a) {
  const s = state.settings;
  let title = '';
  try {
    const r = await ollama.chat({
      url: s.ollamaUrl, model: state.model, stream: false, keepAlive: s.keepAlive,
      messages: titlePrompt(u.display || u.content, a.kind === 'text' ? a.content : JSON.stringify(a.data).slice(0, 400)),
      // Same num_ctx as chats — a different value would force Ollama to reload the model.
      options: { temperature: 0.3, num_predict: 24, num_ctx: s.numCtx || 8192 },
      think: false,
    });
    title = splitThinking(r.content).answer.replace(/["*#\n]/g, '').trim().slice(0, 60);
  } catch {}
  if (title && conv) {
    await touchConversation({ title });
    emit('conv-title', conv);
  }
}

/* ---------------- Export ---------------- */

export async function exportConversation(id) {
  const c = await db.get('conversations', id);
  const msgs = await db.messagesOf(id);
  let md = `# ${c.title}\n\n`;
  if (c.pageUrl) md += `Source: [${c.pageTitle || c.pageUrl}](${c.pageUrl})\n\n`;
  for (const m of msgs) {
    if (m.role === 'user') {
      const q = m.attachments?.find((a) => a.type === 'quote');
      md += `---\n\n**You:**${q ? `\n\n> ${q.text.replace(/\n/g, '\n> ')}` : ''}\n\n${m.display || m.content}\n\n`;
    } else {
      md += `**Lumen:**\n\n${plainOf(m) && m.kind !== 'text' ? plainOf(m) : splitThinking(m.content).answer}\n\n`;
    }
  }
  download(`${c.title.replace(/[^\w\- ]+/g, '').trim() || 'lumen-chat'}.md`, md, 'text/markdown');
}

export async function renameConversation(id) {
  const c = await db.get('conversations', id);
  const t = await promptDialog('Rename chat', c.title);
  if (t) {
    await db.put('conversations', { ...c, title: t });
    if (conv?.id === id) conv.title = t;
  }
}
