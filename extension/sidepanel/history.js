// Chat history: search, pin, rename, export, delete.
import { emit, on } from './state.js';
import * as db from '../shared/db.js';
import { ICONS, h, iconBtn, timeAgo, hostOf, favicon, confirmDialog, toast, debounce } from '../shared/ui.js';
import { exportConversation, renameConversation } from './chat.js';

let root, listEl, searchEl;

export function mount(el) {
  root = el;
  searchEl = h('input', { class: 'input search-input', placeholder: 'Search your chats…', type: 'search' });
  searchEl.addEventListener('input', debounce(render, 150));
  listEl = h('div', { class: 'hist-list' });
  root.append(
    h('div', { class: 'view-head' }, h('h2', { text: 'History' }), h('span', { class: 'faint small', id: 'hist-count' })),
    h('div', { class: 'search' }, h('span', { html: ICONS.search }), searchEl),
    listEl);
  db.onDbChange((e) => { if ((e.store === 'conversations' || e.op === 'wipe') && root.classList.contains('active')) render(); });
  on('conv-title', () => root.classList.contains('active') && render());
}

export function onShow() { render(); setTimeout(() => searchEl.focus(), 50); }

async function render() {
  const q = searchEl.value.trim().toLowerCase();
  let convs = await db.conversations();
  root.querySelector('#hist-count').textContent = `${convs.length} chat${convs.length === 1 ? '' : 's'}`;
  if (q) {
    const msgs = await db.all('messages');
    const hits = new Set(msgs.filter((m) => (m.content || '').toLowerCase().includes(q)).map((m) => m.convId));
    convs = convs.filter((c) => c.title.toLowerCase().includes(q) || (c.pageTitle || '').toLowerCase().includes(q) || hits.has(c.id));
  }
  listEl.innerHTML = '';
  if (!convs.length) {
    listEl.append(h('div', { class: 'empty' },
      h('div', { class: 'empty-ico', html: ICONS.history }),
      h('div', { text: q ? 'No chats match your search.' : 'No chats yet. Your conversations are saved here automatically.' })));
    return;
  }
  const groups = new Map();
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const c of convs) {
    let g = 'Older';
    if (c.pinned) g = 'Pinned';
    else if (c.updatedAt >= startToday) g = 'Today';
    else if (c.updatedAt >= startToday - 86400000) g = 'Yesterday';
    else if (c.updatedAt >= startToday - 7 * 86400000) g = 'Previous 7 days';
    else if (c.updatedAt >= startToday - 30 * 86400000) g = 'Previous 30 days';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  }
  for (const [g, list] of groups) {
    listEl.append(h('div', { class: 'group-label', text: g }));
    for (const c of list) listEl.append(row(c));
  }
}

function row(c) {
  const icon = c.pageUrl ? h('img', { class: 'fav', src: favicon(c.pageUrl), alt: '' }) : h('span', { class: 'fav', html: ICONS.spark });
  icon.onerror = () => icon.replaceWith(h('span', { class: 'fav', html: ICONS.page }));
  return h('div', { class: 'hist-row', onclick: () => emit('open-conversation', c.id) },
    icon,
    h('div', { class: 'hist-text' },
      h('div', { class: 'hist-title', text: c.title || 'Untitled' }),
      h('div', { class: 'hist-sub', text: [hostOf(c.pageUrl), timeAgo(c.updatedAt)].filter(Boolean).join(' · ') })),
    h('div', { class: 'hist-actions', onclick: (e) => e.stopPropagation() },
      iconBtn('pin', c.pinned ? 'Unpin' : 'Pin', async () => { await db.put('conversations', { ...c, pinned: !c.pinned }); render(); }, `sm ${c.pinned ? 'active' : ''}`),
      iconBtn('edit', 'Rename', async () => { await renameConversation(c.id); render(); }, 'sm'),
      iconBtn('download', 'Export as Markdown', () => exportConversation(c.id), 'sm'),
      iconBtn('trash', 'Delete', async () => {
        if (await confirmDialog('Delete chat?', `“${c.title}” and its messages will be deleted.`, { danger: true, okLabel: 'Delete' })) {
          await db.deleteConversation(c.id);
          toast('Chat deleted');
          render();
        }
      }, 'sm')));
}
