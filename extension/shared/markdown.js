// Markdown → safe HTML with KaTeX math and highlighted code. Relies on vendored UMD globals:
// window.marked, window.DOMPurify, window.katex, window.hljs (loaded via <script> tags).

const { marked, DOMPurify, katex, hljs } = window;
marked.setOptions({ gfm: true, breaks: true });

function renderMath(tex, display) {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html', strict: 'ignore' });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

export function escapeHtml(s = '') {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function splitThinking(text = '') {
  // Reasoning models (qwen3, deepseek-r1) emit <think>…</think> before the answer.
  const open = text.indexOf('<think>');
  if (open === -1) return { thinking: '', answer: text, thinkingOpen: false };
  const close = text.indexOf('</think>', open);
  if (close === -1) return { thinking: text.slice(open + 7), answer: text.slice(0, open), thinkingOpen: true };
  return { thinking: text.slice(open + 7, close), answer: text.slice(0, open) + text.slice(close + 8), thinkingOpen: false };
}

export function renderMarkdown(src = '') {
  let md = src;
  // Close an unterminated code fence while streaming so the rest doesn't render as code chaos.
  if ((md.match(/^```/gm) || []).length % 2 === 1) md += '\n```';

  const code = [];
  md = md.replace(/(^```[\s\S]*?^```)|(`[^`\n]+`)/gm, (m) => { code.push(m); return `LUMENCODE${code.length - 1}X`; });

  const math = [];
  const keep = (tex, display) => { math.push(renderMath(tex.trim(), display)); return `LUMENMATH${math.length - 1}X`; };
  md = md
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => keep(t, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => keep(t, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => keep(t, false))
    .replace(/(^|[^\\$\w])\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$(?!\d)/g, (_, pre, t) => pre + keep(t, false));

  md = md.replace(/LUMENCODE(\d+)X/g, (_, i) => code[+i]);

  let html = marked.parse(md);
  html = DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
  html = html.replace(/LUMENMATH(\d+)X/g, (_, i) => math[+i] || '');
  return html;
}

const COPY_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';

/** Post-process rendered markdown: links, code highlighting + copy buttons, table wrappers. */
export function enhance(el, { final = true } = {}) {
  el.querySelectorAll('a[href]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
  el.querySelectorAll('table:not(.wrapped)').forEach((t) => {
    t.classList.add('wrapped');
    const w = document.createElement('div');
    w.className = 'table-wrap';
    t.replaceWith(w);
    w.appendChild(t);
  });
  el.querySelectorAll('pre > code').forEach((codeEl) => {
    const pre = codeEl.parentElement;
    if (pre.dataset.enhanced) return;
    const lang = (codeEl.className.match(/language-([\w+-]+)/) || [])[1] || '';
    if (final) {
      try {
        if (lang && hljs.getLanguage(lang)) codeEl.innerHTML = hljs.highlight(codeEl.textContent, { language: lang }).value;
        else codeEl.innerHTML = hljs.highlightAuto(codeEl.textContent).value;
        codeEl.classList.add('hljs');
      } catch {}
      pre.dataset.enhanced = '1';
    }
    if (!pre.querySelector('.code-head')) {
      const head = document.createElement('div');
      head.className = 'code-head';
      head.innerHTML = `<span>${escapeHtml(lang || 'code')}</span><button class="code-copy" title="Copy">${COPY_SVG}<span>Copy</span></button>`;
      head.querySelector('button').onclick = async (e) => {
        await navigator.clipboard.writeText(codeEl.textContent);
        const b = e.currentTarget;
        b.querySelector('span').textContent = 'Copied';
        setTimeout(() => (b.querySelector('span').textContent = 'Copy'), 1400);
      };
      pre.prepend(head);
    }
  });
}
