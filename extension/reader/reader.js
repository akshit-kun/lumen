// Lumen Reader — a lightweight pdf.js viewer with a real text layer, so the Ask pill,
// snapshots, and page context all work inside PDFs.
import { pdfjs, textContentToString } from '../shared/pdftext.js';
import { getSettings, applyTheme } from '../shared/settings.js';
import { ICONS } from '../shared/ui.js';

const $ = (id) => document.getElementById(id);
const src = new URLSearchParams(location.search).get('file') || '';
let doc = null;
let scale = 1.25;
let fitWidth = true;
const pages = [];         // { el, page, viewport, rendered, renderTask }
let textCache = null;

async function main() {
  applyTheme(await getSettings());
  $('rlogo').innerHTML = ICONS.logo;
  $('snap').innerHTML = `${ICONS.snap}<span>Snap</span>`;
  $('ask').innerHTML = `${ICONS.spark}<span>Ask Lumen</span>`;
  $('original').innerHTML = ICONS.external;
  $('original').href = src ? src + (src.includes('#') ? '&nolumen' : '#nolumen') : '#';

  const { id: windowId } = await chrome.windows.getCurrent();
  $('ask').onclick = () => { chrome.sidePanel.open({ windowId }).catch(() => {}); };
  $('snap').onclick = () => chrome.tabs.getCurrent((t) => chrome.runtime.sendMessage({ type: 'lumen:snap-start', tabId: t?.id }));
  $('zoom-in').onclick = () => setScale(scale * 1.15, false);
  $('zoom-out').onclick = () => setScale(scale / 1.15, false);
  $('zoom-label').onclick = () => { fitWidth = true; setScale(fitScale(), true); };
  $('page-in').onchange = () => {
    const n = Math.max(1, Math.min(pages.length, parseInt($('page-in').value, 10) || 1));
    pages[n - 1]?.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  window.addEventListener('resize', debounce(() => { if (fitWidth) setScale(fitScale(), true); }, 200));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); setScale(scale * 1.15, false); }
    if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); setScale(scale / 1.15, false); }
  });

  if (!src) return fail('No PDF specified.');
  document.title = decodeURIComponent(src.split('/').pop().split(/[?#]/)[0]) || 'Lumen Reader';
  $('title').textContent = document.title;
  $('sub').textContent = hostOf(src);

  try {
    const lib = await pdfjs();
    const res = await fetch(src, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
  } catch (e) {
    const isFile = src.startsWith('file:');
    return fail(isFile
      ? 'Lumen needs permission to open local files. Go to chrome://extensions → Lumen → Details → turn on “Allow access to file URLs”, then reload this tab.'
      : `Couldn’t load this PDF (${e.message}).`, true);
  }

  try {
    const meta = await doc.getMetadata();
    const t = meta?.info?.Title;
    if (t && t.trim().length > 3) { document.title = t; $('title').textContent = t; }
  } catch {}
  $('page-count').textContent = `/ ${doc.numPages}`;
  $('state').remove();
  await buildPages();
  setTimeout(() => $('hint').classList.add('show'), 600);
  setTimeout(() => $('hint').classList.remove('show'), 6000);
}

function fail(msg, retry) {
  $('state').innerHTML = '';
  $('state').append(
    Object.assign(document.createElement('h3'), { textContent: 'Can’t open this PDF' }),
    Object.assign(document.createElement('div'), { textContent: msg }));
  if (retry) {
    const a = Object.assign(document.createElement('a'), { className: 'btn', textContent: 'Open in Chrome’s viewer instead', href: src + '#nolumen' });
    $('state').append(a);
  }
}

function fitScale() {
  const first = pages[0];
  if (!first) return scale;
  const base = first.page.getViewport({ scale: 1 }).width;
  const avail = $('pages').clientWidth - 48;
  return Math.max(0.5, Math.min(2.5, avail / base));
}

async function buildPages() {
  const container = $('pages');
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const el = document.createElement('div');
    el.className = 'page';
    el.dataset.n = i;
    container.append(el);
    pages.push({ el, page, rendered: 0 });
    if (i === 1) scale = fitScale();
    layout(pages[i - 1]);
  }
  setZoomLabel();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const p = pages[Number(e.target.dataset.n) - 1];
      if (e.isIntersecting) render(p);
    }
  }, { root: container, rootMargin: '600px 0px' });
  pages.forEach((p) => io.observe(p.el));

  const pageIo = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting && e.intersectionRatio > 0.4) $('page-in').value = e.target.dataset.n;
  }, { root: container, threshold: [0.4] });
  pages.forEach((p) => pageIo.observe(p.el));
  // Don't wait for the observer to paint the first screen.
  pages.slice(0, 2).forEach((p) => render(p));
}

