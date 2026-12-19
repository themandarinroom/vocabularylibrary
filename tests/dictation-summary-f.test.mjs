// Dictation v0.1, Phase F: the Learning Summary's content, layout and privacy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSession, reduce } from '../tools/dictation/model/session.mjs';
import { buildSummary, summaryRows, summaryLine, roundsCompleted, learningNotes, SUMMARY_GROUPS } from '../tools/dictation/model/summary.mjs';
import { drawSummaryCard, layoutGroups, CONTENT_BOX } from '../tools/dictation/summary-card.mjs';
import { CARD, FORMATS } from '../tools/learning-record-export/card.mjs';
import { recordFileName } from '../tools/learning-record-export/export.mjs';
import { MODES, MODE_ORDER } from '../tools/dictation/model/modes.mjs';

const T0 = new Date(2026, 11, 19, 10, 0, 0).getTime();
const SETS = [{ id: 'x', title: 'Countries I' }, { id: 'y', title: 'A Rather Long Vocabulary Set Title About Wild Animals II' }];
const entry = i => ({ key: `k${i}`, chinese: ['太阳', '绿色', '我两岁。', '金丝猴'][i % 4], pinyin: ['tài yáng', 'lǜ sè', 'wǒ liǎng suì', 'jīn sī hóu'][i % 4], english: ['sun', 'green', 'I am two years old.', 'golden snub-nosed monkey'][i % 4] });
const itemsOf = n => new Map(Array.from({ length: n }, (_, i) => [`k${i}`, entry(i)]));
const run = (s, ...actions) => actions.reduce(reduce, s);
const start = (n = 6, modeId = 'zh-pinyin', setIds = ['x']) => createSession({ config: { setIds, modeId, writeSeconds: 15 }, order: [...itemsOf(n).keys()], seed: 3, now: T0 });
const judge = (s, gotIt) => run(s, { type: 'choose', key: s.review.queue[s.review.index] }, { type: 'toWrite' }, { type: 'readyToCheck' }, { type: 'selfAssess', gotIt, now: T0 + 400000 });
// k0, k1 right at once; k2 improved; k3 still needs practice; k4 skipped (not assessed); k5 right at once.
function mixed() {
  let s = start();
  for (const i of [0, 1, 2, 3, 5]) s = reduce(s, { type: 'dictated', key: `k${i}` });
  s = run(s, { type: 'dictationDone' }, { type: 'showAnswers' });
  for (const i of [0, 1, 5]) s = reduce(s, { type: 'tick', key: `k${i}`, part: 'pinyin', on: true });
  s = run(s, { type: 'confirmChecks', now: T0 + 300000 }, { type: 'startRound' });
  return judge(judge(s, true), false);
}
const finish = s => reduce(s, { type: 'finishEarly', now: T0 + 272000 });
const summaryOf = (s, n = 6, student) => buildSummary({ session: s, items: itemsOf(n), sets: SETS, student });

test('content: four states, counts, time, rounds and mode', () => {
  const s = summaryOf(finish(mixed()), 6, { firstName: '  Mia ', className: '5B' });
  assert.deepEqual(s.counts, { selected: 6, assessed: 5, firstAttempt: 3, improved: 1, needsPractice: 1, notAssessed: 1 });
  assert.deepEqual(s.groups.map(g => [g.id, g.words.length]), [['needs-practice', 1], ['improved', 1], ['first-attempt', 3], ['not-assessed', 1]]);
  assert.deepEqual(Object.fromEntries(summaryRows(s, 'D')), { Name: 'Mia', Class: '5B', Date: 'D', Vocabulary: 'Countries I', Mode: 'Listen in Chinese · write Pinyin',
    'Time spent': '4 min 32 sec', Words: '5 of 6 assessed', 'First try': '3 of 5 correct', Review: '1 round completed' });
  assert.equal(summaryLine(s), '3 correct on first attempt · 1 improved through review · 1 still needs practice · 1 not assessed.');
  assert.equal(recordFileName(s), 'dictation-2026-12-19-mia.png');
  const words = JSON.stringify(s.groups); assert(words.includes('lü se')); assert(!/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(words));
});

