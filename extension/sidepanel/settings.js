// Settings + first-run Setup guide.
import { state, on, emit } from './state.js';
import { connect, show, shortModel, scheduleSync } from './app.js';
import { saveSettings, DEFAULTS } from '../shared/settings.js';
import * as ollama from '../shared/ollama.js';
import * as db from '../shared/db.js';
import * as fb from '../shared/firebase.js';
import { TUTOR_MODES } from '../shared/prompts.js';
import { ICONS, h, $, toast, confirmDialog, download, timeAgo } from '../shared/ui.js';

let sRoot, setupRoot, unsubModels;

export function mount(settingsEl, setupEl) {
  sRoot = settingsEl;
  setupRoot = setupEl;
  on('conn', () => {
    if (sRoot.classList.contains('active')) renderConnStatus();
    if (setupRoot.classList.contains('active')) renderSetup();
  });
  on('synced', () => sRoot.classList.contains('active') && renderSync());
  on('sync-error', (msg) => { if (sRoot.classList.contains('active')) renderSync(msg); });
}

export function onShow(view) {
  if (view === 'setup') renderSetup();
  else renderSettings();
}

/* ================================================================== */
/* Controls                                                            */
/* ================================================================== */

const set = (patch) => saveSettings(patch);

function row(label, hint, control, { stack = false } = {}) {
  return h('div', { class: `set-row ${stack ? 'stack' : ''}` },
    h('div', { class: 'set-label' }, h('div', { text: label }), hint ? h('div', { class: 'set-hint', text: hint }) : null),
    control);
}

function toggle(key, onChange) {
  const input = h('input', { type: 'checkbox' });
  input.checked = !!state.settings[key];
  input.onchange = () => { set({ [key]: input.checked }); onChange?.(input.checked); };
  return h('label', { class: 'switch' }, input, h('span', { class: 'track' }));
}

function seg(key, options) {
  const el = h('div', { class: 'seg' });
  const paint = () => [...el.children].forEach((b) => b.classList.toggle('on', b.dataset.v === String(state.settings[key])));
  for (const [v, label] of options) {
    el.append(h('button', { text: label, dataset: { v: String(v) }, onclick: () => { set({ [key]: typeof DEFAULTS[key] === 'number' ? Number(v) : v }); state.settings[key] = typeof DEFAULTS[key] === 'number' ? Number(v) : v; paint(); } }));
  }
  paint();
  return el;
}

function text(key, placeholder, { multiline = false, rows = 3 } = {}) {
  const el = multiline ? h('textarea', { class: 'input', rows, placeholder }) : h('input', { class: 'input', placeholder });
  el.value = state.settings[key] ?? '';
  el.addEventListener('change', () => set({ [key]: el.value.trim() }));
  return el;
}

function section(title, icon, ...children) {
  return h('section', { class: 'set-section' },
    h('h3', { class: 'set-title' }, h('span', { html: ICONS[icon] || '' }), title),
    h('div', { class: 'set-card' }, ...children));
}

/* ================================================================== */
/* Settings                                                            */
/* ================================================================== */

