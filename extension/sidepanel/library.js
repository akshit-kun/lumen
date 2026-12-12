// Library: flashcard decks + spaced-repetition review, snaps gallery, saved answers, memory.
import { emit, on } from './state.js';
import { scheduleSync } from './app.js';
import * as db from '../shared/db.js';
import { schedule, previewLabels, newCard, humanize } from '../shared/srs.js';
import { renderMarkdown, enhance, splitThinking } from '../shared/markdown.js';
import { ICONS, h, $, iconBtn, timeAgo, hostOf, confirmDialog, promptDialog, toast, modal } from '../shared/ui.js';

let root, body, tabsEl;
let tab = 'cards';

export function mount(el) {
  root = el;
  tabsEl = h('div', { class: 'seg lib-tabs' });
  body = h('div', { class: 'lib-body' });
  root.append(h('div', { class: 'view-head' }, h('h2', { text: 'Library' })), tabsEl, body);
  on('review-due', () => { tab = 'cards'; renderTabs(); startReview(null); });
  db.onDbChange((e) => {
    if (!root.classList.contains('active') || reviewing) return;
    if (e.op === 'wipe' || (tab === 'cards' && (e.store === 'cards' || e.store === 'decks')) || (tab === 'snaps' && e.store === 'snapshots') || (tab === 'memory' && e.store === 'memories')) renderBody();
  });
}

export function onShow() { if (!reviewing) { renderTabs(); renderBody(); } }

function renderTabs() {
  tabsEl.innerHTML = '';
  for (const [id, label] of [['cards', 'Flashcards'], ['snaps', 'Snaps'], ['saved', 'Saved'], ['memory', 'Memory']]) {
    tabsEl.append(h('button', { class: tab === id ? 'on' : '', text: label, onclick: () => { tab = id; reviewing = false; renderTabs(); renderBody(); } }));
  }
}

function renderBody() {
  body.innerHTML = '';
  ({ cards: renderDecks, snaps: renderSnaps, saved: renderSaved, memory: renderMemory })[tab]();
}

function empty(icon, text, extra) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-ico', html: ICONS[icon] }), h('div', { text }), extra || null);
}

/* ================================================================== */
/* Decks                                                               */
/* ================================================================== */

async function renderDecks() {
  const [decks, cards] = await Promise.all([db.all('decks'), db.all('cards')]);
  const now = Date.now();
  const due = cards.filter((c) => c.due <= now);

  body.append(h('div', { class: 'review-hero' },
    h('div', {},
      h('div', { class: 'review-hero-num', text: String(due.length) }),
      h('div', { class: 'muted', text: due.length === 1 ? 'card due today' : 'cards due today' })),
    h('div', { class: 'col gap-s' },
      h('button', { class: 'btn primary', disabled: !due.length ? true : null, onclick: () => startReview(null) }, h('span', { html: ICONS.bolt }), 'Review now'),
      h('span', { class: 'faint small', text: `${cards.length} cards · ${decks.length} decks` }))));

  const head = h('div', { class: 'section-row' }, h('div', { class: 'section-label', text: 'Decks' }),
    h('button', { class: 'btn sm ghost', onclick: async () => {
      const name = await promptDialog('New deck', '', { placeholder: 'e.g. Organic Chemistry' });
      if (name) await db.put('decks', { id: db.uid(), name });
    } }, h('span', { html: ICONS.plus }), 'New deck'));
  body.append(head);

  if (!decks.length) {
    body.append(empty('cards', 'No decks yet. Ask Lumen to “Make flashcards” on any page, or select text and hit the cards button.'));
    return;
  }
  for (const d of decks.sort((a, b) => b.updatedAt - a.updatedAt)) {
    const dc = cards.filter((c) => c.deckId === d.id);
    const dd = dc.filter((c) => c.due <= now).length;
    const mastered = dc.filter((c) => (c.interval || 0) >= 21).length;
    body.append(h('div', { class: 'deck' },
      h('div', { class: 'deck-main', onclick: () => browseDeck(d) },
        h('div', { class: 'deck-name', text: d.name }),
        h('div', { class: 'deck-sub' },
          `${dc.length} cards`,
          dd ? h('span', { class: 'pill-due', text: `${dd} due` }) : h('span', { class: 'faint', text: ' · all caught up' })),
        h('div', { class: 'progress' }, h('div', { class: 'progress-fill', style: { width: `${dc.length ? (mastered / dc.length) * 100 : 0}%` } }))),
      h('div', { class: 'deck-actions' },
        h('button', { class: 'btn sm', disabled: dd ? null : true, text: 'Review', onclick: () => startReview(d.id) }),
        iconBtn('more', 'More', (e) => deckMenu(e.currentTarget, d, dc), 'sm'))));
  }
}

