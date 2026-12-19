// Dictation v0.1 — Phase E: the answer choices for "Listen and choose" (pure; no DOM, audio or storage).
// The same session, word and round always give the same choices in the same order, so a refresh changes nothing.
import { shuffle } from '../../listening-core/rounds.mjs';
import { getMode } from './modes.mjs';
import { answerParts, englishSenses, promptKey, seededRandom } from './pool.mjs';

export const MAX_CHOICES = 4;

// What a choice shows. After hearing English, the English part is left out: it would give the answer away.
export function choiceParts(entry, modeId) {
  const heard = getMode(modeId).prompt === 'en' ? 'english' : '';
  return answerParts(entry, modeId).filter(p => p.part !== heard);
}
const textKey = (entry, modeId) => choiceParts(entry, modeId).map(p => p.text.toLowerCase().replace(/\s+/g, '')).join('\u0000');

function hash(text) { let h = 2166136261; for (const c of text) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/**
 * Up to four different-looking choices including the word itself, drawn from every word in the dictation, so one word
 * to practise still gets real choices. A word that would also be right (same prompt or meaning) is never a wrong choice.
 * Fewer than two choices means there is nothing to choose from: the caller goes straight to writing.
 */
export function reviewChoices(pool, targetKey, { modeId, seed, round }) {
  const target = pool.find(item => item.key === targetKey);
  if (!target) throw new Error('The word to practise is not in this dictation.');
  const mode = getMode(modeId), senses = new Set(englishSenses(target.english));
  const byMeaning = mode.prompt === 'en' || mode.parts.every(p => p === 'english');
  const alsoRight = item => promptKey(item, modeId) === promptKey(target, modeId)
    || (byMeaning && englishSenses(item.english).some(sense => senses.has(sense)));
  const random = seededRandom(hash(`${seed}|${round}|${targetKey}`));
  const seen = new Set([textKey(target, modeId)]), chosen = [target];
  for (const item of shuffle(pool, random)) {
    if (chosen.length === MAX_CHOICES) break;
    const key = textKey(item, modeId);
    if (item.key === targetKey || seen.has(key) || alsoRight(item)) continue;
    seen.add(key); chosen.push(item);
  }
  return shuffle(chosen, random).map(item => ({ key: item.key, parts: choiceParts(item, modeId) }));
}