function renderSettings() {
  const s = state.settings;
  sRoot.innerHTML = '';

  /* --- Model --- */
  const urlIn = h('input', { class: 'input', value: s.ollamaUrl, placeholder: 'http://localhost:11434' });
  urlIn.addEventListener('change', () => set({ ollamaUrl: urlIn.value.trim() || DEFAULTS.ollamaUrl }));
  const modelSel = h('select', { class: 'input' });
  const visionSel = h('select', { class: 'input' });
  const fillModels = () => {
    const names = state.models.map((m) => m.name).filter((n) => !/embed/i.test(n));
    modelSel.innerHTML = '';
    visionSel.innerHTML = '';
    modelSel.append(h('option', { value: '', text: names.length ? `Auto (${shortModel(ollama.pickChatModel(state.models))})` : 'No models found' }));
    visionSel.append(h('option', { value: '', text: ollama.pickVisionModel(state.models) ? `Auto (${shortModel(ollama.pickVisionModel(state.models))})` : 'None installed' }));
    for (const n of names) {
      modelSel.append(h('option', { value: n, text: shortModel(n) }));
      visionSel.append(h('option', { value: n, text: shortModel(n) + (ollama.isLikelyVision(n) ? '  · vision' : '') }));
    }
    modelSel.value = names.includes(s.model) ? s.model : '';
    visionSel.value = names.includes(s.visionModel) ? s.visionModel : '';
  };
  fillModels();
  modelSel.onchange = () => set({ model: modelSel.value });
  visionSel.onchange = () => set({ visionModel: visionSel.value });
  unsubModels?.();
  unsubModels = on('conn', fillModels);

  const temp = h('input', { type: 'range', min: '0', max: '1.2', step: '0.05', value: String(s.temperature), class: 'range' });
  const tempVal = h('span', { class: 'range-val', text: Number(s.temperature).toFixed(2) });
  temp.oninput = () => { tempVal.textContent = Number(temp.value).toFixed(2); };
  temp.onchange = () => set({ temperature: Number(temp.value) });

  sRoot.append(
    h('div', { class: 'view-head' }, h('h2', { text: 'Settings' })),

    section('Model', 'bolt',
      h('div', { class: 'conn-status', id: 'conn-status' }),
      row('Ollama address', 'Where your local Ollama server runs', urlIn, { stack: true }),
      row('Chat model', 'Used for answers, quizzes, flashcards', modelSel, { stack: true }),
      row('Vision model', 'Used when you attach a snap (e.g. qwen2.5vl:3b)', visionSel, { stack: true }),
      row('Context window', 'Bigger reads more of long pages but uses more VRAM', seg('numCtx', [[4096, '4K'], [8192, '8K'], [16384, '16K'], [32768, '32K']]), { stack: true }),
      row('Creativity', 'Lower = focused & factual, higher = varied', h('div', { class: 'range-wrap' }, temp, tempVal), { stack: true }),
      row('Keep model loaded', 'How long the model stays in GPU memory after use', seg('keepAlive', [['5m', '5 min'], ['30m', '30 min'], ['2h', '2 h'], ['-1m', 'Always']]), { stack: true }),
      row('Preload when panel opens', 'Warms up the model so the first answer is instant', toggle('preloadModel')),
      row('Deep think', 'For reasoning models like qwen3.5: thinks before answering. Much slower, better for hard maths & logic', toggle('deepThink'))),

    section('Tutor', 'sparkles',
      row('Default style', null, seg('tutorMode', Object.entries(TUTOR_MODES).map(([k, v]) => [k, v.label])), { stack: true }),
      row('Answer length', null, seg('responseLength', [['brief', 'Brief'], ['balanced', 'Balanced'], ['detailed', 'Detailed']]), { stack: true }),
      row('Reply language', null, text('language', 'English'), { stack: true }),
      row('About you', 'Your level, subjects, goals — Lumen tailors explanations', text('learnerProfile', 'e.g. 1st-year engineering student, weak at calculus, exam in March', { multiline: true }), { stack: true }),
      row('Custom instructions', 'Anything Lumen should always do', text('customInstructions', 'e.g. Always give a real-world example. Use Indian exam style (CBSE/JEE).', { multiline: true }), { stack: true })),

    section('On pages', 'page',
      row('Lumen enabled', 'Master switch for the Ask button & snaps', toggle('enabled')),
      row('Show “Ask” on text selection', null, toggle('showAskButton')),
      row('Show quick actions', 'Explain · ELI5 · Summarize · Quiz · Cards next to Ask', toggle('showQuickActions')),
      row('Ask sends immediately', 'Off = the prompt waits for you to press Enter', toggle('autoSendAsk')),
      row('Quick actions send immediately', null, toggle('autoSendQuickActions')),
      row('Open PDFs in Lumen Reader', 'Enables Ask & Snap inside PDFs', toggle('autoOpenPdfInReader')),
      row('Disabled on sites', 'One domain per line', (() => {
        const ta = h('textarea', { class: 'input', rows: 2, placeholder: 'mail.google.com' });
        ta.value = (s.blockedSites || []).join('\n');
        ta.onchange = () => set({ blockedSites: ta.value.split(/\n+/).map((x) => x.trim()).filter(Boolean) });
        return ta;
      })(), { stack: true })),

    section('Context & memory', 'brain',
      row('Use the current page as context', 'Lumen reads the page you’re on before answering', toggle('includePageContext')),
      row('Recall past study sessions', 'Brings in relevant bits from earlier chats', toggle('crossChatRecall')),
      row('Long-term memory', 'Facts saved with /remember or in Library → Memory', toggle('memoryEnabled'))),

    section('Appearance', 'eye',
      row('Theme', null, seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])),
      row('Text size', null, seg('fontSize', [[13, 'S'], [14, 'M'], [15, 'L'], [17, 'XL']])),
      row('Serif replies', 'Bookish typography for answers', toggle('serifReplies')),
      row('Show speed stats', 'Model name and tokens/sec under replies', toggle('showStats'))),

    syncSection(),
    dataSection(),

    section('Shortcuts', 'key',
      h('div', { class: 'shortcuts' },
        sc('Open Lumen', ['Alt', 'Shift', 'L']),
        sc('Snap a region', ['Alt', 'Shift', 'S']),
        sc('Ask about selection', ['Alt', 'Shift', 'A']),
        sc('Send / new line', ['Enter', '/', 'Shift', 'Enter'])),
      h('button', { class: 'btn sm', onclick: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) }, 'Customize shortcuts')),

    h('div', { class: 'about' },
      h('div', { class: 'about-logo', html: ICONS.logo }),
      h('div', {}, h('b', { text: 'Lumen' }), ` ${chrome.runtime.getManifest().version}`),
      h('div', { class: 'faint small', text: 'Private, local-first study companion. Your chats never leave your computer unless you turn on cloud sync.' }),
      h('button', { class: 'btn sm', text: 'Open setup guide', onclick: () => show('setup') })),
  );
  renderConnStatus();
  renderSync();
}

