// Tracks the tab the learner is looking at and reads its content in the background,
// so Lumen already "knows" the page before the first question is asked.
import { emit } from './state.js';
import { extractPdf } from '../shared/pdftext.js';
import { estTokens } from '../shared/context.js';

const OWN = chrome.runtime.getURL('');
let windowId = null;
let current = null;          // { tabId, url, title, favIconUrl }
let status = { state: 'idle' };
const cache = new Map();     // key -> Promise<page>

const keyOf = (t) => `${t.tabId}|${(t.url || '').split('#')[0]}`;
export const isPdfUrl = (url = '') => /^(https?|file):/i.test(url) && /\.pdf($|[?#])/i.test(url);
export const isReader = (url = '') => url.startsWith(OWN + 'reader/');
const readerSrc = (url) => { try { return new URL(url).searchParams.get('file') || ''; } catch { return ''; } };

export function currentTab() { return current; }
export function pageStatus() { return status; }

function setStatus(s) {
  status = s;
  emit('page-status', s);
}

export async function initPageTracking() {
  const w = await chrome.windows.getCurrent();
  windowId = w.id;
  await refreshActive();
  chrome.tabs.onActivated.addListener((info) => { if (info.windowId === windowId) refreshActive(); });
  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (tab.windowId !== windowId || !tab.active) return;
    if (change.url || change.status === 'complete' || change.title) {
      if (change.url || change.status === 'complete') for (const k of cache.keys()) if (k.startsWith(tabId + '|')) cache.delete(k);
      refreshActive();
    }
  });
  chrome.windows.onFocusChanged.addListener(() => {});
}

let prefetchTimer = null;
async function refreshActive() {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab) return;
  const next = { tabId: tab.id, url: tab.url || '', title: tab.title || '', favIconUrl: tab.favIconUrl || '' };
  const changed = !current || current.tabId !== next.tabId || current.url !== next.url;
  current = next;
  emit('tab', current);
  if (changed) {
    setStatus({ state: 'idle' });
    clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(() => getPage().catch(() => {}), 350);
  } else if (status.state === 'ready' && status.title !== next.title) {
    emit('tab', current);
  }
}

export function readable(url = '') {
  if (isReader(url)) return true;
  return /^(https?|file):/i.test(url) && !/^https:\/\/chrome(web)?\.google\.com\/webstore/i.test(url);
}

/** Returns { url, title, text, kind, ... } for the active tab, or null if unreadable. */
export function getPage(force = false) {
  const t = current;
  if (!t) return Promise.resolve(null);
  if (!readable(t.url)) {
    setStatus({ state: 'unavailable', reason: 'Browser pages can’t be read.' });
    return Promise.resolve(null);
  }
  const k = keyOf(t);
  if (!force && cache.has(k)) return cache.get(k);
  setStatus({ state: 'reading' });
  const p = readTab(t).then((page) => {
    if (current && keyOf(current) === k) {
      if (page?.text) {
        const words = page.text.split(/\s+/).length;
        setStatus({ state: 'ready', words, tokens: estTokens(page.text), kind: page.kind, title: page.title, scanned: page.scanned });
      } else {
        setStatus({ state: 'empty', reason: page?.scanned ? 'This PDF looks scanned — use Snap for images.' : 'No readable text on this page.' });
      }
    }
    return page;
  }).catch((e) => {
    cache.delete(k);
    if (current && keyOf(current) === k) setStatus({ state: 'error', reason: friendly(e) });
    return null;
  });
  cache.set(k, p);
  return p;
}

function friendly(e) {
  const m = String(e?.message || e);
  if (/file:/.test(m) || /Failed to fetch/.test(m)) return 'Can’t read this file. For local files, enable “Allow access to file URLs” for Lumen in chrome://extensions.';
  if (/Cannot access|cannot be scripted|Receiving end/i.test(m)) return 'This page can’t be read (refresh it and try again).';
  return m.slice(0, 160);
}

async function readTab(t) {
  if (isReader(t.url)) {
    const page = await chrome.runtime.sendMessage({ type: 'lumen:get-page', __targetTab: t.tabId });
    if (page?.text) return page;
    return extractPdf(readerSrc(t.url));
  }
  if (isPdfUrl(t.url)) {
    const p = await extractPdf(t.url, { onProgress: (i, n) => setStatus({ state: 'reading', progress: `page ${i}/${n}` }) });
    return { ...p, url: t.url };
  }
  try {
    const page = await chrome.tabs.sendMessage(t.tabId, { type: 'lumen:get-page' }, { frameId: 0 });
    if (page && !page.error) return page;
  } catch {}
  await chrome.scripting.executeScript({ target: { tabId: t.tabId }, files: ['content/content.js'] });
  const page = await chrome.tabs.sendMessage(t.tabId, { type: 'lumen:get-page' }, { frameId: 0 });
  if (!page || page.error) throw new Error(page?.error || 'No response from page.');
  return page;
}
