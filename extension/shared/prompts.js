// All the prompt engineering lives here.

export const TUTOR_MODES = {
  explain: {
    label: 'Tutor', hint: 'Clear explanations with examples',
    prompt: 'Teach like an excellent tutor: build intuition first, then the precise idea. Use a concrete example or analogy. When it helps, end with one short question that checks understanding.',
  },
  socratic: {
    label: 'Socratic', hint: 'Guides you with questions',
    prompt: 'Use the Socratic method. Do NOT hand over final answers immediately. Ask one guiding question at a time, give hints in small steps, and confirm when the learner reaches the answer. If they are clearly stuck after a few tries, explain fully.',
  },
  eli5: {
    label: 'ELI5', hint: 'Simple words & analogies',
    prompt: 'Explain as if to a curious 12-year-old: plain words, short sentences, vivid everyday analogies. Avoid jargon; if a technical term is unavoidable, define it simply.',
  },
  exam: {
    label: 'Exam prep', hint: 'Key points, mnemonics, likely questions',
    prompt: 'Optimise for exams: precise definitions, key points as bullets, formulas, common mistakes, a mnemonic where useful, and finish with 2–3 likely exam questions.',
  },
  concise: {
    label: 'Concise', hint: 'Short, direct answers',
    prompt: 'Be brief and direct. Answer in as few words as possible while staying correct. Prefer short bullet points.',
  },
};

const LENGTH = {
  brief: 'Keep answers short (roughly under 120 words) unless asked for more.',
  balanced: 'Use a moderate length — complete but not padded.',
  detailed: 'Give thorough, well-structured answers with depth and examples.',
};

export function systemPrompt(settings, { memories = [], page = null, pageCtx = null, recall = [], hasImages = false } = {}) {
  const mode = TUTOR_MODES[settings.tutorMode] || TUTOR_MODES.explain;
  const parts = [];
  parts.push(
`You are Lumen, a warm, sharp study companion that runs privately on the learner's own computer.
Your goal is real understanding, not just answers.

Style:
- ${mode.prompt}
- ${LENGTH[settings.responseLength] || LENGTH.balanced}
- Format with Markdown: short paragraphs, **bold** key terms, bullet lists, tables when comparing things. Use headings only for long answers.
- Write math with LaTeX: $inline$ and $$display$$.
- Be accurate. If you are not sure, say so. Never invent citations or facts.
- Reply in ${settings.language || 'English'}.`);

  if (settings.learnerProfile?.trim()) parts.push(`About the learner:\n${settings.learnerProfile.trim()}`);
  if (settings.customInstructions?.trim()) parts.push(`Learner's custom instructions (follow them):\n${settings.customInstructions.trim()}`);

  if (memories.length) {
    parts.push(`Things the learner asked you to remember:\n${memories.map((m) => `- ${m.text}`).join('\n')}`);
  }

  if (recall.length) {
    parts.push(`Relevant notes from the learner's EARLIER study sessions (use only if helpful; you may say "as we discussed before"):\n` +
      recall.map((r) => `- [${r.convTitle || 'earlier chat'}] ${r.text.replace(/\s+/g, ' ').slice(0, 500)}`).join('\n'));
  }

  if (page && pageCtx?.text) {
    const how = pageCtx.mode === 'full' ? 'Full text of the page' : 'The most relevant excerpts of the page';
    parts.push(
`The learner is currently reading this page:
Title: ${page.title || '(untitled)'}
URL: ${page.url || ''}

Ground your answers in the page when relevant. If the page doesn't cover something, say so briefly and then answer from general knowledge. Refer to "the page" / "the article" naturally.

<page>
${how}:
${pageCtx.text}
</page>`);
  }

  if (hasImages) parts.push('The learner may attach screenshots ("snaps") of what they are studying. Read them carefully, including any text, diagrams, equations, or tables.');

  return parts.join('\n\n');
}

/* ---------------- Selection quick actions ---------------- */

export const SELECTION_ACTIONS = {
  ask:        { label: 'Ask',        prompt: () => 'Explain this in the context of what I\'m reading.' },
  explain:    { label: 'Explain',    prompt: () => 'Explain this clearly, step by step, using the surrounding page for context. Include an example.' },
  simplify:   { label: 'ELI5',       prompt: () => 'Explain this like I\'m 5 — simple words and a great analogy.' },
  summarize:  { label: 'Summarize',  prompt: () => 'Summarize this in a few crisp bullet points, then give a one-sentence takeaway.' },
  define:     { label: 'Define',     prompt: () => 'Define the key terms in this and show how they relate.' },
  quiz:       { label: 'Quiz',       kind: 'quiz', prompt: () => 'Quiz me on this.' },
  flashcards: { label: 'Flashcards', kind: 'flashcards', prompt: () => 'Make flashcards from this.' },
};