function sc(label, keys) {
  return h('div', { class: 'sc' }, h('span', { text: label }), h('span', { class: 'sc-keys' }, keys.map((k) => k === '/' ? h('span', { class: 'faint', text: ' or ' }) : h('span', { class: 'kbd', text: k }))));
}

function renderConnStatus() {
  const el = $('#conn-status', sRoot);
  if (!el) return;
  const c = state.conn;
  el.innerHTML = '';
  const map = {
    ok: ['ok', `Connected · Ollama ${c.version || ''} · ${state.models.length} model${state.models.length === 1 ? '' : 's'}`],
    checking: ['warn pulse', 'Checking…'],
    nomodel: ['warn', 'Connected, but no models installed'],
    cors: ['err', 'Ollama blocked the request (origin)'],
    offline: ['err', 'Ollama not reachable'],
  };
  const [cls, label] = map[c.status] || map.offline;
  el.append(h('span', { class: `dot ${cls}` }), h('span', { text: label }),
    h('button', { class: 'btn sm ghost', onclick: () => connect() }, h('span', { html: ICONS.refresh }), 'Test'));
}

/* ---------------- Cloud sync ---------------- */

let syncBox;
function syncSection() {
  syncBox = h('div', { class: 'sync-box' });
  return section('Cloud sync (Firebase)', 'cloud',
    h('p', { class: 'set-hint', text: 'Everything is saved locally first. Optionally back it up to your own free Firebase project to keep chats, snaps and flashcards across devices.' }),
    syncBox);
}

