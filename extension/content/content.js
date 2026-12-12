// Lumen content script: floating "Ask" pill on selection, page reader, and freeze-frame snapshot.
// Runs on every page (and inside Lumen Reader). Everything renders inside a closed Shadow DOM
// so page styles can't break it and it can't break the page.
(() => {
  // After the extension is reloaded/updated, the old copy of this script is orphaned (its
  // chrome.runtime is gone) but still shares this window. Only skip if a *live* copy exists.
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  if (window.__lumenAlive?.()) return;
  window.__lumenTeardown?.();
  window.__lumenAlive = alive;
  const cleanups = [];
  const listen = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); };
  window.__lumenTeardown = () => { cleanups.forEach((f) => f()); try { host?.remove(); } catch {} };
  // An orphaned copy cleans up after itself the first time the user interacts.
  const orphaned = () => { if (alive()) return false; window.__lumenTeardown?.(); return true; };

  const OWN = chrome.runtime.getURL('');
  const IS_READER = location.href.startsWith(OWN + 'reader/');
  const IS_TOP = window === window.top;

  let settings = { enabled: true, showAskButton: true, showQuickActions: true, blockedSites: [] };
  let myTabId = null;

  const DEFAULT_KEYS = { enabled: true, showAskButton: true, showQuickActions: true, blockedSites: [] };
  chrome.storage.local.get('settings').then(({ settings: s }) => {
    settings = { ...DEFAULT_KEYS, ...(s || {}) };
  }).catch(() => {});
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.settings) {
      settings = { ...DEFAULT_KEYS, ...(c.settings.newValue || {}) };
      if (!active()) hidePill();
    }
  });
  if (IS_READER && chrome.tabs?.getCurrent) chrome.tabs.getCurrent((t) => { myTabId = t?.id ?? null; });

  const blocked = () => (settings.blockedSites || []).some((d) => d && location.hostname.endsWith(d.trim()));
  const active = () => settings.enabled !== false && !blocked();

  /* ---------------------------------------------------------------- */
  /* Shadow root host                                                  */
  /* ---------------------------------------------------------------- */

  let host, root;
  function ensureRoot() {
    if (root && host.isConnected) return root;
    host = document.createElement('lumen-root');
    host.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;';
    root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.appendChild(style);
    (document.documentElement || document.body).appendChild(host);
    return root;
  }

  const ICON = {
    spark: '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="M12 2c.4 4.9 2.9 8.6 8 10-5.1 1.4-7.6 5.1-8 10-.4-4.9-2.9-8.6-8-10 5.1-1.4 7.6-5.1 8-10z"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
    baby: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0"/></svg>',
    sum: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h7"/></svg>',
    quiz: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01"/></svg>',
    cards: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="7" width="14" height="13" rx="2.5"/><path d="M7 4h11.5A2.5 2.5 0 0 1 21 6.5V16"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  };

  /* ---------------------------------------------------------------- */
  /* Ask pill                                                          */
  /* ---------------------------------------------------------------- */

  let pill = null, pillText = '', pillSurround = '';

  function buildPill() {
    const r = ensureRoot();
    pill = document.createElement('div');
    pill.className = 'pill';
    pill.innerHTML = `
      <button class="ask" data-mode="ask" title="Ask Lumen (opens side panel)">${ICON.spark}<span>Ask</span></button>
      <span class="sep"></span>
      <div class="quick">
        <button data-mode="explain" data-tip="Explain">${ICON.bulb}</button>
        <button data-mode="simplify" data-tip="Like I'm 5">${ICON.baby}</button>
        <button data-mode="summarize" data-tip="Summarize">${ICON.sum}</button>
        <button data-mode="quiz" data-tip="Quiz me">${ICON.quiz}</button>
        <button data-mode="flashcards" data-tip="Flashcards">${ICON.cards}</button>
      </div>`;
    pill.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    pill.addEventListener('pointerup', (e) => e.stopPropagation());
    pill.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      e.preventDefault(); e.stopPropagation();
      const mode = btn.dataset.mode;
      btn.classList.add('pressed');
      chrome.runtime.sendMessage({
        type: 'lumen:ask',
        mode,
        text: pillText,
        surrounding: pillSurround,
        page: { url: topUrl(), title: document.title },
      }).catch(() => toast('Lumen was updated — please refresh this page.'));
      setTimeout(hidePill, 120);
    });
    r.appendChild(pill);
  }

  function topUrl() {
    try { return window.top.location.href; } catch { return location.href; }
  }

  function showPill(rect, text, surround) {
    if (!pill || !pill.isConnected) buildPill();
    pillText = text;
    pillSurround = surround;
    pill.classList.toggle('compact', !settings.showQuickActions);
    pill.classList.remove('show');
    pill.style.visibility = 'hidden';
    pill.style.display = 'flex';
    const w = pill.offsetWidth || 260, h = pill.offsetHeight || 38;
    const sx = window.scrollX, sy = window.scrollY;
    let top = rect.top + sy - h - 10;
    let below = false;
    if (rect.top - h - 10 < 4) { top = rect.bottom + sy + 10; below = true; }
    let left = rect.left + sx + rect.width / 2 - w / 2;
    left = Math.max(sx + 8, Math.min(left, sx + document.documentElement.clientWidth - w - 8));
    pill.style.top = `${top}px`;
    pill.style.left = `${left}px`;
    pill.classList.toggle('below', below);
    pill.style.visibility = '';
    requestAnimationFrame(() => pill.classList.add('show'));
  }

  function hidePill() {
    if (pill) { pill.classList.remove('show'); pill.style.display = 'none'; }
  }

  function inEditable(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el) return false;
    if (el.closest('input, textarea, [contenteditable=""], [contenteditable="true"]')) return true;
    return false;
  }

  function surroundingText(range) {
    let el = range.startContainer;
    if (el.nodeType !== 1) el = el.parentElement;
    const block = el?.closest('p, li, td, th, blockquote, dd, dt, figcaption, h1, h2, h3, h4, h5, h6, pre') ||
      el?.closest('section, article, div') || el;
    const t = (block?.innerText || '').replace(/\s+/g, ' ').trim();
    return t.length > 1800 ? t.slice(0, 1800) + '…' : t;
  }

  function evaluateSelection() {
    if (!active() || !settings.showAskButton) return hidePill();
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return hidePill();
    const text = sel.toString().trim();
    if (text.length < 2) return hidePill();
    const range = sel.getRangeAt(0);
    if (inEditable(range.startContainer)) return hidePill();
    let rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      const rects = range.getClientRects();
      if (!rects.length) return hidePill();
      rect = rects[0];
    }
    showPill(rect, text.slice(0, 12000), surroundingText(range));
  }

  let selTimer = null;
  const queueEval = () => {
    if (orphaned()) return;
    clearTimeout(selTimer);
    selTimer = setTimeout(evaluateSelection, 30);
  };
  listen(document, 'mouseup', (e) => { if (e.button === 0) queueEval(); }, true);
  listen(document, 'keyup', (e) => { if (e.shiftKey || e.key === 'Shift' || (e.key === 'a' && (e.ctrlKey || e.metaKey))) queueEval(); }, true);
  listen(document, 'selectionchange', () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) hidePill();
  });
  listen(document, 'keydown', (e) => { if (e.key === 'Escape') hidePill(); }, true);
  listen(window, 'resize', hidePill);

  /* ---------------------------------------------------------------- */
  /* Page extraction                                                   */
  /* ---------------------------------------------------------------- */

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'CANVAS', 'IFRAME', 'NAV', 'FOOTER', 'BUTTON', 'SELECT', 'OPTION', 'TEXTAREA', 'INPUT', 'FORM', 'HEAD', 'TEMPLATE', 'LUMEN-ROOT', 'VIDEO', 'AUDIO', 'MATH']);
  const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI', 'TABLE', 'TR', 'BLOCKQUOTE', 'PRE', 'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'HEADER', 'MAIN', 'ASIDE', 'BR', 'HR', 'CAPTION', 'TBODY', 'THEAD']);
  const JUNK = /(^|\s|-)(nav|navbar|navbox|menu|footer|sidebar|cookie|consent|banner|advert|ads?|promo|share|social|comment|related|newsletter|subscribe|breadcrumb|mw-editsection|reflist|references|sistersitebox|noprint|toc|catlinks|mw-jump|hatnote|printfooter|skip)(\s|-|$)/i;

  function extractPage() {
    const candidates = ['#mw-content-text', 'article', 'main', '[role="main"]', '#content', '.post-content', '.entry-content', '.article-body', '#main'];
    let rootEl = null;
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (el && (el.textContent || '').trim().length > 600) { rootEl = el; break; }
    }
    rootEl = rootEl || document.body;
    const out = [];
    const headings = [];
    let budget = 400000;

    const walk = (node, depth) => {
      if (budget <= 0) return;
      if (node.nodeType === 3) {
        const t = node.nodeValue.replace(/\s+/g, ' ');
        if (t.trim()) { out.push(t); budget -= t.length; }
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node;
      const tag = el.tagName;
      if (SKIP.has(tag)) return;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return;
      if (tag === 'SUP' && el.classList.contains('reference')) return;
      if (el !== rootEl && depth > 0 && typeof el.className === 'string' && JUNK.test(el.className)) return;
      if (el.id && JUNK.test(el.id) && el !== rootEl) return;
      if (/^H[1-6]$/.test(tag)) {
        const t = el.textContent.replace(/\s+/g, ' ').replace(/\[edit\]/gi, '').trim();
        if (t) {
          out.push(`\n\n${'#'.repeat(+tag[1])} ${t}\n`);
          headings.push({ level: +tag[1], text: t });
        }
        return;
      }
      if (tag === 'PRE') { out.push('\n```\n' + el.textContent.slice(0, 8000) + '\n```\n'); return; }
      if (tag === 'IMG') { const a = el.getAttribute('alt'); if (a && a.length > 3) out.push(` [image: ${a}] `); return; }
      if (tag === 'LI') out.push('\n- ');
      else if (tag === 'TD' || tag === 'TH') out.push(' | ');
      else if (BLOCK.has(tag)) out.push('\n');
      if (el.shadowRoot) for (const c of el.shadowRoot.childNodes) walk(c, depth + 1);
      for (const c of el.childNodes) walk(c, depth + 1);
      if (BLOCK.has(tag)) out.push('\n');
    };
    walk(rootEl, 0);

    const text = out.join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/ {2,}/g, ' ')
      .trim();

    const meta = (n) => document.querySelector(`meta[name="${n}"], meta[property="${n}"]`)?.getAttribute('content') || '';
    return {
      url: location.href,
      title: document.title,
      description: meta('description') || meta('og:description'),
      siteName: meta('og:site_name') || location.hostname,
      text,
      headings: headings.slice(0, 80),
      kind: 'web',
    };
  }

  async function extractGoogleDoc() {
    const m = location.pathname.match(/^\/(document|presentation|spreadsheets)\/d\/([^/]+)/);
    if (location.hostname !== 'docs.google.com' || !m) return null;
    const [, kind, id] = m;
    const urls = {
      document: `/document/d/${id}/export?format=txt`,
      presentation: `/presentation/d/${id}/export/txt`,
      spreadsheets: `/spreadsheets/d/${id}/export?format=csv`,
    };
    try {
      const res = await fetch(urls[kind], { credentials: 'include' });
      if (!res.ok) return null;
      const text = (await res.text()).trim();
      if (!text) return null;
      return {
        url: location.href,
        title: document.title.replace(/ - Google (Docs|Slides|Sheets)$/, ''),
        description: '',
        siteName: 'Google ' + ({ document: 'Docs', presentation: 'Slides', spreadsheets: 'Sheets' })[kind],
        text: text.slice(0, 400000),
        headings: [],
        kind: 'gdoc',
      };
    } catch { return null; }
  }

  async function getPage() {
    if (IS_READER && window.__lumenReaderPage) return window.__lumenReaderPage();
    return (await extractGoogleDoc()) || extractPage();
  }

  /* ---------------------------------------------------------------- */
  /* Snapshot overlay                                                  */
  /* ---------------------------------------------------------------- */

  let snapEl = null;

  async function beginSnap(screenshot) {
    if (!IS_TOP) return;
    hidePill();
    if (!screenshot && IS_READER && window.__lumenReaderCapture) screenshot = await window.__lumenReaderCapture();
    if (!screenshot) {
      try {
        const r = await chrome.runtime.sendMessage({ type: 'lumen:capture' });
        screenshot = r?.dataUrl;
      } catch {}
    }
    if (!screenshot) { toast('Couldn’t capture this page.'); return; }
    endSnap();
    const r = ensureRoot();
    snapEl = document.createElement('div');
    snapEl.className = 'snap';
    snapEl.innerHTML = `
      <img class="frozen" alt="" draggable="false">
      <div class="shade"></div>
      <div class="box" hidden><span class="dims"></span></div>
      <div class="hint">${ICON.spark}<b>Drag to snap</b><span>Esc to cancel · Enter for full view</span></div>
      <div class="flash"></div>`;
    const img = snapEl.querySelector('img');
    img.src = screenshot;
    r.appendChild(snapEl);

    const box = snapEl.querySelector('.box');
    const dims = snapEl.querySelector('.dims');
    const shade = snapEl.querySelector('.shade');
    let start = null, cur = null;

    const rectOf = () => {
      const x = Math.min(start.x, cur.x), y = Math.min(start.y, cur.y);
      return { x, y, w: Math.abs(cur.x - start.x), h: Math.abs(cur.y - start.y) };
    };
    const draw = () => {
      const { x, y, w, h } = rectOf();
      box.hidden = false;
      shade.classList.add('cut');
      Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      dims.textContent = `${Math.round(w)} × ${Math.round(h)}`;
    };

    snapEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      snapEl.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY };
      cur = { ...start };
      snapEl.classList.add('dragging');
    });
    snapEl.addEventListener('pointermove', (e) => {
      if (!start) return;
      cur = { x: e.clientX, y: e.clientY };
      draw();
    });
    snapEl.addEventListener('pointerup', (e) => {
      if (!start) return;
      cur = { x: e.clientX, y: e.clientY };
      const rr = rectOf();
      start = null;
      snapEl.classList.remove('dragging');
      if (rr.w < 8 || rr.h < 8) { box.hidden = true; shade.classList.remove('cut'); return; }
      finishSnap(img, rr);
    });
    snapEl.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('keydown', snapKeys, true);
  }

  function snapKeys(e) {
    if (!snapEl) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endSnap(); }
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      finishSnap(snapEl.querySelector('img'), { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });
    }
  }

  function endSnap() {
    document.removeEventListener('keydown', snapKeys, true);
    if (snapEl) { snapEl.remove(); snapEl = null; }
  }

  async function finishSnap(img, rr) {
    const sx = img.naturalWidth / window.innerWidth;
    const sy = img.naturalHeight / window.innerHeight;
    const srcW = rr.w * sx, srcH = rr.h * sy;
    const MAX = 1280;
    const k = Math.min(1, MAX / Math.max(srcW, srcH));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(srcW * k));
    c.height = Math.max(1, Math.round(srcH * k));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, rr.x * sx, rr.y * sy, srcW, srcH, 0, 0, c.width, c.height);
    const image = c.toDataURL('image/jpeg', 0.9);

    const text = textInRect(rr);
    snapEl?.classList.add('done');
    setTimeout(endSnap, 260);
    try {
      await chrome.runtime.sendMessage({ type: 'lumen:snap-done', image, text, page: { url: topUrl(), title: document.title } });
      toast('Snapped — ready in Lumen', true);
    } catch {
      toast('Lumen was updated — please refresh this page.');
    }
  }

  /** Grab the real text that sits under the snapped rectangle (works for web pages and PDF text layers). */
  function textInRect(rr) {
    const R = { l: rr.x, t: rr.y, r: rr.x + rr.w, b: rr.y + rr.h };
    const hit = (b) => b.right > R.l && b.left < R.r && b.bottom > R.t && b.top < R.b && b.width > 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || SKIP.has(p.tagName) || p.closest('lumen-root')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const parts = [];
    const range = document.createRange();
    let n, scanned = 0, total = 0, lastTop = null;
    while ((n = walker.nextNode()) && scanned < 40000 && total < 8000) {
      scanned++;
      const pb = n.parentElement.getBoundingClientRect();
      if (!hit(pb)) continue;
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter(hit);
      if (!rects.length) continue;
      const t = n.nodeValue.replace(/\s+/g, ' ');
      const top = rects[0].top;
      if (lastTop !== null && Math.abs(top - lastTop) > 6) parts.push('\n');
      lastTop = top;
      parts.push(t);
      total += t.length;
    }
    return parts.join('').replace(/\n\s*\n+/g, '\n').replace(/ +/g, ' ').trim();
  }

  /* ---------------------------------------------------------------- */
  /* Toast                                                             */
  /* ---------------------------------------------------------------- */

  function toast(msg, ok = false) {
    if (!IS_TOP) return;
    const r = ensureRoot();
    const t = document.createElement('div');
    t.className = 'toast' + (ok ? ' ok' : '');
    t.innerHTML = `${ok ? ICON.check : ICON.spark}<span></span>`;
    t.querySelector('span').textContent = msg;
    r.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2400);
  }

  /* ---------------------------------------------------------------- */
  /* Messages                                                          */
  /* ---------------------------------------------------------------- */

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg?.type?.startsWith('lumen:')) return;
    if (IS_READER) {
      if (msg.__targetTab == null || msg.__targetTab !== myTabId) return;
    } else if (!IS_TOP && msg.type !== 'lumen:get-selection') {
      return;
    }
    switch (msg.type) {
      case 'lumen:ping':
        sendResponse({ ok: true });
        return;
      case 'lumen:get-selection':
        sendResponse({ text: window.getSelection()?.toString().trim() || '' });
        return;
      case 'lumen:get-page':
        getPage().then(sendResponse).catch((e) => sendResponse({ error: String(e) }));
        return true;
      case 'lumen:toast':
        toast(msg.text || '');
        sendResponse({ ok: true });
        return;
      case 'lumen:snap-begin':
        if (!active()) { sendResponse({ ok: false }); return; }
        beginSnap(msg.screenshot);
        sendResponse({ ok: true });
        return;
    }
  });

  /* ---------------------------------------------------------------- */
  /* Styles (Claude-inspired palette)                                  */
  /* ---------------------------------------------------------------- */

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: ui-sans-serif, -apple-system, "Segoe UI", Inter, Roboto, sans-serif; }
    .pill {
      position: absolute; display: none; align-items: center; gap: 2px;
      padding: 3px; border-radius: 10px;
      background: #262624; color: #eceae2;
      box-shadow: 0 6px 20px -8px rgba(20,20,19,.4), 0 0 0 1px rgba(236,234,226,.1);
      opacity: 0; transform: translateY(6px) scale(.96); transform-origin: center bottom;
      transition: opacity .16s ease, transform .2s cubic-bezier(.2,.9,.3,1.2);
      pointer-events: auto; user-select: none;
    }
    .pill.below { transform-origin: center top; transform: translateY(-6px) scale(.96); }
    .pill.show { opacity: 1; transform: none; }
    .pill button {
      all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      height: 28px; min-width: 28px; border-radius: 7px; color: #9c9a92; position: relative;
      transition: background .15s, color .15s, transform .1s;
    }
    .pill button:hover { background: rgba(236,234,226,.08); color: #eceae2; }
    .pill button:active, .pill button.pressed { transform: scale(.94); }
    .pill .ask {
      gap: 6px; padding: 0 10px 0 8px; color: #eceae2; font-size: 13px; font-weight: 500;
    }
    .pill .ask svg { color: #d97757; width: 13px; height: 13px; }
    .pill .sep { width: 1px; height: 16px; background: rgba(236,234,226,.12); margin: 0 3px; }
    .pill .quick { display: flex; gap: 1px; }
    .pill.compact .quick, .pill.compact .sep { display: none; }
    .pill [data-tip]:hover::after {
      content: attr(data-tip); position: absolute; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%);
      background: #262624; color: #eceae2; font-size: 11.5px; padding: 4px 8px; border-radius: 6px; white-space: nowrap;
      box-shadow: 0 0 0 1px rgba(236,234,226,.1); pointer-events: none;
    }
    .pill.below [data-tip]:hover::after { bottom: auto; top: calc(100% + 8px); }

    .snap { position: fixed; inset: 0; cursor: crosshair; touch-action: none; }
    .snap .frozen { position: absolute; inset: 0; width: 100vw; height: 100vh; user-select: none; pointer-events: none; }
    .snap .shade { position: absolute; inset: 0; background: rgba(20,20,19,.42); transition: background .2s; }
    .snap .shade.cut { background: transparent; }
    .snap .box {
      position: absolute; border: 1.5px solid #fff; border-radius: 2px;
      box-shadow: 0 0 0 100vmax rgba(20,20,19,.48);
    }
    .snap .dims {
      position: absolute; top: -26px; left: 0; background: #262624; color: #eceae2; font: 600 11.5px/1 ui-sans-serif, "Segoe UI", sans-serif;
      padding: 5px 7px; border-radius: 6px; white-space: nowrap;
    }
    .snap .hint {
      position: absolute; top: 18px; left: 50%; transform: translateX(-50%);
      display: flex; align-items: center; gap: 10px; padding: 9px 16px 9px 13px; border-radius: 999px;
      background: #262624; color: #eceae2; font-size: 12.5px; box-shadow: 0 0 0 1px rgba(236,234,226,.1);
      pointer-events: none;
    }
    .snap .hint svg { color: #d97757; }
    .snap .hint span { color: #a8a69e; font-size: 12px; }
    .snap.dragging .hint { opacity: 0; transition: opacity .15s; }
    .snap .flash { position: absolute; inset: 0; background: #fff; opacity: 0; animation: flash .3s ease-out; pointer-events: none; }
    .snap.done .box { border-color: #fff; transition: border-color .1s; }
    .snap.done { opacity: 0; transition: opacity .25s ease .05s; }
    @keyframes flash { 0% { opacity: .25; } 100% { opacity: 0; } }
    @keyframes drop { from { opacity: 0; transform: translate(-50%, -10px); } }

    .toast {
      position: fixed; top: 18px; right: 18px; display: flex; align-items: center; gap: 9px;
      padding: 10px 15px 10px 12px; border-radius: 12px; background: #1f1e1d; color: #faf9f5; font-size: 13px;
      box-shadow: 0 14px 34px -12px rgba(0,0,0,.5); opacity: 0; transform: translateY(-8px);
      transition: opacity .2s, transform .25s cubic-bezier(.2,.9,.3,1.2); pointer-events: none;
    }
    .toast svg { color: #d97757; flex: none; }
    .toast.ok svg { color: #7fb77e; }
    .toast.show { opacity: 1; transform: none; }
  `;
})();
