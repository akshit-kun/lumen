// Tiny DOM helpers, icon set, toasts and modals shared by all Lumen pages.

const P = (d, extra = '') => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

export const ICONS = {
  spark: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2c.4 4.9 2.9 8.6 8 10-5.1 1.4-7.6 5.1-8 10-.4-4.9-2.9-8.6-8-10 5.1-1.4 7.6-5.1 8-10z"/></svg>',
  logo: '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M11 2.5c.45 5.1 2.95 8.2 8.2 9.5-5.25 1.3-7.75 4.4-8.2 9.5-.45-5.1-2.95-8.2-8.2-9.5 5.25-1.3 7.75-4.4 8.2-9.5z"/><path fill="currentColor" d="M19.2 2c.15 1.75.95 2.8 2.8 3.25-1.85.45-2.65 1.5-2.8 3.25-.15-1.75-.95-2.8-2.8-3.25 1.85-.45 2.65-1.5 2.8-3.25z"/></svg>',
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  history: P('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  library: P('<rect x="3" y="7" width="14" height="13" rx="2.5"/><path d="M7 4h11.5A2.5 2.5 0 0 1 21 6.5V16"/>'),
  settings: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  send: P('<path d="M12 19V5M5 12l7-7 7 7"/>', 'stroke-width="2.2"'),
  stop: '<svg viewBox="0 0 24 24" width="14" height="14"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>',
  snap: P('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3.2"/>'),
  close: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  copy: P('<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  check: P('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'stroke-width="2.2"'),
  refresh: P('<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>'),
  speaker: P('<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>'),
  bookmark: P('<path d="M6 4h12v17l-6-4-6 4z"/>'),
  bookmarkFill: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M6 4h12v17l-6-4-6 4z"/></svg>',
  edit: P('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
  trash: P('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  pin: P('<path d="M9 4h6l-1 5 4 4H6l4-4-1-5zM12 13v8"/>'),
  page: P('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>'),
  eye: P('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: P('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  chevron: P('<path d="M6 9l6 6 6-6"/>'),
  chevronRight: P('<path d="M9 6l6 6-6 6"/>'),
  back: P('<path d="M15 6l-6 6 6 6"/>'),
  down: P('<path d="M12 5v14M5 12l7 7 7-7"/>'),
  sum: P('<path d="M4 6h16M4 12h10M4 18h7"/>'),
  key: P('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>'),
  quiz: P('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01"/>'),
  cards: P('<rect x="3" y="7" width="14" height="13" rx="2.5"/><path d="M7 4h11.5A2.5 2.5 0 0 1 21 6.5V16"/>'),
  baby: P('<circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0"/>'),
  map: P('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>'),
  brain: P('<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3h0a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3h0a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>'),
  image: P('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  cloud: P('<path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9H7z"/>'),
  download: P('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>'),
  upload: P('<path d="M12 20V8M7 13l5-5 5 5M5 4h14"/>'),
  more: P('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', 'stroke-width="2.6"'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  bolt: P('<path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z"/>'),
  external: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  power: P('<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>'),
  quote: P('<path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/>'),
  sparkles: P('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
};

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function iconBtn(icon, title, onClick, cls = '') {
  return h('button', { class: `icon-btn ${cls}`, title, 'aria-label': title, html: ICONS[icon] || icon, onclick: onClick });
}

/* ---------- Toasts ---------- */
let toastWrap;
export function toast(msg, { type = 'info', timeout = 2600, action } = {}) {
  if (!toastWrap) { toastWrap = h('div', { class: 'toasts' }); document.body.append(toastWrap); }
  const t = h('div', { class: `toast ${type}` },
    h('span', { class: 'toast-ico', html: type === 'ok' ? ICONS.check : type === 'error' ? ICONS.close : ICONS.spark }),
    h('span', { class: 'toast-msg', text: msg }),
    action ? h('button', { class: 'toast-act', text: action.label, onclick: () => { action.run(); t.remove(); } }) : null);
  toastWrap.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, timeout);
}

/* ---------- Modal ---------- */
export function modal({ title, body, actions = [], wide = false, onClose } = {}) {
  const close = () => { wrap.classList.remove('show'); setTimeout(() => wrap.remove(), 200); onClose?.(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog' },
    title ? h('div', { class: 'modal-head' }, h('h3', { text: title }), iconBtn('close', 'Close', close)) : null,
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-actions' }, actions.map((a) =>
      h('button', { class: `btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}`, text: a.label, onclick: async () => { const r = await a.run?.(); if (r !== false) close(); } }))) : null);
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, box);
  document.body.append(wrap);
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => wrap.classList.add('show'));
  return { close, box };
}

export function confirmDialog(title, text, { danger = false, okLabel = 'Confirm' } = {}) {
  return new Promise((resolve) => {
    let decided = false;
    modal({
      title,
      body: h('p', { class: 'muted', text }),
      actions: [
        { label: 'Cancel', run: () => { decided = true; resolve(false); } },
        { label: okLabel, primary: !danger, danger, run: () => { decided = true; resolve(true); } },
      ],
      onClose: () => { if (!decided) resolve(false); },
    });
  });
}

export function promptDialog(title, value = '', { placeholder = '', okLabel = 'Save', multiline = false } = {}) {
  return new Promise((resolve) => {
    const input = multiline
      ? h('textarea', { class: 'input', rows: 4, placeholder })
      : h('input', { class: 'input', placeholder });
    input.value = value;
    let decided = false;
    const m = modal({
      title,
      body: input,
      actions: [
        { label: 'Cancel', run: () => { decided = true; resolve(null); } },
        { label: okLabel, primary: true, run: () => { decided = true; resolve(input.value.trim()); } },
      ],
      onClose: () => { if (!decided) resolve(null); },
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) { decided = true; resolve(input.value.trim()); m.close(); } });
    setTimeout(() => { input.focus(); input.select?.(); }, 50);
  });
}

/* ---------- Formatting ---------- */
export function timeAgo(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function hostOf(url = '') {
  try {
    const u = new URL(url);
    if (u.protocol === 'chrome-extension:') {
      const f = u.searchParams.get('file');
      return f ? hostOf(f) || 'PDF' : 'Lumen';
    }
    return u.hostname.replace(/^www\./, '') || (u.protocol === 'file:' ? 'local file' : '');
  } catch { return ''; }
}

export function favicon(url, size = 32) {
  try {
    const u = new URL(chrome.runtime.getURL('/_favicon/'));
    u.searchParams.set('pageUrl', url);
    u.searchParams.set('size', String(size));
    return u.toString();
  } catch { return ''; }
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function download(filename, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