async function renderSync(errorMsg) {
  if (!syncBox) return;
  const cfg = state.settings.firebase || {};
  const user = await fb.currentUser();
  syncBox.innerHTML = '';
  const enabled = h('input', { type: 'checkbox' });
  enabled.checked = !!cfg.enabled;
  enabled.onchange = async () => { await set({ firebase: { enabled: enabled.checked } }); renderSync(); };
  syncBox.append(row('Enable cloud sync', null, h('label', { class: 'switch' }, enabled, h('span', { class: 'track' }))));
  if (!cfg.enabled) return;

  const apiKey = h('input', { class: 'input', placeholder: 'Web API key (AIza…)', value: cfg.apiKey || '' });
  const projectId = h('input', { class: 'input', placeholder: 'Project ID (e.g. lumen-study-1234)', value: cfg.projectId || '' });
  apiKey.onchange = () => set({ firebase: { apiKey: apiKey.value.trim() } });
  projectId.onchange = () => set({ firebase: { projectId: projectId.value.trim() } });
  syncBox.append(
    h('details', { class: 'guide' }, h('summary', { text: 'How to set up Firebase (free, 3 minutes)' }),
      h('ol', {},
        h('li', {}, 'Go to ', h('a', { href: 'https://console.firebase.google.com', target: '_blank', text: 'console.firebase.google.com' }), ' → Add project (free Spark plan).'),
        h('li', {}, 'Build → Authentication → Get started → enable ', h('b', { text: 'Email/Password' }), '.'),
        h('li', {}, 'Build → Firestore Database → Create database (production mode).'),
        h('li', {}, 'Firestore → Rules → paste the rules below → Publish.'),
        h('li', {}, 'Project settings (gear) → General → copy the ', h('b', { text: 'Web API Key' }), ' and ', h('b', { text: 'Project ID' }), ' here.')),
      h('div', { class: 'rules' }, h('pre', { text: fb.RULES }),
        h('button', { class: 'btn sm', onclick: async () => { await navigator.clipboard.writeText(fb.RULES); toast('Rules copied', { type: 'ok' }); } }, h('span', { html: ICONS.copy }), 'Copy rules'))),
    h('div', { class: 'stack' }, apiKey, projectId));

  if (user) {
    const last = await fb.lastSync();
    syncBox.append(h('div', { class: 'sync-status' },
      h('span', { class: `dot ${errorMsg ? 'err' : 'ok'}` }),
      h('div', {},
        h('div', {}, 'Signed in as ', h('b', { text: user.email })),
        h('div', { class: 'set-hint', text: errorMsg ? errorMsg : last ? `Last synced ${timeAgo(last.at)} · ↑${last.pushed} ↓${last.pulled}` : 'Not synced yet' }))),
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn primary sm', onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { const r = await fb.syncNow(state.settings.firebase); toast(`Synced · ↑${r.pushed} ↓${r.pulled}`, { type: 'ok' }); renderSync(); }
          catch (err) { renderSync(err.message); toast(err.message, { type: 'error', timeout: 5000 }); }
        } }, h('span', { html: ICONS.refresh }), 'Sync now'),
        h('button', { class: 'btn sm', onclick: async () => { await db.queueAllForSync(); scheduleSync(0); toast('Re-uploading everything…'); } }, 'Upload all'),
        h('button', { class: 'btn sm ghost', onclick: async () => { await fb.signOut(); renderSync(); } }, 'Sign out')));
  } else {
    const email = h('input', { class: 'input', type: 'email', placeholder: 'Email' });
    const pass = h('input', { class: 'input', type: 'password', placeholder: 'Password (6+ characters)' });
    const go = async (fn) => {
      const c = { ...state.settings.firebase, apiKey: apiKey.value.trim(), projectId: projectId.value.trim() };
      if (!c.apiKey || !c.projectId) { toast('Add your API key and Project ID first', { type: 'error' }); return; }
      await set({ firebase: { apiKey: c.apiKey, projectId: c.projectId } });
      try {
        await fn(c, email.value.trim(), pass.value);
        toast('Signed in — syncing…', { type: 'ok' });
        await db.queueAllForSync();
        scheduleSync(0);
        renderSync();
      } catch (e) {
        toast(e.message, { type: 'error', timeout: 5000 });
      }
    };
    syncBox.append(h('div', { class: 'stack' }, email, pass,
      h('div', { class: 'row gap' },
        h('button', { class: 'btn primary sm', text: 'Sign in', onclick: () => go(fb.signIn) }),
        h('button', { class: 'btn sm', text: 'Create account', onclick: () => go(fb.signUp) })),
      errorMsg ? h('div', { class: 'set-hint err', text: errorMsg }) : null));
  }
}

/* ---------------- Data ---------------- */

function dataSection() {
  const usage = h('span', { class: 'set-hint' });
  navigator.storage?.estimate?.().then((e) => { usage.textContent = `Using ${(e.usage / 1048576).toFixed(1)} MB on this device`; });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'hidden' });
  fileIn.onchange = async () => {
    const f = fileIn.files[0];
    if (!f) return;
    try {
      const n = await db.importAll(JSON.parse(await f.text()));
      toast(`Imported ${n} items`, { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'error' }); }
    fileIn.value = '';
  };
  return section('Your data', 'download',
    usage,
    h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn sm', onclick: async () => download(`lumen-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await db.exportAll())) }, h('span', { html: ICONS.download }), 'Export backup'),
      h('button', { class: 'btn sm', onclick: () => fileIn.click() }, h('span', { html: ICONS.upload }), 'Import backup'),
      fileIn,
      h('button', { class: 'btn sm danger', onclick: async () => {
        if (await confirmDialog('Erase all local data?', 'Chats, snaps, flashcards and memories on this device will be permanently deleted. Cloud copies (if any) are not touched.', { danger: true, okLabel: 'Erase everything' })) {
          await db.wipeAll();
          toast('All local data erased');
        }
      } }, h('span', { html: ICONS.trash }), 'Erase all')));
}

