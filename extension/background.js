// Lumen service worker: wiring between pages, the side panel, and Ollama networking.
import { getSettings, DEFAULTS } from './shared/settings.js';
import { base } from './shared/ollama.js';

const READER_PATH = 'reader/reader.html';
const OWN_ORIGIN = chrome.runtime.getURL('');

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) await chrome.storage.local.set({ settings: structuredClone(DEFAULTS) });
  await boot();
  buildMenus();
  injectIntoOpenTabs();
  if (reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/sidepanel.html?view=setup&full=1') });
  }
});

chrome.runtime.onStartup.addListener(boot);
boot();

async function boot() {
  const s = await getSettings();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  await syncOllamaOriginRule(s.ollamaUrl);
  updateIcon(s.enabled);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const n = changes.settings.newValue || {}, o = changes.settings.oldValue || {};
  if (n.enabled !== o.enabled) updateIcon(n.enabled !== false);
  if (n.ollamaUrl !== o.ollamaUrl) syncOllamaOriginRule(n.ollamaUrl);
});

/**
 * Ollama rejects unknown browser origins with 403. Rewrite the Origin header of
 * requests made by Lumen's own pages (tabId = -1: side panel / popup) so they look
 * like they come from Ollama's own origin. Web pages are unaffected.
 */
async function syncOllamaOriginRule(url) {
  try {
    const origin = new URL(base(url || DEFAULTS.ollamaUrl)).origin;
    const action = { type: 'modifyHeaders', requestHeaders: [{ header: 'Origin', operation: 'set', value: origin }] };
    const resourceTypes = ['xmlhttprequest', 'other'];
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [1, 2],
      addRules: [
        // Side panel & popup (not tabs).
        { id: 1, priority: 1, action, condition: { urlFilter: `|${origin}/`, tabIds: [chrome.tabs.TAB_ID_NONE], resourceTypes } },
        // Lumen pages opened in tabs (setup / settings). Web pages are never matched.
        { id: 2, priority: 1, action, condition: { urlFilter: `|${origin}/`, initiatorDomains: [chrome.runtime.id], resourceTypes } },
      ],
    });
  } catch (e) {
    console.warn('[Lumen] DNR rule failed', e);
  }
}

function updateIcon(enabled) {
  const suffix = enabled ? '' : '-off';
  chrome.action.setIcon({
    path: { 16: `icons/icon16${suffix}.png`, 32: `icons/icon32${suffix}.png`, 48: `icons/icon48${suffix}.png` },
  }).catch(() => {});
  chrome.action.setTitle({ title: enabled ? 'Lumen — on' : 'Lumen — paused' });
}

function buildMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'lumen', title: 'Lumen', contexts: ['selection'] });
    const sub = [
      ['ask', 'Ask about “%s”'],
      ['explain', 'Explain'],
      ['simplify', 'Explain like I’m 5'],
      ['summarize', 'Summarize'],
      ['quiz', 'Quiz me on this'],
      ['flashcards', 'Make flashcards'],
    ];
    for (const [id, title] of sub) {
      chrome.contextMenus.create({ id: `lumen-${id}`, parentId: 'lumen', title, contexts: ['selection'] });
    }
    chrome.contextMenus.create({ id: 'lumen-snap', title: 'Snap a region with Lumen', contexts: ['page', 'image'] });
    const pdfPatterns = ['*://*/*.pdf', '*://*/*.pdf?*', '*://*/*.pdf#*', '*://*/*.PDF', 'file:///*.pdf', 'file:///*.PDF'];
    chrome.contextMenus.create({ id: 'lumen-reader-link', title: 'Open PDF in Lumen Reader', contexts: ['link'], targetUrlPatterns: pdfPatterns });
    chrome.contextMenus.create({ id: 'lumen-reader', title: 'Open this PDF in Lumen Reader', contexts: ['page'], documentUrlPatterns: pdfPatterns });
  });
}

