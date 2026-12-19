// Dictation v0.1, Phase B: modes, practice pool and setup model (pure).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_COVERS } from '../tools/dictation/model/pool.mjs';
import { MODES, MODE_ORDER, DEFAULT_MODE, WRITE_SECONDS, DEFAULT_WRITE_SECONDS, MAX_SETS, SESSION_MS } from '../tools/dictation/model/modes.mjs';
import { dictationCatalogue, buildPool, identityKey, englishSenses, tonedPinyinKey, spokenPrompt, promptKey, answerParts,
  ambiguityGroups, dictationOrder, seededRandom, PROMPT_HINTS, yearNumber } from '../tools/dictation/model/pool.mjs';
import { setupView, toggleSet, toggleYear, filterSets, normaliseSelection, selectionFromParams, selectionToParams, estimate, modeForHear, YEAR_LEVELS } from '../tools/dictation/model/setup.mjs';

const item = (id, chinese, pinyin, english, extra = {}) => ({ id, chinese, pinyin, english, ...extra });
const raw = (id, yearLevel, items, extra = {}) => ({ id, title: id, chineseTitle: '', yearLevel, published: true, items, ...extra });

const RAW = [
  raw('year5-countries', 5, [item('australia', '澳大利亚', 'ào dà lì yà', 'Australia'), item('australia-msmif4fs', '澳洲', 'ào zhōu', 'Australia (short)'),
    item('china', '中国', 'zhōng guó', 'China', { image: 'https://firebasestorage.googleapis.com/v0/b/x/o/c.png' })], { coverImage: 'https://example.org/cover.png' }),
  raw('year3-numbers', 3, [item('ten', '十', 'shí', 'ten'), item('twelve', '十二', 'shí èr', 'twelve'), item('is', '是', 'shì', 'to be'),
    item('no-pinyin', '零', '', 'zero'), item('no-english', '百', 'bǎi', '', { audio: { aiEnabled: false } })]),
  raw('year3-numbers-ii', 3, [item('ten', '十', 'shí', 'ten'), item('ten-variant', '十', 'shí', 'ten (in dates)'), item('lu-green', '绿', 'lǜ', 'green')]),
  raw('prep-people', 0, [item('he', '他', 'tā', 'he'), item('she', '她', 'tā', 'she')]),
  raw('unpublished', 4, [item('x', '一', 'yī', 'one')], { published: false }),
  raw('empty', 2, [])
];
const { sets } = dictationCatalogue(RAW);

test('exactly the Owner-confirmed practice modes, in order, with their answer parts', () => {
  assert.deepEqual(MODE_ORDER, ['zh-pinyin', 'zh-hanzi', 'zh-english', 'zh-pinyin-english', 'zh-hanzi-english', 'en-pinyin', 'en-hanzi',
    'en-english-pinyin', 'en-english-hanzi', 'en-english-pinyin-hanzi']);
  assert.deepEqual(MODE_ORDER.map(id => [MODES[id].number, MODES[id].prompt, MODES[id].parts.join('+')]),
    [[1, 'zh', 'pinyin'], [2, 'zh', 'hanzi'], [3, 'zh', 'english'], [4, 'zh', 'pinyin+english'], [5, 'zh', 'hanzi+english'], [6, 'en', 'pinyin'], [7, 'en', 'hanzi'],
      [8, 'en', 'english+pinyin'], [9, 'en', 'english+hanzi'], [10, 'en', 'english+pinyin+hanzi']]);
  const writes = hear => MODE_ORDER.filter(id => MODES[id].hear === hear).map(id => MODES[id].write);
  assert.deepEqual(writes('Chinese'), ['Pinyin', 'Hanzi', 'English', 'Pinyin + English', 'Hanzi + English']);
  assert.deepEqual(writes('English'), ['Pinyin', 'Hanzi', 'English + Pinyin', 'English + Hanzi', 'English + Pinyin + Hanzi'], 'hearing English never offers English only');
  for (const id of MODE_ORDER) { assert(Object.isFrozen(MODES[id])); assert(MODES[id].learningIntention && MODES[id].successCriteria); }
  assert.equal(DEFAULT_MODE, 'zh-pinyin');
  assert.deepEqual(WRITE_SECONDS, [10, 15, 20]); assert.equal(DEFAULT_WRITE_SECONDS, 15);
  assert.equal(MAX_SETS, 2); assert.equal(SESSION_MS, 900000);
});