/* ---------------- Page-level study actions (welcome screen + slash commands) ---------------- */

export const STUDY_ACTIONS = [
  { id: 'summarize', icon: 'sum',   label: 'Summarize this page',   prompt: 'Summarize this page: start with a 2-sentence overview, then the key ideas as bullet points, then the single most important takeaway.' },
  { id: 'concepts',  icon: 'key',   label: 'Key concepts',          prompt: 'List the key concepts on this page. For each: a one-line definition and why it matters. Finish with how they connect to each other.' },
  { id: 'quiz',      icon: 'quiz',  label: 'Quiz me',               kind: 'quiz', prompt: 'Quiz me on this page.' },
  { id: 'cards',     icon: 'cards', label: 'Make flashcards',       kind: 'flashcards', prompt: 'Make flashcards from this page.' },
  { id: 'eli5',      icon: 'baby',  label: 'Explain like I’m 5',     prompt: 'Explain the main idea of this page like I\'m 5.' },
  { id: 'plan',      icon: 'map',   label: 'Study plan',            prompt: 'Turn this page into a study plan: what to learn first, what depends on what, practice ideas, and a 3-session schedule.' },
];

export const SLASH = [
  { cmd: '/summarize', desc: 'Summarize the page or text', prompt: STUDY_ACTIONS[0].prompt },
  { cmd: '/concepts',  desc: 'Key concepts & definitions', prompt: STUDY_ACTIONS[1].prompt },
  { cmd: '/quiz',      desc: 'Interactive multiple-choice quiz', kind: 'quiz', prompt: 'Quiz me on this page.' },
  { cmd: '/flashcards', desc: 'Generate flashcards to save', kind: 'flashcards', prompt: 'Make flashcards from this page.' },
  { cmd: '/eli5',      desc: 'Explain like I’m 5', prompt: STUDY_ACTIONS[4].prompt },
  { cmd: '/plan',      desc: 'Build a study plan', prompt: STUDY_ACTIONS[5].prompt },
  { cmd: '/glossary',  desc: 'Glossary of terms on the page', prompt: 'Create a glossary table (Term | Meaning | Example) of the important terms on this page.' },
  { cmd: '/mnemonic',  desc: 'Memory tricks for this topic', prompt: 'Give me clever mnemonics and memory tricks for the key facts on this page.' },
  { cmd: '/remember',  desc: 'Save a fact to long-term memory', local: 'remember' },
];

/* ---------------- Structured generation ---------------- */

export const QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          answer: { type: 'integer' },
          explanation: { type: 'string' },
        },
        required: ['question', 'options', 'answer', 'explanation'],
      },
    },
  },
  required: ['questions'],
};

export const CARDS_SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
      },
    },
  },
  required: ['cards'],
};

export function quizInstruction(n = 5) {
  return `Create a multiple-choice quiz with exactly ${n} questions based on the material.
Rules: each question has exactly 4 options; "answer" is the 0-based index of the correct option; vary difficulty from recall to application;
make distractors plausible; keep "explanation" to 1–2 sentences explaining why the answer is right.
Respond ONLY with JSON: {"title": string, "questions": [{"question": string, "options": [4 strings], "answer": number, "explanation": string}]}`;
}

export function cardsInstruction(n = 8) {
  return `Create ${n} high-quality flashcards from the material for spaced-repetition study.
Rules: one atomic fact or concept per card; the front is a specific question or cue (not just a word); the back is a concise answer (max ~2 sentences);
cover the most important ideas; no duplicates.
Respond ONLY with JSON: {"cards": [{"front": string, "back": string}]}`;
}

export function titlePrompt(firstUser, firstAssistant) {
  return [
    { role: 'system', content: 'You write very short titles for study chats. Reply with ONLY the title: 2–6 words, no quotes, no punctuation at the end.' },
    { role: 'user', content: `Chat:\nUser: ${firstUser.slice(0, 600)}\nAssistant: ${firstAssistant.slice(0, 600)}\n\nTitle:` },
  ];
}

export function parseJsonLoose(text) {
  try { return JSON.parse(text); } catch {}
  const m = text.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}
