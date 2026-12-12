// Minimal, robust Ollama client (streaming chat, model discovery, capability detection).

export class OllamaError extends Error {
  constructor(kind, message, detail) {
    super(message);
    this.kind = kind; // offline | cors | model_missing | http | aborted | bad_output
    this.detail = detail;
  }
}

export const base = (url) => (url || 'http://localhost:11434').replace(/\/+$/, '');

async function request(url, path, init = {}) {
  let res;
  try {
    res = await fetch(base(url) + path, init);
  } catch (e) {
    if (e?.name === 'AbortError') throw new OllamaError('aborted', 'Stopped.');
    throw new OllamaError('offline', `Can't reach Ollama at ${base(url)}. Is it running?`, String(e));
  }
  if (res.status === 403) {
    throw new OllamaError('cors', 'Ollama refused the request (403 — origin not allowed).');
  }
  if (!res.ok) {
    let body = '';
    try { body = await res.text(); } catch {}
    let msg = body;
    try { msg = JSON.parse(body).error || body; } catch {}
    if (res.status === 404 && /model/i.test(msg)) throw new OllamaError('model_missing', msg || 'Model not found.');
    throw new OllamaError('http', `Ollama error ${res.status}: ${msg || res.statusText}`);
  }
  return res;
}

export async function ping(url, timeoutMs = 2500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await request(url, '/api/version', { signal: ctrl.signal });
    const j = await res.json();
    return { ok: true, version: j.version };
  } catch (e) {
    if (e.kind === 'aborted') return { ok: false, kind: 'offline', error: 'Timed out reaching Ollama.' };
    return { ok: false, kind: e.kind || 'offline', error: e.message };
  } finally {
    clearTimeout(t);
  }
}

export async function listModels(url) {
  const res = await request(url, '/api/tags');
  const j = await res.json();
  return (j.models || []).map((m) => {
    if (Array.isArray(m.capabilities) && m.capabilities.length) capCache.set(m.name, m.capabilities);
    return {
      name: m.name,
      size: m.size,
      caps: m.capabilities || [],
      family: m.details?.family || '',
      params: m.details?.parameter_size || '',
      quant: m.details?.quantization_level || '',
    };
  });
}

/** Capabilities known without a network call (from /api/tags or a previous /api/show). */
export const cachedCaps = (model) => capCache.get(model) || [];
export const supportsThinking = (model) => cachedCaps(model).includes('thinking');

const capCache = new Map();
export async function modelCapabilities(url, model) {
  if (!model) return [];
  if (capCache.has(model)) return capCache.get(model);
  let caps = [];
  try {
    const res = await request(url, '/api/show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
    const j = await res.json();
    caps = j.capabilities || [];
    if (!caps.length && j.projector_info) caps = ['completion', 'vision'];
  } catch {}
  if (!caps.length && VISION_RE.test(model)) caps = ['completion', 'vision'];
  capCache.set(model, caps);
  return caps;
}

const VISION_RE = /(vl|llava|vision|gemma3|minicpm-v|moondream|bakllava|granite3\.2-vision|qwen2\.5vl|mistral-small3\.1)/i;
const EMBED_RE = /(embed|bge|minilm|nomic-embed|mxbai)/i;

export function isLikelyVision(name) { return VISION_RE.test(name) || cachedCaps(name).includes('vision'); }

export function pickChatModel(models) {
  const names = models.map((m) => m.name).filter((n) => !EMBED_RE.test(n));
  const prefs = [/^qwen3\.5/, /^qwen2\.5:7b/, /^qwen3/, /^qwen2\.5:/, /^qwen/, /^llama3\.[12]/, /^gemma3/, /^gemma/, /^mistral/, /^phi/];
  for (const re of prefs) {
    const hit = names.find((n) => re.test(n) && !/vl/.test(n));
    if (hit) return hit;
  }
  return names[0] || '';
}

export function pickVisionModel(models) {
  const byCap = models.find((m) => m.caps?.includes('vision'));
  if (byCap) return byCap.name;
  const names = models.map((m) => m.name);
  const prefs = [/qwen2\.5vl/, /gemma3/, /llava/, /minicpm-v/, /vision/, /moondream/];
  for (const re of prefs) {
    const hit = names.find((n) => re.test(n));
    if (hit) return hit;
  }
  return '';
}

/** Load a model into GPU memory ahead of time so the first answer is instant. */
// Ollama reloads a model whenever num_ctx changes, so preload with the SAME num_ctx used for chats.
export async function preload(url, model, keepAlive = '30m', numCtx = 8192) {
  if (!model) return;
  try {
    await request(url, '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: keepAlive, options: { num_ctx: numCtx } }),
    });
  } catch {}
}

/**
 * Streaming chat. Calls onToken(deltaText, fullText) as content arrives.
 * Handles <think> tags and the `thinking` field of reasoning models.
 */
export async function chat({ url, model, messages, options = {}, format, keepAlive = '30m', signal, onToken, onThinking, stream = true, think }) {
  const body = { model, messages, stream, keep_alive: keepAlive, options };
  if (format) body.format = format;
  // Only send "think" to models that support it (other models reject the field).
  if (think !== undefined && supportsThinking(model)) body.think = !!think;
  const res = await request(url, '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!stream) {
    const j = await res.json();
    return { content: j.message?.content || '', thinking: j.message?.thinking || '', stats: statsOf(j) };
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', content = '', thinking = '', stats = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let j;
        try { j = JSON.parse(line); } catch { continue; }
        if (j.error) throw new OllamaError('http', j.error);
        const t = j.message?.thinking;
        if (t) { thinking += t; onThinking?.(t, thinking); }
        const d = j.message?.content;
        if (d) { content += d; onToken?.(d, content); }
        if (j.done) stats = statsOf(j);
      }
    }
  } catch (e) {
    if (e?.name === 'AbortError') {
      const err = new OllamaError('aborted', 'Stopped.');
      err.partial = content;
      throw err;
    }
    throw e;
  }
  return { content, thinking, stats };
}

function statsOf(j) {
  if (!j) return null;
  const evalS = (j.eval_duration || 0) / 1e9;
  return {
    promptTokens: j.prompt_eval_count || 0,
    outputTokens: j.eval_count || 0,
    tps: evalS > 0 ? (j.eval_count || 0) / evalS : 0,
    loadMs: Math.round((j.load_duration || 0) / 1e6),
    totalMs: Math.round((j.total_duration || 0) / 1e6),
  };
}

/** Human-friendly help for an error, used by the UI. */
export function explainError(err, url) {
  const u = base(url);
  switch (err?.kind) {
    case 'offline':
      return {
        title: "Ollama isn't running",
        body: `Lumen couldn't reach **${u}**. Start the Ollama app (or run \`ollama serve\`) and try again. Not installed yet? Open **Settings → Setup** for a 2-minute guide.`,
      };
    case 'cors':
      return {
        title: 'Ollama blocked the extension',
        body: 'Ollama rejected the browser origin. Set the environment variable `OLLAMA_ORIGINS=chrome-extension://*`, then quit and restart Ollama.',
      };
    case 'model_missing':
      return {
        title: 'Model not installed',
        body: `${err.message}\n\nInstall it with \`ollama pull qwen2.5:7b\` or choose another model in Settings.`,
      };
    default:
      return { title: 'Something went wrong', body: err?.message || String(err) };
  }
}
