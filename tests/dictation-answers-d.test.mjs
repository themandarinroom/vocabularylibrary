// Dictation v0.1, Phase D: answer reveal and the student's own checking.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSession, reduce, initialCounts, unresolvedKeys, answerKeys, isExpired } from '../tools/dictation/model/session.mjs';
import { saveSession, loadSession } from '../tools/dictation/model/persist.mjs';
import { answerCards } from '../tools/dictation/model/answers.mjs';
import { MODE_ORDER, MODES } from '../tools/dictation/model/modes.mjs';

const T0 = 1000, LIMIT = 15 * 60 * 1000;
// Words a, b, c were heard in full; d was skipped with Next before its writing time.
function atReveal(modeId = 'zh-pinyin', heard = ['a', 'b', 'c']) {
  let s = createSession({ config: { setIds: ['x'], modeId, writeSeconds: 15 }, order: ['a', 'b', 'c', 'd'], seed: 1, now: T0 });
  for (const key of heard) s = reduce(s, { type: 'dictated', key });
  return reduce(s, { type: 'dictationDone' });
}
const tick = (s, key, part, on = true) => reduce(s, { type: 'tick', key, part, on });
const statuses = s => s.order.map(key => s.items[key].initial.status);

test('answers open only after the dictation, and ticks are provisional until confirmed', () => {
  const dictating = createSession({ config: { setIds: ['x'], modeId: 'zh-pinyin', writeSeconds: 15 }, order: ['a'], seed: 1, now: T0 });
  assert.equal(reduce(dictating, { type: 'showAnswers' }), dictating, 'never during dictation');
  assert.equal(tick(atReveal(), 'a', 'pinyin').items.a.initial.parts.pinyin, undefined, 'no ticking before Show Answers');
  let s = reduce(atReveal(), { type: 'showAnswers' }); assert.equal(s.phase, 'checking');
  s = tick(s, 'a', 'pinyin'); s = tick(s, 'b', 'pinyin'); s = tick(s, 'b', 'pinyin', false);
  assert.equal(tick(s, 'a', 'english'), s, 'a part that this mode does not ask for is ignored');
  assert.deepEqual(statuses(s), ['unassessed', 'unassessed', 'unassessed', 'unassessed']);
  s = reduce(s, { type: 'confirmChecks', now: T0 + 5000 });
  assert.equal(s.phase, 'review-offer');
  assert.deepEqual(statuses(s), ['correct', 'incorrect', 'incorrect', 'unassessed'], 'a skipped, unticked word is not assessed, never wrong');
  assert.deepEqual(unresolvedKeys(s), ['b', 'c']);
  assert.equal(s.clock.deadlineAt, T0 + LIMIT, 'checking never moves the deadline');
});

test('a skipped word the student ticks is correct', () => {
  let s = reduce(atReveal(), { type: 'showAnswers' });
  for (const key of ['a', 'b', 'c', 'd']) s = tick(s, key, 'pinyin');
  s = reduce(s, { type: 'confirmChecks', now: T0 + 5000 });
  assert.deepEqual(initialCounts(s), { correct: 4, incorrect: 0, unassessed: 0 });
  assert.equal(s.phase, 'ended'); assert.equal(s.clock.endReason, 'mastered'); assert.equal(s.clock.endedAt, T0 + 5000);
});

test('every part must be ticked: two-part and three-part modes', () => {
  let s = reduce(atReveal('zh-pinyin-english'), { type: 'showAnswers' });
  s = tick(tick(tick(s, 'a', 'pinyin'), 'a', 'english'), 'b', 'pinyin');
  s = reduce(s, { type: 'confirmChecks', now: T0 + 1 });
  assert.deepEqual(statuses(s), ['correct', 'incorrect', 'incorrect', 'unassessed']);
  assert.deepEqual(s.items.b.initial.parts, { pinyin: true, english: false }, 'each part keeps its own result');
  let t = reduce(atReveal('en-english-pinyin-hanzi'), { type: 'showAnswers' });
  for (const part of ['english', 'pinyin', 'hanzi']) t = tick(t, 'a', part);
  t = tick(tick(t, 'b', 'english'), 'b', 'pinyin');
  assert.deepEqual(statuses(reduce(t, { type: 'confirmChecks', now: T0 + 1 })).slice(0, 2), ['correct', 'incorrect']);
});

test('nothing to review but some words not assessed: the session ends without claiming every word', () => {
  let s = reduce(atReveal(), { type: 'showAnswers' });
  for (const key of ['a', 'b', 'c']) s = tick(s, key, 'pinyin');
  s = reduce(s, { type: 'confirmChecks', now: T0 + 9 });
  assert.equal(s.phase, 'ended'); assert.equal(s.clock.endReason, 'checked');
});

test('time up or finishing early while checking: ticked words count, the rest stay not assessed', () => {
  let s = reduce(atReveal('zh-pinyin-english'), { type: 'showAnswers' });
  s = tick(tick(tick(s, 'a', 'pinyin'), 'a', 'english'), 'b', 'pinyin');
  for (const action of [{ type: 'deadline' }, { type: 'finishEarly', now: T0 + 50 }])
    assert.deepEqual(statuses(reduce(s, action)), ['correct', 'unassessed', 'unassessed', 'unassessed']);
  const ended = reduce(s, { type: 'deadline' });
  assert.equal(reduce(ended, { type: 'confirmChecks', now: T0 + 60 }), ended); assert.equal(tick(ended, 'c', 'pinyin'), ended);
  const offered = reduce(s, { type: 'confirmChecks', now: T0 + 60 });
  assert.deepEqual(statuses(reduce(offered, { type: 'deadline' })), statuses(offered), 'confirmed results survive the deadline');
});

