// Spaced repetition (SM-2 variant) for flashcards.
const DAY = 86400000;
const MIN = 60000;

export function newCard(deckId, front, back, source = null) {
  return { deckId, front, back, source, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() };
}

export function schedule(card, grade, now = Date.now()) {
  const c = { ...card };
  const ease = c.ease || 2.5;
  const iv = c.interval || 0;
  if (grade === 0) {
    c.reps = 0;
    c.lapses = (c.lapses || 0) + 1;
    c.ease = Math.max(1.3, ease - 0.2);
    c.interval = 0;
    c.due = now + 10 * MIN;
  } else if (grade === 1) {
    c.interval = c.reps ? Math.max(1, iv * 1.2) : 1;
    c.ease = Math.max(1.3, ease - 0.15);
    c.reps = (c.reps || 0) + 1;
    c.due = now + c.interval * DAY;
  } else if (grade === 2) {
    c.interval = c.reps === 0 ? 1 : c.reps === 1 ? 3 : Math.max(iv + 1, iv * ease);
    c.reps = (c.reps || 0) + 1;
    c.due = now + c.interval * DAY;
  } else {
    c.interval = c.reps === 0 ? 4 : Math.max(iv + 2, iv * ease * 1.3);
    c.ease = ease + 0.15;
    c.reps = (c.reps || 0) + 1;
    c.due = now + c.interval * DAY;
  }
  c.lastReviewed = now;
  return c;
}

export function previewLabels(card) {
  return [0, 1, 2, 3].map((g) => {
    const next = schedule(card, g, 0);
    return humanize(next.due);
  });
}

export function humanize(ms) {
  if (ms < 60 * MIN) return `${Math.round(ms / MIN)}m`;
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))}h`;
  const d = ms / DAY;
  if (d < 30) return `${Math.round(d)}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}
