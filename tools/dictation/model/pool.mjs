// Dictation v0.1: the practice pool (pure; no DOM, audio or network).
//  - catalogue: published sets with covers (Vocabulary Games core) plus each item's AI Voice permission.
//  - merging: one or two chosen sets become one pool; only genuinely identical words are merged (Owner D-3).
//  - eligibility: words a mode cannot use are left out and counted, never silently.
//  - order: a seeded shuffle, so a refreshed page can rebuild exactly the same dictation order.
//  - prompts: what the student hears, including the Owner's spoken hints for words that sound the same (他 / 她).
import { catalogueFromSets, displayPinyin, displayHanzi, displayEnglish, hanziKey } from '../../vocabulary-games-core/vocabulary.mjs';
import { shuffle } from '../../listening-core/rounds.mjs';
import { getMode } from './modes.mjs';

// ---- Catalogue ----

// Covers supplied by the Owner (19 Dec) for the three sets published without one: 123 for Numbers 0-10, the
// family picture for Family and the birthday picture for Age. A cover saved in the editor always wins.
const NUMBERS_COVER = new URL('../assets/covers/numbers.webp?v=2', import.meta.url).href;
const FAMILY_COVER = new URL('../assets/covers/family.webp?v=2', import.meta.url).href;
const AGE_COVER = new URL('../assets/covers/age.webp', import.meta.url).href;
export const DEFAULT_COVERS = Object.freeze({ 'prep-numbers': NUMBERS_COVER, 'year2-family': FAMILY_COVER, 'year3-age': AGE_COVER });

// One read of the published sets (the caller passes the raw sets from the shared store). Covers and display fields
// come from the Vocabulary Games adapter; aiEnabled comes from the raw item, as in Listening Core.
export function dictationCatalogue(rawSets) {
  const { sets, diagnostics } = catalogueFromSets(rawSets);
  const ai = new Map();
  for (const raw of Array.isArray(rawSets) ? rawSets : []) for (const item of Array.isArray(raw?.items) ? raw.items : [])
    ai.set(`${raw.id}\u0000${typeof item?.id === 'string' ? item.id.trim() : ''}`, item?.audio?.aiEnabled !== false);
  const withAi = sets.filter(set => set.items.length).map(set => Object.freeze({ ...set,
    yearLevel: yearNumber(set.yearLevel), cover: set.cover || DEFAULT_COVERS[set.id] || '',
    items: Object.freeze(set.items.map(item => Object.freeze({ ...item, aiEnabled: ai.get(`${set.id}\u0000${item.id}`) !== false }))) }));
  withAi.sort((a, b) => (a.yearLevel ?? 99) - (b.yearLevel ?? 99) || a.title.localeCompare(b.title));
  return { sets: Object.freeze(withAi), diagnostics };
}

export function yearNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : null;
}

// ---- Comparison keys ----

const PUNCT = /[\s\p{P}\p{S}]/gu;
// Pinyin as published (tone marks kept, if the set has them), so 是 shì and 十 shí stay different words.
export const tonedPinyinKey = value => (typeof value === 'string' ? value : '').normalize('NFC').toLowerCase()
  .replace(/u:/g, 'ü').replace(/v/g, 'ü').replace(PUNCT, '');
// Every English sense, lowercase, without leading to/the/a/an. Unlike the Tarsia key, text in brackets is kept:
// "Australia (short)" is not the same English as "Australia".
export function englishSenses(value) {
  return [...new Set(displayEnglish(value).toLowerCase().split(/[\/,;]| or /)
    .map(sense => sense.trim().replace(/^(to|the|a|an)\s+/, '').replace(PUNCT, '')).filter(Boolean))].sort();
}
// "Genuinely identical" (Owner D-3): same characters, same Pinyin and the same English senses.
export const identityKey = entry => [hanziKey(entry.chinese), tonedPinyinKey(entry.pinyin), englishSenses(entry.english).join('|')].join('\u0000');

// ---- Spoken prompts ----

// Owner decision (17 Dec 2026): words that sound the same get the teacher's extra spoken hint after the Chinese word.
// Keyed by the visible characters so it also applies to sets published later.
export const PROMPT_HINTS = Object.freeze({ '他': 'male', '她': 'female' });
export const promptHint = entry => PROMPT_HINTS[hanziKey(entry.chinese)] || '';