test('catalogue: published, non-empty sets only, sorted by year; covers and AI permission kept', () => {
  assert.deepEqual(sets.map(s => s.id), ['prep-people', 'year3-numbers', 'year3-numbers-ii', 'year5-countries']);
  assert.equal(sets.find(s => s.id === 'year5-countries').cover, 'https://example.org/cover.png');
  const numbers = sets.find(s => s.id === 'year3-numbers');
  assert.equal(numbers.items.find(i => i.id === 'no-english').aiEnabled, false);
  assert.equal(numbers.items.find(i => i.id === 'ten').aiEnabled, true);
  assert.equal(numbers.yearLevel, 3); assert.equal(yearNumber('0'), 0); assert.equal(yearNumber(''), null); assert.equal(yearNumber(9), null);
});

test('sets without a saved cover use the website picture; a saved cover always wins', () => {
  const one = [item('a', '一', 'yī', 'one')];
  const cover = (id, extra) => dictationCatalogue([raw(id, 2, one, extra)]).sets[0].cover;
  for (const id of ['prep-numbers', 'year2-family', 'year3-age']) {
    assert.equal(cover(id, { coverImage: null }), DEFAULT_COVERS[id]);
    assert(fs.statSync(new URL(DEFAULT_COVERS[id])).size > 1000, `${id}: the picture file exists`);
  }
  assert.equal(cover('year2-family', { coverImage: 'https://example.org/own.png' }), 'https://example.org/own.png');
  assert.equal(cover('year2-other', { coverImage: null }), '', 'other sets keep the 文 placeholder');
});

test('dedup merges only genuinely identical words (characters + Pinyin + English senses)', () => {
  const pool = buildPool(sets, ['year3-numbers', 'year3-numbers-ii'], 'zh-pinyin');
  const keys = pool.items.map(i => `${i.setId}/${i.id}`);
  assert(keys.includes('year3-numbers/ten'), 'the first set keeps the word (its Teacher Voice)');
  assert(!keys.includes('year3-numbers-ii/ten'), 'the identical 十 in the second set is merged');
  assert(keys.includes('year3-numbers-ii/ten-variant'), 'same characters and Pinyin with different English stay separate');
  assert.equal(pool.duplicates, 1);
  assert.deepEqual(pool.items.find(i => i.id === 'ten').inSets, ['year3-numbers', 'year3-numbers-ii']);
  // English senses are order-insensitive, but brackets are meaningful.
  assert.equal(identityKey(item('a', '你好', 'nǐ hǎo', 'hello / hi')), identityKey(item('b', '你好', 'nǐ hǎo', 'Hi, hello')));
  assert.notEqual(identityKey(item('a', '澳洲', 'ào zhōu', 'Australia')), identityKey(item('b', '澳洲', 'ào zhōu', 'Australia (short)')));
  assert.deepEqual(englishSenses('to be / The Sun'), ['be', 'sun']);
  assert.notEqual(tonedPinyinKey('shí'), tonedPinyinKey('shì'));
  assert.equal(tonedPinyinKey('lv4'), tonedPinyinKey('lü4'));
});

test('words a mode cannot use are left out and counted, never silently', () => {
  const pinyin = buildPool(sets, ['year3-numbers'], 'zh-pinyin');
  assert(!pinyin.items.some(i => i.id === 'no-pinyin'));
  assert(pinyin.items.some(i => i.id === 'no-english'), 'English is not needed in mode 1');
  assert.deepEqual(pinyin.exclusionLines, ['1 word has no Pinyin and is left out of this mode.']);
  const both = buildPool(sets, ['year3-numbers'], 'zh-pinyin-english');
  assert.equal(both.excluded.length, 2);
  assert.deepEqual(both.exclusionLines.sort(), ['1 word has no English meaning and is left out of this mode.', '1 word has no Pinyin and is left out of this mode.']);
  const hanzi = buildPool(sets, ['year3-numbers'], 'en-hanzi');
  assert(hanzi.items.some(i => i.id === 'no-pinyin'), 'mode 5 needs English, not Pinyin');
  assert(!hanzi.items.some(i => i.id === 'no-english'));
  assert.throws(() => buildPool(sets, ['year3-numbers'], 'listen-and-draw'));
});