test('every way of ending makes a summary, even with nothing assessed, and none claims completion', () => {
  const none = summaryOf(reduce(start(), { type: 'deadline' }));
  assert.equal(none.timeSpent, '15 min 0 sec'); assert.deepEqual(none.groups.map(g => g.id), ['not-assessed']);
  assert.equal(Object.fromEntries(summaryRows(none, 'D'))['First try'], 'Not assessed'); assert.match(summaryLine(none), /not checked any answers yet/);
  let all = run(start(1), { type: 'dictated', key: 'k0' }, { type: 'dictationDone' }, { type: 'showAnswers' }, { type: 'tick', key: 'k0', part: 'pinyin', on: true }, { type: 'confirmChecks', now: T0 + 60000 });
  assert.equal(all.clock.endReason, 'mastered');
  for (const s of [none, summaryOf(all, 1), summaryOf(finish(mixed()))]) { assert.match(s.statement, /self-assessment/); assert(!/completed ✓|mastered|✓/i.test(JSON.stringify(s))); }
  assert.throws(() => summaryOf(mixed()), /finished session/);
});

test('rounds: only rounds in which every word was checked are counted', () => {
  let s = mixed(); assert.equal(roundsCompleted(s), 1); assert.equal(roundsCompleted(start()), 0);
  s = reduce(s, { type: 'startRound' }); assert.equal(roundsCompleted(s), 1, 'round 2 has only begun');
  assert.equal(roundsCompleted(finish(s)), 1); assert.equal(roundsCompleted(judge(s, true)), 2);
});

// Approximate text widths: characters one em, Latin about half an em.
const width = (text, style) => { const px = Number(style.match(/([\d.]+)px/)[1]); return [...text].reduce((w, c) => w + (/[\u2e80-\uffef]/.test(c) ? 1 : 0.56), 0) * px; };
const group = (id, n, at = 0) => ({ ...SUMMARY_GROUPS.find(g => g.id === id), words: Array.from({ length: n }, (_, i) => { const e = entry(i + at); return { hanzi: e.chinese, pinyin: e.pinyin, english: e.english }; }) });

test('layout: every size of list stays inside its box, nothing overlaps, and needs-practice words are always in full', () => {
  for (const sizes of [[1, 0, 0, 0], [0, 0, 12, 0], [3, 4, 5, 2], [10, 10, 10, 10], [2, 3, 60, 10], [40, 0, 40, 0], [5, 30, 60, 60]]) {
    const groups = SUMMARY_GROUPS.map((g, i) => group(g.id, sizes[i])).filter(g => g.words.length), layout = layoutGroups(groups, CONTENT_BOX, width), label = sizes.join();
    assert(layout.bottom <= CONTENT_BOX.y + CONTENT_BOX.h + 0.01, label);
    layout.groups.forEach((g, i) => { if (i) assert(g.top >= layout.groups[i - 1].bottom, label); });
    for (const g of layout.groups) {
      for (const c of g.cells) { assert(c.x >= CONTENT_BOX.x && c.x + c.w <= CONTENT_BOX.x + CONTENT_BOX.w + 0.01, `${label} ${c.text}`); assert(c.y > g.top && c.y < g.bottom, label); }
      if (g.id === 'needs-practice') assert.equal(g.hidden, 0, label);
    }
    if (sizes.reduce((a, b) => a + b) <= 40) assert.equal(layout.groups.reduce((n, g) => n + g.hidden, 0), 0, `${label}: ordinary lists are shown in full`);
  }
});