async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file:///*'] });
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['content/content.js'] }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const isOwnPage = (url = '') => url.startsWith(OWN_ORIGIN);
const isPdfUrl = (url = '') => /^(https?|file):/i.test(url) && /\.pdf($|[?#])/i.test(url);
const readerUrl = (src) => chrome.runtime.getURL(`${READER_PATH}?file=${encodeURIComponent(src)}`);

function isRestricted(url = '') {
  if (isOwnPage(url)) return false;
  if (isPdfUrl(url)) return true; // Chrome's built-in PDF viewer blocks scripts
  return !/^(https?|file):/i.test(url) || /^https:\/\/chrome(web)?\.google\.com\/webstore/i.test(url);
}

/** Must be called synchronously inside a user-gesture handler. If Chrome refuses
 *  (gesture lost), the page shows a hint; the queued prompt waits for the panel. */
function openPanel(windowId, tab) {
  if (windowId == null) return;
  chrome.sidePanel.open({ windowId }).catch(() => {
    if (tab?.id != null) {
      sendToTab(tab, { type: "lumen:toast", text: "Press Alt+Shift+L (or click the Lumen icon) — your question is ready." }).catch(() => {});
    }
  });
}

async function setPending(payload) {
  await chrome.storage.session.set({ pending: { id: crypto.randomUUID(), ts: Date.now(), ...payload } });
}

/** Message a tab's top frame — works for normal pages and for Lumen's own reader page. */
async function sendToTab(tab, msg) {
  if (isOwnPage(tab.url)) {
    return chrome.runtime.sendMessage({ ...msg, __targetTab: tab.id });
  }
  return chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 });
}

async function ensureContentScript(tab) {
  if (isOwnPage(tab.url)) return true;
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'lumen:ping' }, { frameId: 0 });
    if (r?.ok) return true;
  } catch {}
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/content.js'] });
    return true;
  } catch {
    return false;
  }
}

function pageOf(tab) {
  return { url: tab?.url || '', title: tab?.title || '', favIconUrl: tab?.favIconUrl || '' };
}

/* ------------------------------------------------------------------ */
/* Snapshot                                                            */
/* ------------------------------------------------------------------ */

async function startSnap(tab) {
  const s = await getSettings();
  if (!s.enabled || !tab) return { ok: false, error: 'Lumen is paused.' };

  let screenshot = null;
  try {
    screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } catch (e) {
    if (!isOwnPage(tab.url)) return { ok: false, error: 'This page can’t be captured (browser-protected page).' };
  }

  if (isRestricted(tab.url)) {
    // Can't draw an overlay here (e.g. Chrome's PDF viewer) — crop inside the side panel instead.
    await setPending({ kind: 'crop', screenshot, page: pageOf(tab) });
    return { ok: true, mode: 'panel-crop' };
  }

  const ready = await ensureContentScript(tab);
  if (!ready) {
    await setPending({ kind: 'crop', screenshot, page: pageOf(tab) });
    return { ok: true, mode: 'panel-crop' };
  }
  try {
    await sendToTab(tab, { type: 'lumen:snap-begin', screenshot });
    return { ok: true, mode: 'overlay' };
  } catch (e) {
    await setPending({ kind: 'crop', screenshot, page: pageOf(tab) });
    return { ok: true, mode: 'panel-crop' };
  }
}