function layout(p) {
  p.viewport = p.page.getViewport({ scale });
  p.el.style.width = `${Math.floor(p.viewport.width)}px`;
  p.el.style.height = `${Math.floor(p.viewport.height)}px`;
  p.el.style.setProperty('--scale-factor', String(scale));
}

async function render(p) {
  if (p.rendered === scale) return;
  p.rendered = scale;
  p.renderTask?.cancel();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(p.viewport.width * dpr);
  canvas.height = Math.floor(p.viewport.height * dpr);
  const ctx = canvas.getContext('2d');
  const task = p.page.render({ canvasContext: ctx, viewport: p.viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
  p.renderTask = task;
  try { await task.promise; } catch { return; }
  if (p.rendered !== scale) return;

  const textDiv = document.createElement('div');
  textDiv.className = 'textLayer';
  try {
    const lib = await pdfjs();
    const tl = new lib.TextLayer({ textContentSource: p.page.streamTextContent(), container: textDiv, viewport: p.viewport });
    await tl.render();
  } catch (e) { console.warn('text layer', e); }
  const num = Object.assign(document.createElement('div'), { className: 'page-num', textContent: p.el.dataset.n });
  p.el.replaceChildren(canvas, textDiv, num);
}

function setScale(s, isFit) {
  fitWidth = isFit;
  scale = Math.max(0.4, Math.min(4, s));
  const container = $('pages');
  const ratio = container.scrollTop / Math.max(1, container.scrollHeight);
  pages.forEach((p) => { layout(p); p.rendered = 0; p.el.replaceChildren(); });
  container.scrollTop = ratio * container.scrollHeight;
  setZoomLabel();
  // Re-render visible pages.
  const r = container.getBoundingClientRect();
  pages.forEach((p) => { const b = p.el.getBoundingClientRect(); if (b.bottom > r.top - 600 && b.top < r.bottom + 600) render(p); });
}

function setZoomLabel() { $('zoom-label').textContent = `${Math.round(scale * 100)}%`; }

function hostOf(u) {
  try { const x = new URL(u); return x.protocol === 'file:' ? 'Local file' : x.hostname; } catch { return ''; }
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ---------- Hooks used by content.js and the side panel ---------- */

window.__lumenReaderPage = async () => {
  if (!doc) return { url: location.href, title: document.title, text: '', kind: 'pdf' };
  if (!textCache) {
    const parts = [];
    for (let i = 1; i <= Math.min(doc.numPages, 300); i++) {
      const page = pages[i - 1]?.page || await doc.getPage(i);
      parts.push(`\n\n## Page ${i}\n\n` + textContentToString(await page.getTextContent()));
    }
    textCache = parts.join('').trim();
  }
  return { url: location.href, title: document.title, text: textCache, kind: 'pdf', pages: doc.numPages,
    scanned: textCache.replace(/## Page \d+/g, '').trim().length < 40 * Math.min(doc.numPages, 300) };
};

/** Compose a screenshot of the visible viewport from the rendered page canvases. */
window.__lumenReaderCapture = async () => {
  const dpr = window.devicePixelRatio || 1;
  const c = document.createElement('canvas');
  c.width = Math.round(window.innerWidth * dpr);
  c.height = Math.round(window.innerHeight * dpr);
  const ctx = c.getContext('2d');
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, c.width, c.height);
  for (const p of pages) {
    const cv = p.el.querySelector('canvas');
    if (!cv) continue;
    const b = cv.getBoundingClientRect();
    if (b.bottom < 0 || b.top > window.innerHeight) continue;
    ctx.drawImage(cv, b.left * dpr, b.top * dpr, b.width * dpr, b.height * dpr);
  }
  return c.toDataURL('image/png');
};

main();