test('card: all ten modes fit on A5 and A6 with two long set titles; the details never reach the footer', () => {
  const texts = []; let transform;
  const ctx = { save() {}, restore() {}, setTransform: (...t) => { transform = t; }, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, drawImage() {},
    font: '', measureText(t) { return { width: width(t, this.font) }; }, fillText: t => texts.push(t) };
  for (const modeId of MODE_ORDER) for (const format of Object.values(FORMATS)) {
    texts.length = 0;
    const s = buildSummary({ session: reduce(start(20, modeId, ['x', 'y']), { type: 'deadline' }), items: itemsOf(20), sets: SETS, student: { firstName: 'M'.repeat(12), className: '5B' } });
    const drawn = drawSummaryCard(ctx, s, { format });
    assert.equal(transform[0], format.width / CARD.width); assert(drawn.detailsBottom <= CARD.height - CARD.margin - 40 - 44 - (s.notes.length ? 34 : 0), `${modeId} ${drawn.detailsBottom}`);
    for (const t of ['Learning Summary', 'Learning intention', 'Success criteria', s.note, 'Not assessed (20)', ...s.notes]) assert(texts.includes(t), `${modeId}: ${t}`);
    assert(!texts.some(t => /Completed ✓|Matches/.test(t)));
  }
});

test('notes: every marked word has its note, in order, and only marked words have one (Owner, 19 Dec)', () => {
  const notes = id => learningNotes(MODES[id].learningIntention), py = 'Romanised pronunciation', hz = 'Chinese characters';
  assert.equal(MODES['en-english-pinyin-hanzi'].learningIntention, 'I am learning to recall Mandarin words in both Pinyin* and Hanzi** from their English meaning.');
  assert.equal(MODES['en-english-pinyin-hanzi'].successCriteria, 'I can listen to an English word and write the English word, the Pinyin and the Hanzi, then check my own answers.');
  assert.deepEqual(notes('en-english-pinyin-hanzi'), [`*${py}`, `**${hz}`]); assert.deepEqual(notes('zh-pinyin'), [`*${py}`]); assert.deepEqual(notes('zh-hanzi'), [`*${hz}`]); assert.deepEqual(notes('zh-english'), []);
  for (const id of MODE_ORDER) { assert.equal(notes(id).length, (MODES[id].learningIntention.match(/Pinyin|Hanzi/g) || []).length, id); assert(!/\*|Chinese characters/.test(MODES[id].successCriteria), id); }
});

test('privacy: the name and class never reach the session, storage, an address or a request', () => {
  const read = f => fs.readFileSync(new URL(`../tools/dictation/${f}`, import.meta.url), 'utf8');
  for (const file of ['summary-panel.mjs', 'summary-card.mjs', 'model/summary.mjs']) assert(!/localStorage|sessionStorage|fetch\(|XMLHttpRequest|sendBeacon|firebase|document\.cookie|location\.|console\./i.test(read(file).replace(/^\s*\/\/.*$/gm, '')), file);
  const app = read('app.mjs'); assert(!/sp-name|sp-class/.test(app), 'the page itself never reads them'); assert(app.includes('summaryPanel?.close(); summaryPanel = null;'));
  const session = finish(mixed()), before = JSON.stringify(session); summaryOf(session, 6, { firstName: 'Mia', className: '5B' }); assert.equal(JSON.stringify(session), before);
});

test('focus: the name and class fields show one thin edge, never a ring around the label too (Owner, 19 Dec)', () => {
  const css = fs.readFileSync(new URL('../tools/dictation/styles.css', import.meta.url), 'utf8');
  assert(css.includes('label.cp-field:has(input:focus-visible){outline:none}'));
  assert.match(css, /\.cp-field input:focus,[^{]*\{outline:2px solid #17685a/);
  assert(css.includes('label:has(input:focus-visible) input{outline:none}'), 'choices: the label has the ring, so the input has none');
});

test('page footer: maker, copyright and version, in the same format as the other listening activities', () => {
  const footer = tool => fs.readFileSync(new URL(`../tools/${tool}/index.html`, import.meta.url), 'utf8').match(/<footer class="site-footer">.*<\/footer>/)[0];
  const shape = html => html.replace(/<span>[^<]* v[\d.]+ · \w+ \d{4}<\/span>/, '<span>VERSION</span>');
  assert.equal(shape(footer('dictation')), shape(footer('great-wall')));
  assert(footer('dictation').includes('<span>Dictation v0.1 · Dec 2026</span>'));
});
