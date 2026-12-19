// Dictation v0.1 — Phase D: what the answers page shows (pure; no DOM). Answers appear only after the dictation.
import { displayPinyin, displayEnglish, displayHanzi } from '../../vocabulary-games-core/vocabulary.mjs';
import { getMode } from './modes.mjs';
import { answerParts, ambiguityGroups } from './pool.mjs';

export const PART_LABELS = Object.freeze({ pinyin: 'Pinyin', english: 'English', hanzi: 'Hanzi' });
const FIELD_TEXT = { hanzi: e => displayHanzi(e.chinese), pinyin: e => displayPinyin(e.pinyin), english: e => displayEnglish(e.english) };

/**
 * One card per word, in the original dictation order.
 * parts: what the student wrote and ticks. context: the word's other fields, for reference only.
 * also: answers of other words in this dictation that had the same prompt (Owner D-4: shown only here).
 */
export function answerCards(items, modeId) {
  const asked = getMode(modeId).parts;
  const text = entry => answerParts(entry, modeId).map(p => p.text).join(' · ');
  const also = new Map();
  for (const group of ambiguityGroups(items, modeId)) for (const item of group) {
    const own = text(item);
    also.set(item.key, [...new Set(group.map(text))].filter(t => t !== own));
  }
  return items.map((item, i) => ({ key: item.key, number: i + 1,
    parts: answerParts(item, modeId).map(p => ({ ...p, label: PART_LABELS[p.part] })),
    context: ['hanzi', 'pinyin', 'english'].filter(f => !asked.includes(f)).map(field => ({ field, text: FIELD_TEXT[field](item) })).filter(c => c.text),
    also: also.get(item.key) || [] }));
}