async function activeTab(windowId) {
  const q = windowId != null ? { active: true, windowId } : { active: true, lastFocusedWindow: true };
  const [tab] = await chrome.tabs.query(q);
  return tab;
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('lumen:')) return;
  const tab = sender.tab;

  switch (msg.type) {
    case 'lumen:ask': {
      // Open synchronously to keep the user gesture alive.
      openPanel(tab?.windowId, tab);
      setPending({
        kind: 'ask',
        mode: msg.mode || 'ask',
        text: msg.text || '',
        surrounding: msg.surrounding || '',
        page: { ...pageOf(tab), ...(msg.page || {}) },
      }).then(() => sendResponse({ ok: true }));
      return true;
    }
    case 'lumen:snap-done': {
      openPanel(tab?.windowId, tab);
      setPending({
        kind: 'snap',
        image: msg.image,
        text: msg.text || '',
        page: { ...pageOf(tab), ...(msg.page || {}) },
      }).then(() => sendResponse({ ok: true }));
      return true;
    }
    case 'lumen:snap-start': {
      (async () => {
        const t = msg.tabId ? await chrome.tabs.get(msg.tabId) : await activeTab(msg.windowId);
        sendResponse(await startSnap(t));
      })();
      return true;
    }
    case 'lumen:open-reader': {
      const url = readerUrl(msg.url);
      if (msg.tabId) chrome.tabs.update(msg.tabId, { url });
      else chrome.tabs.create({ url });
      sendResponse({ ok: true });
      return;
    }
    case 'lumen:capture': {
      // Used by the reader page to screenshot itself.
      chrome.tabs.captureVisibleTab(tab?.windowId, { format: 'png' })
        .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
        .catch((e) => sendResponse({ ok: false, error: String(e) }));
      return true;
    }
    default:
      return;
  }
});

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                  */
/* ------------------------------------------------------------------ */

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-panel') {
    openPanel(tab?.windowId);
    return;
  }
  if (command === 'snap') {
    if (tab && isRestricted(tab.url)) openPanel(tab.windowId);
    startSnap(tab);
    return;
  }
  if (command === 'ask-selection') {
    openPanel(tab?.windowId);
    (async () => {
      let text = '';
      try {
        if (isOwnPage(tab.url)) {
          const r = await sendToTab(tab, { type: 'lumen:get-selection' });
          text = r?.text || '';
        } else if (!isRestricted(tab.url)) {
          // Check every frame, so selections inside iframes work too.
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id, allFrames: true },
            func: () => window.getSelection()?.toString().trim() || '',
          });
          text = results.map((x) => x.result).find(Boolean) || '';
        }
      } catch {}
      if (text) await setPending({ kind: 'ask', mode: 'ask', text, page: pageOf(tab) });
    })();
  }
});

/* ------------------------------------------------------------------ */
/* Context menu                                                        */
/* ------------------------------------------------------------------ */

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if (id === 'lumen-snap') {
    if (tab && isRestricted(tab.url)) openPanel(tab.windowId);
    startSnap(tab);
    return;
  }
  if (id === 'lumen-reader-link') {
    chrome.tabs.create({ url: readerUrl(info.linkUrl) });
    return;
  }
  if (id === 'lumen-reader') {
    chrome.tabs.update(tab.id, { url: readerUrl(info.pageUrl) });
    return;
  }
  if (id.startsWith('lumen-') && info.selectionText) {
    openPanel(tab?.windowId);
    setPending({ kind: 'ask', mode: id.slice(6), text: info.selectionText, page: pageOf(tab) });
  }
});

/* ------------------------------------------------------------------ */
/* PDF → Lumen Reader                                                  */
/* ------------------------------------------------------------------ */

// Remembers which PDF each tab last showed in the reader, so pressing Back from the
// reader lands on the original PDF instead of bouncing straight back into the reader.
const readerSrcOf = (url = '') => { try { return new URL(url).searchParams.get('file') || ''; } catch { return ''; } };

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  const url = change.url;
  if (!url) return;
  const key = `readerSrc:${tabId}`;
  if (url.startsWith(chrome.runtime.getURL(READER_PATH))) {
    await chrome.storage.session.set({ [key]: readerSrcOf(url) });
    return;
  }
  if (!isPdfUrl(url) || /nolumen/.test(url)) return;
  const { [key]: lastSrc } = await chrome.storage.session.get(key);
  if (lastSrc && lastSrc.split('#')[0] === url.split('#')[0]) {
    await chrome.storage.session.remove(key); // user navigated back — let them see the original
    return;
  }
  const s = await getSettings();
  if (s.enabled && s.autoOpenPdfInReader) chrome.tabs.update(tabId, { url: readerUrl(url) });
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(`readerSrc:${tabId}`));
