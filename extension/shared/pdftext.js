// PDF text extraction with the vendored pdf.js (used for page-context of PDFs).
let lib = null;
export async function pdfjs() {
  if (lib) return lib;
  lib = await import(chrome.runtime.getURL('lib/pdfjs/pdf.min.mjs'));
  lib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdfjs/pdf.worker.min.mjs');
  return lib;
}

/** Turn a pdf.js textContent into readable lines. */
export function textContentToString(tc) {
  let out = '', lastY = null;
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    const y = it.transform?.[5];
    if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) out += '\n';
    out += it.str;
    if (it.hasEOL) out += '\n';
    lastY = y;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const cache = new Map();

export async function extractPdf(url, { maxPages = 300, onProgress } = {}) {
  if (cache.has(url)) return cache.get(url);
  const p = (async () => {
    const { getDocument } = await pdfjs();
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`Couldn't load PDF (${res.status}).`);
    const data = new Uint8Array(await res.arrayBuffer());
    const doc = await getDocument({ data, isEvalSupported: false }).promise;
    let title = '';
    try { title = (await doc.getMetadata())?.info?.Title || ''; } catch {}
    const n = Math.min(doc.numPages, maxPages);
    const pages = [];
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      pages.push(`\n\n## Page ${i}\n\n` + textContentToString(tc));
      onProgress?.(i, n);
    }
    const text = pages.join('').trim();
    return {
      url,
      title: title || decodeURIComponent(url.split('/').pop().split(/[?#]/)[0] || 'PDF'),
      text,
      pages: doc.numPages,
      kind: 'pdf',
      scanned: text.replace(/## Page \d+/g, '').trim().length < 40 * n,
    };
  })();
  cache.set(url, p);
  p.catch(() => cache.delete(url));
  return p;
}