test('student-facing answers: Pinyin without tone marks, ü kept', () => {
  const green = sets.find(s => s.id === 'year3-numbers-ii').items.find(i => i.id === 'lu-green');
  assert.deepEqual(answerParts(green, 'zh-pinyin-english'), [{ part: 'pinyin', text: 'lü' }, { part: 'english', text: 'green' }]);
  const twelve = sets.find(s => s.id === 'year3-numbers').items.find(i => i.id === 'twelve');
  assert.deepEqual(answerParts(twelve, 'en-pinyin'), [{ part: 'pinyin', text: 'shi er' }]);
  assert.deepEqual(answerParts(twelve, 'en-hanzi'), [{ part: 'hanzi', text: '十二' }]);
  assert.deepEqual(answerParts(twelve, 'en-english-pinyin-hanzi').map(p => p.part), ['english', 'pinyin', 'hanzi']);
  assert.deepEqual(answerParts(twelve, 'en-english-pinyin-hanzi').slice(1).map(p => p.text), ['shi er', '十二']);
});

test('spoken prompts: Chinese word or English meaning; 他 / 她 get the Owner-approved hint', () => {
  const people = sets.find(s => s.id === 'prep-people').items;
  assert.deepEqual({ ...spokenPrompt(people[0], 'zh-hanzi') }, { lang: 'zh', text: '他', hint: 'male' });
  assert.deepEqual({ ...spokenPrompt(people[1], 'zh-pinyin') }, { lang: 'zh', text: '她', hint: 'female' });
  assert.deepEqual({ ...spokenPrompt(people[1], 'en-hanzi') }, { lang: 'en', text: 'she', hint: '' });
  assert.deepEqual(PROMPT_HINTS, { '他': 'male', '她': 'female' });
  assert.notEqual(promptKey(people[0], 'zh-hanzi'), promptKey(people[1], 'zh-hanzi'), 'the hint makes the prompts different');
});

test('ambiguity: only prompts that sound or read the same with different written answers', () => {
  const countries = sets.find(s => s.id === 'year5-countries').items;
  assert.deepEqual(ambiguityGroups(countries, 'en-hanzi'), [], '“Australia (short)” is now distinct from “Australia”');
  const same = [item('a', '澳大利亚', 'ào dà lì yà', 'Australia'), item('b', '澳洲', 'ào zhōu', 'Australia')].map((e, i) => ({ ...e, key: `k${i}` }));
  assert.equal(ambiguityGroups(same, 'en-hanzi').length, 1);
  const homophones = [item('a', '是', 'shi', 'to be'), item('b', '十', 'shi', 'ten')].map((e, i) => ({ ...e, key: `h${i}` }));
  assert.equal(ambiguityGroups(homophones, 'zh-hanzi').length, 1, 'same sound, different characters');
  assert.equal(ambiguityGroups(homophones, 'zh-pinyin').length, 0, 'same sound, same written Pinyin: not ambiguous');
});

test('dictation order is random by default but reproducible from its seed', () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ key: `k${i}` }));
  const a = dictationOrder(items, 12345), b = dictationOrder(items, 12345), c = dictationOrder(items, 999);
  assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  assert.deepEqual([...a].sort(), items.map(i => i.key).sort(), 'every word exactly once');
  assert.notDeepEqual(a, items.map(i => i.key), 'not left in set order');
  const r = seededRandom(1); for (let i = 0; i < 100; i++) { const x = r(); assert(x >= 0 && x < 1); }
});

test('setup: year filter (OR), at most two sets, mode and writing time', () => {
  assert.deepEqual(filterSets(sets, [3]).map(s => s.id), ['year3-numbers', 'year3-numbers-ii']);
  assert.deepEqual(filterSets(sets, [0, 5]).map(s => s.id), ['prep-people', 'year5-countries']);
  assert.equal(filterSets(sets, []).length, 4);
  let sel = normaliseSelection(sets, {});
  assert.deepEqual(sel, { years: [], setIds: [], modeId: 'zh-pinyin', writeSeconds: 15 });
  sel = toggleYear(sel, 3); sel = toggleYear(sel, 5); assert.deepEqual(sel.years, [3, 5]);
  sel = toggleYear(sel, 'all'); assert.deepEqual(sel.years, []);
  for (const y of YEAR_LEVELS) sel = toggleYear(sel, y);
  assert.deepEqual(sel.years, [], 'every year ticked is the same as no filter');
  let r = toggleSet(sel, 'year3-numbers'); r = toggleSet(r.selection, 'year5-countries');
  const third = toggleSet(r.selection, 'prep-people');
  assert.equal(third.refused, true); assert.match(third.message, /up to 2/);
  assert.deepEqual(third.selection.setIds, ['year3-numbers', 'year5-countries'], 'nothing is unticked for the student');
  assert.deepEqual(toggleSet(r.selection, 'year3-numbers').selection.setIds, ['year5-countries']);
  assert.deepEqual(normaliseSelection(sets, { setIds: ['a', 'year3-numbers', 'year3-numbers', 'prep-people', 'year5-countries'], modeId: 'x', writeSeconds: 7 }),
    { years: [], setIds: ['year3-numbers', 'prep-people'], modeId: 'zh-pinyin', writeSeconds: 15 });
  // obsolete writing times from before 17 Dec (5 s) fall back to the default; offered ones are kept
  for (const [given, kept] of [[5, 15], ['5', 15], [10, 10], ['20', 20], [25, 15], [undefined, 15], ['abc', 15]])
    assert.equal(normaliseSelection(sets, { writeSeconds: given }).writeSeconds, kept, String(given));
});