/* ================================================================== */
/* Setup guide                                                         */
/* ================================================================== */

function renderSetup() {
  const c = state.conn;
  const installed = c.status === 'ok' || c.status === 'nomodel' || c.status === 'cors';
  const hasModel = c.status === 'ok';
  const visionModel = state.models.find((m) => m.name === state.model && ollama.isLikelyVision(m.name))?.name || ollama.pickVisionModel(state.models);
  setupRoot.innerHTML = '';

  // Finished steps collapse to one quiet line; only what's left shows instructions.
  const step = (n, done, title, state_, ...content) => h('div', { class: `step ${done ? 'done' : ''}` },
    h('div', { class: 'step-num', html: done ? ICONS.check : String(n) }),
    h('div', { class: 'step-body' },
      h('div', { class: 'step-title' }, h('span', { text: title }), state_ ? h('span', { class: 'step-state', text: state_ }) : null),
      ...(done ? [] : content)));
  const cmd = (t) => h('div', { class: 'cmd' }, h('code', { text: t }),
    h('button', { class: 'icon-btn sm', title: 'Copy', html: ICONS.copy, onclick: async () => { await navigator.clipboard.writeText(t); toast('Copied'); } }));

  setupRoot.append(
    h('div', { class: 'setup-hero' },
      h('div', { class: 'setup-logo', html: ICONS.logo }),
      h('h2', { text: hasModel ? 'Lumen is ready' : 'Set up Lumen' }),
      h('p', { text: 'Lumen runs a language model on your own GPU through Ollama. No API keys, no subscription, and nothing leaves your computer.' })),

    h('div', { class: 'steps' },
      step(1, installed, 'Install Ollama', installed ? `Running${c.version ? ` · ${c.version}` : ''}` : '',
        h('p', { text: 'Run the Windows installer from ollama.com, or paste this into PowerShell:' }),
        cmd('winget install Ollama.Ollama'),
        h('a', { class: 'btn sm', href: 'https://ollama.com/download', target: '_blank' }, 'ollama.com/download')),

      step(2, hasModel, 'Download a model', hasModel ? shortModel(state.model) : '',
        h('p', { text: 'Recommended for an 8 GB GPU such as the RTX 4060:' }),
        cmd('ollama pull qwen3.5:4b'),
        h('p', { text: 'Text-only alternative:' }),
        cmd('ollama pull qwen2.5:7b')),

      step(3, !!visionModel, 'Image understanding', visionModel ? `${shortModel(visionModel)} can read snaps` : 'Optional',
        h('p', { text: 'Lets Lumen read diagrams, equations and screenshots you snap. Not needed if your model already supports images.' }),
        cmd('ollama pull qwen2.5vl:3b')),

      step(4, hasModel, 'Connect', hasModel ? 'Connected' : '',
        h('div', { class: 'conn-line' },
          h('span', { class: `dot ${c.status === 'checking' ? 'warn pulse' : 'err'}` }),
          h('span', { text: c.status === 'nomodel' ? 'Ollama is running. Download a model (step 2).' : c.status === 'cors' ? 'Ollama is blocking the extension.' : c.status === 'checking' ? 'Checking…' : 'Waiting for Ollama.' })),
        c.status === 'cors' ? h('p', { text: 'Run this in PowerShell, then quit Ollama from the tray and start it again:' }) : null,
        c.status === 'cors' ? cmd('setx OLLAMA_ORIGINS "chrome-extension://*"') : null,
        h('button', { class: 'btn sm', onclick: () => connect() }, 'Test connection')),

      step(5, false, 'Try it', '',
        h('ul', { class: 'tryit' },
          h('li', {}, 'Open an article, highlight a sentence, then click ', h('b', { text: 'Ask' }), '.'),
          h('li', {}, 'Press ', h('span', { class: 'kbd', text: 'Alt' }), ' ', h('span', { class: 'kbd', text: 'Shift' }), ' ', h('span', { class: 'kbd', text: 'S' }), ' to freeze the screen and snap a region.'),
          h('li', {}, 'Use the Lumen icon in the toolbar to turn it on or off.')),
        h('div', { class: 'row gap wrap' },
          h('button', { class: 'btn sm', onclick: () => chrome.tabs.create({ url: 'https://en.wikipedia.org/wiki/Photosynthesis' }) }, 'Open a sample article'),
          hasModel ? h('button', { class: 'btn sm primary', text: 'Start chatting', onclick: () => show('chat') }) : null))),
  );
}