// What the student hears in a mode: the Chinese word (plus any hint, spoken in English) or the English meaning.
export function spokenPrompt(entry, modeId) {
  const mode = getMode(modeId);
  if (!mode) throw new Error(`Unknown dictation mode: ${modeId}`);
  return mode.prompt === 'zh'
    ? Object.freeze({ lang: 'zh', text: displayHanzi(entry.chinese), hint: promptHint(entry) })
    : Object.freeze({ lang: 'en', text: displayEnglish(entry.english), hint: '' });
}
// Two prompts the student cannot tell apart: same sound (toned Pinyin + hint) for Chinese, same words for English.
export function promptKey(entry, modeId) {
  const prompt = spokenPrompt(entry, modeId);
  return prompt.lang === 'zh' ? `zh:${tonedPinyinKey(entry.pinyin) || hanziKey(entry.chinese)}|${prompt.hint}`
    : `en:${prompt.text.toLowerCase().replace(/\s+/g, ' ').trim()}`;
}

// The answer text for each part, as students see it: Pinyin without tone marks (ü kept), English, characters.
export function answerParts(entry, modeId) {
  return getMode(modeId).parts.map(part => ({ part,
    text: part === 'pinyin' ? displayPinyin(entry.pinyin) : part === 'english' ? displayEnglish(entry.english) : displayHanzi(entry.chinese) }));
}

// ---- Merging and eligibility ----

const REASON_TEXT = Object.freeze({ 'missing-pinyin': 'no Pinyin', 'missing-english': 'no English meaning' });
function missing(entry, mode) {
  if (mode.needs.includes('pinyin') && !displayPinyin(entry.pinyin)) return 'missing-pinyin';
  if (mode.needs.includes('english') && !displayEnglish(entry.english)) return 'missing-english';
  return '';
}

/**
 * Combine the chosen sets (in the order chosen) into one practice pool for a mode.
 * @returns {{ items: object[], sets: object[], duplicates: number, excluded: {entry, reason}[], exclusionLines: string[] }}
 *   items keep the first set's setId/id (for Teacher Voice) and list every chosen set the word appears in (`inSets`).
 */
export function buildPool(sets, setIds, modeId) {
  const mode = getMode(modeId);
  if (!mode) throw new Error(`Unknown dictation mode: ${modeId}`);
  const chosen = (setIds || []).map(id => sets.find(set => set.id === id)).filter(Boolean);
  const byIdentity = new Map(), items = [], excluded = [];
  let duplicates = 0;
  for (const set of chosen) for (const entry of set.items) {
    const id = identityKey(entry);
    if (byIdentity.has(id)) {
      const first = byIdentity.get(id);
      if (!first.inSets.includes(set.id)) first.inSets.push(set.id);
      duplicates++; continue;
    }
    const item = { ...entry, inSets: [set.id] };
    byIdentity.set(id, item);
    const reason = missing(entry, mode);
    if (reason) excluded.push({ entry: item, reason }); else items.push(item);
  }
  const counts = new Map();
  for (const { reason } of excluded) counts.set(reason, (counts.get(reason) || 0) + 1);
  const exclusionLines = [...counts].map(([reason, n]) => `${n} ${n === 1 ? 'word has' : 'words have'} ${REASON_TEXT[reason]} and ${n === 1 ? 'is' : 'are'} left out of this mode.`);
  return { items: items.map(Object.freeze), sets: chosen, duplicates, excluded, exclusionLines };
}

// Groups of pool words whose prompts sound or read the same in this mode but whose written answers differ
// (shown as "Also correct" at reveal, D-4). Same prompt and same answer (是 / 十 written as "shi") is not ambiguous.
export function ambiguityGroups(items, modeId) {
  const groups = new Map();
  for (const item of items) { const key = promptKey(item, modeId); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(item); }
  const answer = item => answerParts(item, modeId).map(p => p.text.toLowerCase()).join(' | ');
  return [...groups.values()].filter(group => group.length > 1 && new Set(group.map(answer)).size > 1);
}

// ---- Order ----

// Small seeded generator (mulberry32): the same seed always gives the same order.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const newSeed = (random = Math.random) => Math.floor(random() * 0x100000000) >>> 0;
// Randomised dictation order (Owner brief §3), reproducible from its seed.
export const dictationOrder = (items, seed) => shuffle(items.map(item => item.key), seededRandom(seed));