test('Practice Mode menus: changing Hear keeps the written answer where it exists', () => {
  assert.equal(modeForHear('English', 'zh-hanzi'), 'en-hanzi');
  assert.equal(modeForHear('English', 'zh-pinyin-english'), 'en-english-pinyin');
  assert.equal(modeForHear('English', 'zh-hanzi-english'), 'en-english-hanzi');
  assert.equal(modeForHear('Chinese', 'en-hanzi'), 'zh-hanzi');
  assert.equal(modeForHear('Chinese', 'en-english-hanzi'), 'zh-hanzi-english');
  assert.equal(modeForHear('Chinese', 'en-english-pinyin-hanzi'), 'zh-pinyin-english');
  assert.equal(modeForHear('Chinese', 'zh-hanzi-english'), 'zh-hanzi-english');
  assert.equal(modeForHear('English', 'zh-english'), 'en-pinyin', 'English only is not available after hearing English');
  assert.equal(normaliseSelection(sets, { modeId: 'zh-english' }).modeId, 'zh-english');
  assert.equal(normaliseSelection(sets, { modeId: 'en-english' }).modeId, 'zh-pinyin', 'an unknown mode opens with the default');
});

test('setup view: readiness, counts per mode, estimate and the start payload', () => {
  const empty = setupView(sets, {});
  assert.equal(empty.ready, false); assert.equal(empty.start, null); assert.match(empty.message, /one or two/);
  const v = setupView(sets, { setIds: ['year3-numbers', 'year3-numbers-ii'], modeId: 'zh-pinyin-english', writeSeconds: 15 });
  assert.equal(v.ready, true);
  assert.deepEqual(v.start, { setIds: ['year3-numbers', 'year3-numbers-ii'], modeId: 'zh-pinyin-english', writeSeconds: 15 });
  assert.equal(v.duplicates, 1);
  assert.deepEqual(v.modes.map(m => m.usable), [6, 7, 6, 5, 6, 5, 6, 5, 6, 5]);
  assert.equal(v.modes.find(m => m.selected).modeId, 'zh-pinyin-english');
  const hidden = setupView(sets, { setIds: ['year5-countries'], years: [3] });
  assert.deepEqual(hidden.hiddenSelected.map(s => s.id), ['year5-countries'], 'a chosen set stays chosen when filtered out');
  assert.equal(estimate(20, 10).minutes, 6); assert.equal(estimate(20, 10).withinLimit, true);
  assert.equal(estimate(60, 15).withinLimit, false);
});

test('setup URL round trip', () => {
  const sel = { setIds: ['a', 'b'], modeId: 'en-hanzi', writeSeconds: 20, years: [0, 6] };
  assert.equal(String(selectionToParams(sel)), 'set=a%2Cb&mode=en-hanzi&write=20&years=0%2C6');
  const back = selectionFromParams(selectionToParams(sel));
  assert.deepEqual({ ...back, writeSeconds: Number(back.writeSeconds) }, sel);
});

test('reuse, not duplication: shared modules imported unchanged; one Production runtime; no writes', () => {
  const app = fs.readFileSync(new URL('../tools/dictation/app.mjs', import.meta.url), 'utf8');
  const boot = fs.readFileSync(new URL('../tools/dictation/bootstrap.mjs', import.meta.url), 'utf8');
  for (const path of ['../listening-core/shared/js/vocabulary-store.js', '../listening-core/library.mjs', '../listening-core/audio-player.mjs',
    '../listening-core/shared/js/audio.js', '../bingo-board/listen-guard.mjs']) assert(app.includes(`'${path}'`), path);
  assert(boot.includes('../listening-core/shared/solo-runtime-config.mjs'));
  assert(!/vocabulary-games-core\/(shared|library)/.test(app + boot), 'a second Firebase runtime would clash');
  assert(!/saveSet|deleteSet|uploadTeacherVoice|setDoc|addDoc|localStorage\.setItem/.test(app), 'read-only');
  assert(app.includes("'tmr-dictation-listen-break-until'"));
});
