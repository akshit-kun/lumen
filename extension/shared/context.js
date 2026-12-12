// Page-grounding: chunking + BM25 retrieval + token budgeting. No embeddings model needed.

export const estTokens = (s = '') => Math.ceil(s.length / 3.6);

const STOP = new Set(('a an the and or but if then else of to in on at by for with from as is are was were be been being this that these those it its ' +
  'i you he she we they me my your our their what which who whom whose when where why how can could should would will shall may might must do does did ' +
  'not no yes so than too very just about into over under again further once here there all any both each few more most other some such only own same ' +
  'explain tell describe give show please').split(' '));

export function tokenize(s = '') {
  return (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !STOP.has(w));
}

export function chunkText(text = '', size = 900) {
  const paras = text.split(/\n{2,}/);
  const chunks = [];
  let heading = '', buf = '';
  const flush = () => {
    const t = buf.trim();
    if (t) chunks.push({ i: chunks.length, heading, text: t });
    buf = '';
  };
  for (const p of paras) {
    const h = p.match(/^\s*(#{1,6})\s+(.+)$/m);
    if (h && p.trim().startsWith('#')) {
      flush();
      heading = h[2].trim();
      buf = p + '\n\n';
      continue;
    }
    if (buf.length + p.length > size && buf.length > size * 0.4) flush();
    if (p.length > size * 1.6) {
      // Hard-split very long paragraphs on sentence boundaries.
      const sentences = p.split(/(?<=[.!?])\s+/);
      for (const s of sentences) {
        if (buf.length + s.length > size) flush();
        buf += s + ' ';
      }
      buf += '\n\n';
    } else {
      buf += p + '\n\n';
    }
  }
  flush();
  return chunks;
}

export function bm25(chunks, query, k1 = 1.4, b = 0.75) {
  const q = [...new Set(tokenize(query))];
  if (!q.length) return chunks.map(() => 0);
  const docs = chunks.map((c) => tokenize(`${c.heading} ${c.text}`));
  const N = docs.length;
  const avg = docs.reduce((a, d) => a + d.length, 0) / Math.max(1, N);
  const df = new Map();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) || 0) + 1);
  return docs.map((d) => {
    const tf = new Map();
    for (const w of d) tf.set(w, (tf.get(w) || 0) + 1);
    let score = 0;
    for (const w of q) {
      const f = tf.get(w);
      if (!f) continue;
      const n = df.get(w) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / avg)));
    }
    return score;
  });
}

/**
 * Pick what part of the page goes into the prompt.
 * Small pages go in whole (stable prefix → Ollama can reuse its prompt cache between turns).
 * Large pages: intro + the most relevant chunks for the question, in document order.
 */
export function selectPageContext(page, query, budgetTokens) {
  const text = page?.text || '';
  if (!text) return { text: '', mode: 'none', used: 0, total: 0 };
  const total = estTokens(text);
  if (total <= budgetTokens) return { text, mode: 'full', used: total, total };

  const chunks = page._chunks || (page._chunks = chunkText(text));
  const scores = bm25(chunks, query);
  const order = chunks.map((c, i) => i).sort((a, b) => scores[b] - scores[a]);
  const picked = new Set([0]);
  let used = estTokens(chunks[0]?.text || '');
  for (const i of order) {
    if (scores[i] <= 0) break;
    const t = estTokens(chunks[i].text) + 8;
    if (used + t > budgetTokens) continue;
    picked.add(i);
    used += t;
    // Include the following chunk too when it's relevant-adjacent (keeps explanations intact).
    const nxt = chunks[i + 1];
    if (nxt && !picked.has(i + 1) && scores[i + 1] > 0 && used + estTokens(nxt.text) < budgetTokens) {
      picked.add(i + 1);
      used += estTokens(nxt.text);
    }
  }
  // Fill remaining budget with early content (overview sections are usually most useful).
  for (let i = 1; i < chunks.length && used < budgetTokens * 0.92; i++) {
    if (picked.has(i)) continue;
    const t = estTokens(chunks[i].text);
    if (used + t > budgetTokens) break;
    picked.add(i);
    used += t;
  }
  const sorted = [...picked].sort((a, b) => a - b);
  let out = '', last = -1;
  for (const i of sorted) {
    const c = chunks[i];
    if (last >= 0 && i !== last + 1) out += '\n\n[…]\n\n';
    if (c.heading && !c.text.startsWith('#')) out += `## ${c.heading}\n`;
    out += c.text + '\n\n';
    last = i;
  }
  return { text: out.trim(), mode: 'retrieved', used, total, sections: sorted.length, of: chunks.length };
}

/** Cross-chat recall: find the most relevant snippets from earlier study sessions. */
export function recall(query, pastMessages, { limit = 3, minScore = 4.5 } = {}) {
  if (!pastMessages.length || !query.trim()) return [];
  const chunks = pastMessages.map((m, i) => ({ i, heading: m.convTitle || '', text: (m.content || '').slice(0, 1200), m }));
  const scores = bm25(chunks, query);
  return chunks
    .map((c, i) => ({ c, s: scores[i] }))
    .filter((x) => x.s >= minScore)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map(({ c, s }) => ({ score: s, convId: c.m.convId, convTitle: c.m.convTitle, role: c.m.role, text: c.text }));
}
