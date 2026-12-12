import { getSettings, saveSettings, applyTheme } from '../shared/settings.js';
import * as ollama from '../shared/ollama.js';
import { ICONS } from '../shared/ui.js';
import { dueCards } from '../shared/db.js';

const $ = (id) => document.getElementById(id);

async function main() {
  const s = await getSettings();
  applyTheme(s);
  $('logo').innerHTML = ICONS.logo;
  $('ico-open').innerHTML = ICONS.spark;
  $('ico-snap').innerHTML = ICONS.snap;

  const enabled = $('enabled');
  const paint = (on) => {
    enabled.checked = on;
    $('power').classList.toggle('on', on);
    $('power-state').textContent = on ? 'On' : 'Off';
    $('power-sub').textContent = on ? 'Ask and Snap are available on pages' : 'Paused. Pages are left untouched';
    $('snap').disabled = !on;
  };
  paint(s.enabled !== false);
  enabled.onchange = async () => { paint(enabled.checked); await saveSettings({ enabled: enabled.checked }); };

  const win = await chrome.windows.getCurrent();
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Pages that block overlays (Chrome PDF viewer, browser pages) crop inside the side panel instead.
  const needsPanel = (u = '') => !u.startsWith(chrome.runtime.getURL('')) && (!/^(https?|file):/i.test(u) || /\.pdf($|[?#])/i.test(u));
  $('open').onclick = () => { chrome.sidePanel.open({ windowId: win.id }); window.close(); };
  $('snap').onclick = () => {
    if (needsPanel(activeTab?.url)) chrome.sidePanel.open({ windowId: win.id }); // synchronous: keeps the click gesture
    chrome.runtime.sendMessage({ type: 'lumen:snap-start', tabId: activeTab?.id });
    setTimeout(() => window.close(), 50);
  };
  const openPanelView = (view) => chrome.tabs.create({ url: chrome.runtime.getURL(`sidepanel/sidepanel.html?view=${view}&full=1`) });
  $('settings').onclick = () => openPanelView('settings');
  $('setup').onclick = () => openPanelView('setup');
  $('status').onclick = () => openPanelView('setup');

  // Connection status
  const p = await ollama.ping(s.ollamaUrl);
  const dot = $('dot'), txt = $('status-text');
  dot.className = 'dot';
  if (!p.ok) {
    dot.classList.add('err');
    txt.textContent = p.kind === 'cors' ? 'Ollama is blocking the extension — fix in setup' : 'Ollama not running — click for setup';
  } else {
    try {
      const models = await ollama.listModels(s.ollamaUrl);
      const m = s.model || ollama.pickChatModel(models);
      if (m) { dot.classList.add('ok'); txt.textContent = `Ready · ${m.replace(/:latest$/, '')}`; }
      else { dot.classList.add('warn'); txt.textContent = 'No model installed — click for setup'; }
    } catch { dot.classList.add('warn'); txt.textContent = 'Connected'; }
  }

  // Due flashcards
  try {
    const due = (await dueCards()).length;
    if (due) {
      const b = $('due');
      b.classList.remove('hidden');
      b.innerHTML = `${ICONS.cards}<span><b>${due}</b> flashcard${due > 1 ? 's' : ''} due for review</span>`;
      b.onclick = () => { chrome.sidePanel.open({ windowId: win.id }); window.close(); };
    }
  } catch {}
}

main();
