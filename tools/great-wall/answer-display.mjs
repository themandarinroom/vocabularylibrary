// Build the Great Wall: answer display (Pictures / English). Presentation only — no game state,
// no audio, no network. The same answer choices are shown either as pictures or as their stored
// English meanings; switching never changes the question, its options or their order.

export const DISPLAY = Object.freeze({ PICTURES: 'pictures', ENGLISH: 'english' });

// Two meanings that read the same to a student ("Hello!" / "hello") count as the same answer.
export function meaningKey(english) {
  return typeof english === 'string'
    ? english.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim()
    : '';
}

// Options of one question whose English meaning is shared with another option (shown as English,
// they could not be told apart).
export function ambiguousMeanings(items) {
  const counts = new Map();
  for (const item of items) { const key = meaningKey(item.english); if (key) counts.set(key, (counts.get(key) || 0) + 1); }
  return new Set(items.filter(item => counts.get(meaningKey(item.english)) > 1).map(item => item.key));
}

// What one answer card shows: 'picture' | 'english' | 'chinese'.
// questionMode is the question's own mode: 'picture' when every option has its own usable picture.
// - Pictures display: the picture; a question that cannot use pictures shows English meanings instead.
// - English display: the stored English meaning; the picture is kept when the meaning is missing or
//   would be ambiguous in this question.
// - Chinese characters only as the last resort (no usable picture and no usable English meaning).
export function cardContent(item, { questionMode, display, ambiguous = new Set() }) {
  const english = Boolean(item.english) && !ambiguous.has(item.key);
  if (questionMode === 'picture') return display === DISPLAY.ENGLISH && english ? 'english' : 'picture';
  return english ? 'english' : 'chinese';
}

export function promptFor(contents) {
  if (contents.length && contents.every(kind => kind === 'picture')) return 'Listen, then tap the matching picture.';
  if (contents.some(kind => kind === 'english')) return 'Listen, then tap the matching meaning.';
  return 'Listen, then tap the matching word.';
}

export function toggleLabel(display) { return display === DISPLAY.ENGLISH ? 'Show Pictures' : 'Show English'; }
// Longer meanings get a smaller type size so they wrap inside the card instead of overflowing.
export function meaningSize(english) { return english.length > 22 ? 'long' : english.length > 12 ? 'medium' : 'short'; }
