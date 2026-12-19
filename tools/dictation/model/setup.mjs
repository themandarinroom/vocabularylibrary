// Dictation v0.1 setup (Phase B): pure, DOM-free. Year filter, one or two vocabulary sets, mode and writing time.
// Browsing and setup are not timed; the 15-minute session starts only at Start Dictation (Phase C).
import { MODES, MODE_ORDER, DEFAULT_MODE, validWriteSeconds, MAX_SETS, SESSION_MS } from './modes.mjs';
import { buildPool } from './pool.mjs';

export const YEAR_LEVELS = Object.freeze([0, 1, 2, 3, 4, 5, 6]);
export const yearName = y => y === 0 ? 'Prep' : Number.isInteger(y) ? `Year ${y}` : 'All years';

// Rough time per word, for the setup estimate only: three playbacks with short gaps (≈ 7 s) plus writing time.
export const PLAYBACK_ESTIMATE_S = 9; // three readings (the slow one at 0.5×), gaps and the change of word

export function normaliseSelection(sets, selection = {}) {
  const ids = new Set(sets.map(s => s.id));
  const years = [...new Set((selection.years || []).map(Number).filter(y => YEAR_LEVELS.includes(y)))].sort((a, b) => a - b);
  return {
    years: years.length === YEAR_LEVELS.length ? [] : years, // every year ticked = no filter
    setIds: [...new Set((selection.setIds || []).filter(id => ids.has(id)))].slice(0, MAX_SETS),
    modeId: MODES[selection.modeId] ? selection.modeId : DEFAULT_MODE,
    writeSeconds: validWriteSeconds(selection.writeSeconds)
  };
}

// Sets in ANY chosen year (OR), as on the website's Vocabulary page. No years chosen = all years.
export const filterSets = (sets, years = []) => years.length ? sets.filter(s => years.includes(s.yearLevel)) : sets;

export function setGroups(sets) {
  const years = [...new Set(sets.map(s => s.yearLevel))].sort((a, b) => (a ?? 99) - (b ?? 99));
  return years.map(y => ({ year: y, label: yearName(y), sets: sets.filter(s => s.yearLevel === y) }));
}

// Tick or untick a set. A third set is refused with a friendly message; nothing is unticked for the student.
export function toggleSet(selection, setId) {
  const setIds = selection.setIds.includes(setId) ? selection.setIds.filter(id => id !== setId) : [...selection.setIds, setId];
  if (setIds.length > MAX_SETS) return { selection, refused: true, message: `You can choose up to ${MAX_SETS} sets. Untick one to choose another.` };
  return { selection: { ...selection, setIds }, refused: false, message: '' };
}

export function toggleYear(selection, year) {
  if (year === 'all') return { ...selection, years: [] };
  const years = selection.years.includes(year) ? selection.years.filter(y => y !== year) : [...selection.years, year].sort((a, b) => a - b);
  return { ...selection, years: years.length === YEAR_LEVELS.length ? [] : years };
}

// Changing what the student hears keeps the same written parts where that mode exists (Pinyin + English ↔ English +
// Pinyin); otherwise the mode keeping most of them, so English only becomes Pinyin when hearing English.
export function modeForHear(hear, currentModeId) {
  const current = MODES[currentModeId] || MODES[DEFAULT_MODE];
  const options = MODE_ORDER.map(id => MODES[id]).filter(m => m.hear === hear);
  const kept = options.filter(m => m.parts.every(part => current.parts.includes(part))).sort((a, b) => b.parts.length - a.parts.length);
  return (kept[0] || options[0] || current).id;
}

export function estimate(words, writeSeconds) {
  const seconds = words * (PLAYBACK_ESTIMATE_S + writeSeconds);
  const minutes = Math.max(1, Math.round(seconds / 60));
  return { seconds, minutes, withinLimit: seconds * 1000 <= SESSION_MS * 0.6 };
}

export function setupView(sets, rawSelection) {
  const selection = normaliseSelection(sets, rawSelection);
  const visible = filterSets(sets, selection.years);
  const chosenSets = selection.setIds.map(id => sets.find(s => s.id === id));
  const pool = buildPool(sets, selection.setIds, selection.modeId);
  const modes = MODE_ORDER.map(id => {
    const usable = buildPool(sets, selection.setIds, id).items.length;
    return { modeId: id, number: MODES[id].number, label: MODES[id].label, hear: MODES[id].hear, write: MODES[id].write, usable, selected: id === selection.modeId };
  });
  const words = pool.items.length, ready = selection.setIds.length > 0 && words > 0;
  const time = estimate(words, selection.writeSeconds);
  let message;
  if (!selection.setIds.length) message = 'Choose one or two sets to begin.';
  else if (!words) message = `These words cannot be used for “${MODES[selection.modeId].label}”. Choose another mode or another set.`;
  else message = `${words} ${words === 1 ? 'word' : 'words'} · about ${time.minutes} min`;
  return {
    selection, groups: setGroups(visible), hiddenSelected: chosenSets.filter(s => !visible.includes(s)),
    chosenSets: chosenSets.map(s => ({ id: s.id, title: s.title, chineseTitle: s.chineseTitle, cover: s.cover, yearLevel: s.yearLevel })),
    pool, words, duplicates: pool.duplicates, exclusionLines: pool.exclusionLines, modes, ready, message,
    timeNote: ready && !time.withinLimit ? 'That is a lot for 15 minutes. It is fine if you do not reach every word.' : '',
    start: ready ? { setIds: selection.setIds, modeId: selection.modeId, writeSeconds: selection.writeSeconds } : null
  };
}

// Shareable setup URL: ?set=a,b&mode=zh-pinyin&write=15&years=3,4 (the `set` parameter matches the other tools).
export function selectionFromParams(params) {
  const list = key => (params.get(key) || '').split(',').map(s => s.trim()).filter(Boolean);
  return { setIds: list('set'), modeId: params.get('mode') || undefined, writeSeconds: params.get('write') || undefined, years: list('years').map(Number) };
}
export function selectionToParams(selection) {
  const p = new URLSearchParams();
  if (selection.setIds.length) p.set('set', selection.setIds.join(','));
  p.set('mode', selection.modeId);
  p.set('write', String(selection.writeSeconds));
  if (selection.years.length) p.set('years', selection.years.join(','));
  return p;
}