test('Finish early while dictating: the words already heard go on to answer checking', () => {
  let s = createSession({ config: { setIds: ['x'], modeId: 'zh-pinyin', writeSeconds: 15 }, order: ['a', 'b', 'c', 'd', 'e'], seed: 1, now: T0 });
  assert.equal(reduce(s, { type: 'stopDictation' }), s, 'nothing heard yet: there is nothing to check');
  s = reduce(reduce(s, { type: 'dictated', key: 'a' }), { type: 'cursor', index: 1 }); // b is passed with Next
  s = reduce(reduce(s, { type: 'cursor', index: 2 }), { type: 'dictated', key: 'c' });
  s = reduce(reduce(s, { type: 'cursor', index: 3 }), { type: 'stopDictation' }); // d was only starting
  assert.equal(s.phase, 'reveal-ready'); assert.deepEqual(answerKeys(s), ['a', 'b', 'c']);
  assert.equal(s.clock.endedAt, null); assert.equal(s.clock.deadlineAt, T0 + LIMIT);
  s = reduce(s, { type: 'showAnswers' }); assert.deepEqual(answerKeys(s), ['a', 'b', 'c']);
  const done = reduce(tick(tick(s, 'a', 'pinyin'), 'c', 'pinyin'), { type: 'confirmChecks', now: T0 + 5 });
  assert.equal(done.clock.endReason, 'checked'); assert.deepEqual(statuses(done), ['correct', 'unassessed', 'correct', 'unassessed', 'unassessed']);
  assert.deepEqual(unresolvedKeys(reduce(tick(s, 'a', 'pinyin'), { type: 'confirmChecks', now: T0 + 5 })), ['c']);
  assert.deepEqual(answerKeys(atReveal()), ['a', 'b', 'c', 'd'], 'after a complete dictation every word is shown');
});

test('Change my ticks returns to the same ticks, only before review', () => {
  let s = reduce(atReveal('zh-pinyin-english'), { type: 'showAnswers' });
  s = tick(s, 'b', 'pinyin'); const before = s;
  s = reduce(reduce(s, { type: 'confirmChecks', now: T0 + 1 }), { type: 'changeTicks' });
  assert.deepEqual(s, before);
  const ended = reduce(s, { type: 'deadline' }); assert.equal(reduce(ended, { type: 'changeTicks' }), ended);
});

test('a refresh while checking keeps the ticks and the deadline', () => {
  const store = new Map(), storage = { get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v), remove: k => store.delete(k) };
  const s = tick(reduce(atReveal(), { type: 'showAnswers' }), 'a', 'pinyin');
  saveSession(s, storage);
  const back = loadSession(storage, { now: T0 + 60000 });
  assert.equal(back.phase, 'checking'); assert.deepEqual(back.items.a.initial.parts, { pinyin: true });
  assert.equal(back.clock.deadlineAt, T0 + LIMIT); assert.equal(isExpired(back, T0 + LIMIT), true);
});

const item = (key, chinese, pinyin, english) => ({ key, chinese, pinyin, english });
const words = [item('a', '日', 'rì', 'sun'), item('b', '绿色', 'lǜ sè', 'green'), item('c', '太阳', 'tài yáng', 'sun')];
test('answer cards: dictation order, the mode\'s parts, no tone marks, ü kept, other fields as context', () => {
  const cards = answerCards(words, 'zh-pinyin');
  assert.deepEqual(cards.map(c => [c.number, c.key]), [[1, 'a'], [2, 'b'], [3, 'c']]);
  assert.deepEqual(cards[1].parts, [{ part: 'pinyin', text: 'lü se', label: 'Pinyin' }]);
  assert.deepEqual(cards[1].context, [{ field: 'hanzi', text: '绿色' }, { field: 'english', text: 'green' }]);
  for (const id of MODE_ORDER) for (const card of answerCards(words, id)) {
    assert.deepEqual(card.parts.map(p => p.part), [...MODES[id].parts]);
    assert.equal(card.parts.length + card.context.length, 3, 'each field is shown exactly once');
    assert(!/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(JSON.stringify(card)));
  }
});

test('Also correct: only for words with the same prompt and a different answer', () => {
  assert.deepEqual(answerCards(words, 'en-pinyin').map(c => c.also), [['tai yang'], [], ['ri']]);
  assert.deepEqual(answerCards(words, 'en-hanzi').map(c => c.also), [['太阳'], [], ['日']]);
  assert.deepEqual(answerCards(words, 'zh-pinyin').map(c => c.also), [[], [], []]);
});

test('page: answers are rendered only by Show Answers; the clock runs on while checking', () => {
  const app = fs.readFileSync(new URL('../tools/dictation/app.mjs', import.meta.url), 'utf8');
  const uses = app.split('\n').filter(line => /answerCards\(/.test(line));
  assert.equal(uses.length, 2, 'Show Answers, and the check step of practice');
  assert(app.includes("if (step === 'check') {\n    const card = answerCards("), 'practice shows the answer only at its check step');
  const dictation = app.slice(app.indexOf('function renderStep('), app.indexOf('function openReady('));
  assert(!/answerCards|answerParts|displayPinyin|displayHanzi|displayEnglish/.test(dictation), 'nothing on the dictation screen can show an answer');
  assert(app.includes("show('answers'); startClock();"));
  assert(app.includes("if (isExpired(session, Date.now())) commit({ type: 'deadline' });"), 'a reload after the deadline ends any phase');
});