function deckMenu(anchor, d, dc) {
  modal({
    title: d.name,
    body: h('div', { class: 'stack' },
      h('button', { class: 'btn block', text: 'Browse & edit cards', onclick: () => { document.querySelector('.modal-wrap')?.remove(); browseDeck(d); } }),
      h('button', { class: 'btn block', text: 'Review all cards (cram)', onclick: () => { document.querySelector('.modal-wrap')?.remove(); startReview(d.id, true); } }),
      h('button', { class: 'btn block', text: 'Rename deck', onclick: async () => {
        document.querySelector('.modal-wrap')?.remove();
        const n = await promptDialog('Rename deck', d.name);
        if (n) await db.put('decks', { ...d, name: n });
      } }),
      h('button', { class: 'btn block danger', text: 'Delete deck', onclick: async () => {
        document.querySelector('.modal-wrap')?.remove();
        if (await confirmDialog('Delete deck?', `“${d.name}” and its ${dc.length} cards will be deleted.`, { danger: true, okLabel: 'Delete' })) {
          for (const c of dc) await db.del('cards', c.id);
          await db.del('decks', d.id);
          toast('Deck deleted');
        }
      } })),
  });
}

async function browseDeck(d) {
  reviewing = true;
  const cards = (await db.byIndex('cards', 'deckId', d.id)).sort((a, b) => a.createdAt - b.createdAt);
  body.innerHTML = '';
  const front = h('textarea', { class: 'input', rows: 2, placeholder: 'Front — question or cue' });
  const back = h('textarea', { class: 'input', rows: 2, placeholder: 'Back — answer' });
  body.append(
    h('div', { class: 'section-row' },
      h('button', { class: 'btn sm ghost', onclick: () => { reviewing = false; renderBody(); } }, h('span', { html: ICONS.back }), 'Decks'),
      h('div', { class: 'section-label', text: d.name })),
    h('div', { class: 'add-card' }, front, back,
      h('button', { class: 'btn sm primary', onclick: async () => {
        if (!front.value.trim() || !back.value.trim()) return;
        await db.put('cards', { id: db.uid(), ...newCard(d.id, front.value.trim(), back.value.trim()) });
        toast('Card added', { type: 'ok' });
        browseDeck(d);
      } }, h('span', { html: ICONS.plus }), 'Add card')));
  if (!cards.length) body.append(empty('cards', 'This deck is empty.'));
  for (const c of cards) {
    body.append(h('div', { class: 'card-row' },
      h('div', { class: 'card-row-text' },
        h('div', { class: 'md card-row-front', html: renderMarkdown(c.front) }),
        h('div', { class: 'md card-row-back muted', html: renderMarkdown(c.back) }),
        h('div', { class: 'faint small', text: c.reps ? `Next review ${c.due <= Date.now() ? 'now' : 'in ' + humanize(c.due - Date.now())}` : 'New' })),
      h('div', { class: 'col' },
        iconBtn('edit', 'Edit', async () => {
          const f = await promptDialog('Edit front', c.front, { multiline: true });
          if (f == null) return;
          const b = await promptDialog('Edit back', c.back, { multiline: true });
          if (b == null) return;
          await db.put('cards', { ...c, front: f || c.front, back: b || c.back });
          browseDeck(d);
        }, 'sm'),
        iconBtn('trash', 'Delete', async () => { await db.del('cards', c.id); browseDeck(d); }, 'sm'))));
  }
}

