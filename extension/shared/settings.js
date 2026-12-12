// Central settings store (chrome.storage.local). Works in SW, panel, popup, reader.
export const DEFAULTS = {
  enabled: true,

  // Model / Ollama
  ollamaUrl: 'http://localhost:11434',
  model: '',            // '' = auto-pick best installed
  visionModel: '',      // '' = auto-pick an installed vision model (for snapshots)
  temperature: 0.6,
  numCtx: 8192,
  keepAlive: '30m',
  preloadModel: true,
  deepThink: false,     // reasoning models (qwen3.5 etc.): slower but better at hard maths/logic

  // Tutor
  tutorMode: 'explain',      // explain | socratic | eli5 | exam | concise
  responseLength: 'balanced', // brief | balanced | detailed
  language: 'English',
  customInstructions: '',
  learnerProfile: '',

  // Context & memory
  includePageContext: true,
  crossChatRecall: true,
  memoryEnabled: true,

  // On-page behaviour
  showAskButton: true,
  showQuickActions: true,
  autoSendQuickActions: true,
  autoSendAsk: false,
  autoOpenPdfInReader: false,
  blockedSites: [],

  // Appearance
  theme: 'auto',     // auto | light | dark
  fontSize: 15,
  serifReplies: true,
  showStats: true,

  // Cloud sync (Firebase)
  firebase: { enabled: false, apiKey: '', projectId: '' },
};

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return deepMerge(structuredClone(DEFAULTS), settings || {});
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = deepMerge(current, patch);
  await chrome.storage.local.set({ settings: next });
  return next;
}

export function onSettingsChanged(cb) {
  const listener = (changes, area) => {
    if (area === 'local' && changes.settings) {
      cb(deepMerge(structuredClone(DEFAULTS), changes.settings.newValue || {}));
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

function deepMerge(target, src) {
  for (const [k, v] of Object.entries(src || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
      target[k] = deepMerge({ ...target[k] }, v);
    } else {
      target[k] = v;
    }
  }
  return target;
}

export function applyTheme(settings, root = document.documentElement) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const resolve = () => {
    const dark = settings.theme === 'dark' || (settings.theme === 'auto' && mq.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
  };
  resolve();
  mq.onchange = resolve;
  root.style.setProperty('--fs', `${settings.fontSize || 15}px`);
  root.dataset.serif = settings.serifReplies ? '1' : '0';
}
