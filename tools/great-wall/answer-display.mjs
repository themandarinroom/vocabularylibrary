// Build the Great Wall: answer display (original / English). Presentation only — no game state,
// no audio, no network. Each answer choice is shown either in its original representation (its
// picture, or Chinese characters when the question cannot use pictures — unchanged game rules) or as
// its stored English meaning. Switching never changes the question, its options or their order.

export const DISPLAY = Object.freeze({ ORIGINAL: 'original', ENGLISH: 'english' });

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

// The original representation, exactly as the game has always shown it: pictures when the question's
// mode is 'picture', otherwise Chinese characters.
export const originalContent = questionMode => questionMode === 'picture' ? 'picture' : 'chinese';

// What one answer card shows: 'picture' | 'chinese' | 'english'.
// English display: the stored English meaning; the original is kept when the meaning is missing or
// would be ambiguous in this question.
export function cardContent(item, { questionMode, display, ambiguous = new Set() }) {
  const original = originalContent(questionMode);
  if (display !== DISPLAY.ENGLISH) return original;
  return item.english && !ambiguous.has(item.key) ? 'english' : original;
}

export function promptFor(contents) {
  const kinds = new Set(contents);
  if (kinds.size === 1 && kinds.has('picture')) return 'Listen, then tap the matching picture.';
  if (kinds.size === 1 && kinds.has('english')) return 'Listen, then tap the matching meaning.';
  if (kinds.size === 1 && kinds.has('chinese')) return 'Listen, then tap the matching word.';
  return 'Listen, then tap the matching answer.';
}

// The button names the display it switches to (visible text; its accessible name is "Show <label>").
// Back from English it names the original: Pictures, Chinese, or Original when a question's choices use both.
export function toggleLabel(display, originals = []) {
  if (display !== DISPLAY.ENGLISH) return 'English';
  const kinds = new Set(originals);
  if (kinds.size === 1 && kinds.has('chinese')) return 'Chinese';
  if (kinds.size > 1) return 'Original';
  return 'Pictures';
}
// Longer meanings get a smaller type size so they wrap inside the card instead of overflowing.
export function meaningSize(english) { return english.length > 22 ? 'long' : english.length > 12 ? 'medium' : 'short'; }