/* ---------------- Review session ---------------- */

let reviewing = false;

async function startReview(deckId, cram = false) {
  const now = Date.now();
  let queue = deckId ? await db.byIndex('cards', 'deckId', deckId) : await db.all('cards');
  if (!cram) queue = queue.filter((c) => c.due <= now);
  queue.sort((a, b) => a.due - b.due);
  if (!queue.length) { toast('Nothing due — nice work!', { type: 'ok' }); renderBody(); return; }
  reviewing = true;
  const total = queue.length;
  let done = 0, again = 0;
  const decks = new Map((await db.all('decks')).map((d) => [d.id, d.name]));

  const next = () => {
    body.innerHTML = '';
    if (!queue.length) {
      reviewing = false;
      body.append(h('div', { class: 'review-done' },
        h('div', { class: 'review-done-ico', html: ICONS.sparkles }),
        h('h3', { class: 'serif', text: 'Session complete' }),
        h('p', { class: 'muted', text: `${done} reviews · ${Math.round(((done - again) / Math.max(1, done)) * 100)}% recalled on first try` }),
        h('button', { class: 'btn primary', text: 'Back to library', onclick: () => renderBody() })));
      scheduleSync();
      return;
    }
    const card = queue[0];
    const labels = previewLabels(card);
    const cardEl = h('div', { class: 'review-card' },
      h('div', { class: 'review-deck faint small', text: decks.get(card.deckId) || '' }),
      h('div', { class: 'review-front md serif', html: renderMarkdown(card.front) }),
      h('div', { class: 'review-back md hidden', html: renderMarkdown(card.back) }));
    const grades = h('div', { class: 'grades hidden' },
      ['Again', 'Hard', 'Good', 'Easy'].map((g, i) => h('button', { class: `grade g${i}`, onclick: () => rate(i) },
        h('span', { text: g }), h('span', { class: 'grade-iv', text: labels[i] }))));
    const showBtn = h('button', { class: 'btn primary block', onclick: reveal }, 'Show answer ', h('span', { class: 'kbd', text: 'Space' }));
    body.append(
      h('div', { class: 'section-row' },
        h('button', { class: 'btn sm ghost', onclick: () => { reviewing = false; document.removeEventListener('keydown', keys); renderBody(); } }, h('span', { html: ICONS.close }), 'End'),
        h('span', { class: 'faint small', text: `${done + 1} / ${total + again}` })),
      h('div', { class: 'progress' }, h('div', { class: 'progress-fill', style: { width: `${(done / (total + again)) * 100}%` } })),
      cardEl, showBtn, grades);
    enhance(cardEl);

    function reveal() {
      cardEl.querySelector('.review-back').classList.remove('hidden');
      cardEl.classList.add('revealed');
      showBtn.classList.add('hidden');
      grades.classList.remove('hidden');
    }
    async function rate(g) {
      document.removeEventListener('keydown', keys);
      const updated = schedule(card, g);
      await db.put('cards', updated);
      queue.shift();
      done++;
      if (g === 0) { again++; queue.push(updated); }
      next();
    }
    function keys(e) {
      if (!reviewing) return document.removeEventListener('keydown', keys);
      if (e.target?.closest?.('input, textarea, select')) return;
      if ((e.key === ' ' || e.key === 'Enter') && grades.classList.contains('hidden')) { e.preventDefault(); reveal(); return; }
      if (!grades.classList.contains('hidden') && ['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); rate(+e.key - 1); }
    }
    document.addEventListener('keydown', keys);
  };
  next();
}

/* ================================================================== */
/* Snaps                                                               */
/* ================================================================== */

async function renderSnaps() {
  const snaps = (await db.all('snapshots')).sort((a, b) => b.createdAt - a.createdAt);
  if (!snaps.length) {
    body.append(empty('snap', 'No snaps yet. Press Alt+Shift+S on any page (or the camera button) to capture a region.'));
    return;
  }
  const grid = h('div', { class: 'snap-grid' });
  for (const s of snaps) {
    grid.append(h('button', { class: 'snap-tile', onclick: () => openSnap(s) },
      s.image ? h('img', { src: s.image, alt: '' }) : h('div', { class: 'snap-missing', text: 'image not synced' }),
      h('div', { class: 'snap-tile-meta' }, h('span', { text: s.page?.title || hostOf(s.page?.url) || 'Snap' }), h('span', { class: 'faint', text: timeAgo(s.createdAt) }))));
  }
  body.append(grid);
}

function openSnap(s) {
  const m = modal({
    title: s.page?.title || 'Snap',
    wide: true,
    body: h('div', { class: 'snap-view' },
      s.image ? h('img', { src: s.image }) : null,
      s.text ? h('details', {}, h('summary', { text: 'Text detected in this snap' }), h('pre', { class: 'snap-text', text: s.text })) : null,
      h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn primary', onclick: () => { m.close(); emit('attach-snap', s); } }, h('span', { html: ICONS.spark }), 'Ask about this'),
        s.page?.url ? h('button', { class: 'btn', onclick: () => chrome.tabs.create({ url: s.page.url }) }, h('span', { html: ICONS.external }), 'Open page') : null,
        h('button', { class: 'btn danger', onclick: async () => { await db.del('snapshots', s.id); m.close(); renderBody(); } }, h('span', { html: ICONS.trash }), 'Delete'))),
  });
}

/* ================================================================== */
/* Saved answers                                                       */
/* ================================================================== */

async function renderSaved() {
  const [msgs, convs] = await Promise.all([db.all('messages'), db.all('conversations')]);
  const titles = new Map(convs.map((c) => [c.id, c.title]));
  const saved = msgs.filter((m) => m.saved).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!saved.length) {
    body.append(empty('bookmark', 'Bookmark great answers with the save icon under any reply — they’ll collect here as study notes.'));
    return;
  }
  for (const m of saved) {
    const text = m.kind === 'quiz' ? `**Quiz:** ${m.data?.title || ''}` : m.kind === 'flashcards' ? `**Flashcards** (${m.data?.cards?.length})` : splitThinking(m.content).answer;
    const content = h('div', { class: 'md saved-body', html: renderMarkdown(text) });
    enhance(content);
    body.append(h('div', { class: 'saved' },
      h('div', { class: 'saved-head' },
        h('button', { class: 'link', text: titles.get(m.convId) || 'Chat', onclick: () => emit('open-conversation', m.convId) }),
        h('span', { class: 'faint small', text: timeAgo(m.createdAt) }),
        iconBtn('bookmarkFill', 'Remove', async () => { m.saved = false; await db.put('messages', m); renderBody(); }, 'sm active')),
      content,
      h('button', { class: 'saved-more', text: 'Show more', onclick: (e) => { content.classList.toggle('open'); e.target.textContent = content.classList.contains('open') ? 'Show less' : 'Show more'; } })));
  }
}

/* ================================================================== */
/* Memory                                                              */
/* ================================================================== */

async function renderMemory() {
  const mems = (await db.all('memories')).sort((a, b) => b.createdAt - a.createdAt);
  const input = h('input', { class: 'input', placeholder: 'e.g. I’m a 2nd-year CS student preparing for my OS exam' });
  const add = async () => {
    const t = input.value.trim();
    if (!t) return;
    await db.put('memories', { id: db.uid(), text: t });
    input.value = '';
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  body.append(
    h('p', { class: 'muted small', text: 'Lumen remembers these facts in every chat. It also recalls relevant bits of your past study sessions automatically. Tip: type /remember … in chat.' }),
    h('div', { class: 'row gap' }, input, h('button', { class: 'btn primary', text: 'Add', onclick: add })));
  if (!mems.length) { body.append(empty('brain', 'Nothing remembered yet.')); return; }
  const list = h('div', { class: 'mem-list' });
  for (const m of mems) {
    list.append(h('div', { class: 'mem' },
      h('span', { class: 'mem-dot' }),
      h('span', { class: 'mem-text', text: m.text }),
      iconBtn('trash', 'Forget', async () => { await db.del('memories', m.id); }, 'sm')));
  }
  body.append(list);
}
