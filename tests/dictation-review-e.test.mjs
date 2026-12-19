// Dictation v0.1, Phase E: Review Practice and Focus Practice.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSession, reduce, finalState, unresolvedKeys, improvedKeys, isExpired } from '../tools/dictation/model/session.mjs';
import { saveSession, loadSession } from '../tools/dictation/model/persist.mjs';
import { reviewChoices, choiceParts, MAX_CHOICES } from '../tools/dictation/model/review.mjs';
import { MODE_ORDER, MODES } from '../tools/dictation/model/modes.mjs';
import { answerParts, promptKey } from '../tools/dictation/model/pool.mjs';

const T0 = 1000, LIMIT = 15 * 60 * 1000, ORDER = ['a', 'b', 'c', 'd'];
const run = (s, ...actions) => actions.reduce(reduce, s);
// a is right at once; b and c need practice; d was never heard unless `all`.
function offered({ all = true, right = ['a', 'd'] } = {}) {
  let s = createSession({ config: { setIds: ['x'], modeId: 'zh-pinyin', writeSeconds: 15 }, order: ORDER, seed: 7, now: T0 });
  for (const key of all ? ORDER : ['a', 'b', 'c']) s = reduce(s, { type: 'dictated', key });
  s = run(s, { type: 'dictationDone' }, { type: 'showAnswers' });
  for (const key of right) if (all || key !== 'd') s = reduce(s, { type: 'tick', key, part: 'pinyin', on: true });
  return reduce(s, { type: 'confirmChecks', now: T0 + 1000 });
}
const word = (s, gotIt, now = T0 + 2000) => run(s, { type: 'choose', key: s.review.queue[s.review.index] }, { type: 'toWrite' }, { type: 'readyToCheck' }, { type: 'selfAssess', gotIt, now });

test('one word: choose with free retries, then write, then check, and no step can be skipped', () => {
  let s = reduce(offered(), { type: 'startRound' });
  assert.equal(s.phase, 'reviewing'); assert.deepEqual(s.review, { round: 1, queue: ['b', 'c'], index: 0, step: 'choose', wrong: [], chosen: false });
  for (const type of ['toWrite', 'readyToCheck', 'selfAssess', 'startRound', 'changeTicks', 'confirmChecks']) assert.equal(reduce(s, { type, gotIt: true, now: T0 }), s, type);
  s = run(s, { type: 'choose', key: 'a' }, { type: 'choose', key: 'a' }, { type: 'choose', key: 'd' });
  assert.deepEqual(s.review.wrong, ['a', 'd']); assert.deepEqual(s.items.b.review, [], 'wrong choices leave no record');
  s = reduce(s, { type: 'choose', key: 'b' }); assert.equal(s.review.chosen, true);
  assert.equal(reduce(s, { type: 'choose', key: 'c' }), s);
  s = reduce(s, { type: 'toWrite' }); assert.equal(s.review.step, 'write');
  s = reduce(s, { type: 'readyToCheck' }); assert.equal(s.review.step, 'check');
  s = reduce(s, { type: 'selfAssess', gotIt: true, now: T0 });
  assert.deepEqual([s.review.index, s.review.step, s.review.wrong, s.review.chosen], [1, 'choose', [], false]);
});

test('rounds narrow to the unresolved words until none are left; first results never change', () => {
  let s = offered(); const initial = Object.fromEntries(ORDER.map(k => [k, s.items[k].initial]));
  s = word(word(reduce(s, { type: 'startRound' }), true), false);
  assert.equal(s.phase, 'round-end'); assert.deepEqual(unresolvedKeys(s), ['c']); assert.deepEqual(improvedKeys(s), ['b']);
  s = reduce(s, { type: 'startRound' }); assert.equal(s.review.round, 2); assert.deepEqual(s.review.queue, ['c'], 'a pool of one word');
  s = word(s, false); assert.equal(s.phase, 'round-end');
  s = word(reduce(s, { type: 'startRound' }), true, T0 + 9000);
  assert.equal(s.phase, 'ended'); assert.equal(s.clock.endReason, 'mastered'); assert.equal(s.clock.endedAt, T0 + 9000);
  assert.deepEqual(s.items.c.review, [{ round: 1, result: 'not-yet' }, { round: 2, result: 'not-yet' }, { round: 3, result: 'got-it' }]);
  for (const k of ORDER) assert.deepEqual(s.items[k].initial, initial[k]);
  assert.deepEqual(ORDER.map(k => finalState(s.items[k])), ['first-attempt', 'improved', 'improved', 'first-attempt']);
});

test('practice never hides a word that was not assessed', () => {
  let s = reduce(offered({ all: false }), { type: 'startRound' }); s = word(word(s, true), true);
  assert.equal(s.clock.endReason, 'checked'); assert.equal(finalState(s.items.d), 'not-assessed');
});

test('time up or finishing early during practice keeps every result so far', () => {
  const s = run(word(reduce(offered(), { type: 'startRound' }), true), { type: 'choose', key: 'c' }, { type: 'toWrite' });
  for (const action of [{ type: 'deadline' }, { type: 'finishEarly', now: T0 + 5000 }]) {
    const end = reduce(s, action);
    assert.equal(end.phase, 'ended'); assert.deepEqual(improvedKeys(end), ['b']); assert.deepEqual(unresolvedKeys(end), ['c']);
    for (const type of ['choose', 'toWrite', 'readyToCheck', 'selfAssess', 'startRound']) assert.equal(reduce(end, { type, key: 'c', gotIt: true, now: T0 }), end);
  }
  const roundEnd = word(word(reduce(offered(), { type: 'startRound' }), true), false);
  assert.equal(roundEnd.phase, 'round-end');
  const late = reduce(roundEnd, { type: 'deadline' });
  assert.equal(late.clock.endReason, 'deadline'); assert.deepEqual(unresolvedKeys(late), ['c']);
});

test('a refresh during practice returns to the same word, step and wrong choices, with no extra time', () => {
  const store = new Map(), storage = { get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v), remove: k => store.delete(k) };
  const s = run(offered(), { type: 'startRound' }, { type: 'choose', key: 'd' });
  saveSession(s, storage); const back = loadSession(storage, { now: T0 + 5000 });
  assert.deepEqual(back.review, s.review); assert.equal(back.clock.deadlineAt, T0 + LIMIT); assert(isExpired(back, T0 + LIMIT));
});

const w = (key, chinese, pinyin, english) => ({ key, chinese, pinyin, english });
const POOL = [w('ri', '日', 'rì', 'sun'), w('ty', '太阳', 'tài yáng', 'sun'), w('shi1', '是', 'shì', 'to be'), w('shi2', '十', 'shí', 'ten'),
  w('ta1', '他', 'tā', 'he'), w('ta2', '她', 'tā', 'she'), w('hello', '你好', 'nǐ hǎo', 'hello; hi'), w('hi', '您好', 'nín hǎo', 'hi'), w('g', '绿色', 'lǜ sè', 'green')];
const texts = choice => choice.parts.map(p => p.text.toLowerCase()).join('|');

test('choices: four, all different to look at, exactly one right, the same after a refresh', () => {
  for (const modeId of MODE_ORDER) for (const target of POOL) for (let seed = 0; seed < 12; seed++) {
    const at = { modeId, seed, round: 1 }, choices = reviewChoices(POOL, target.key, at), label = `${modeId} ${target.key} ${seed}`;
    assert.equal(choices.length, MAX_CHOICES, label);
    assert.equal(new Set(choices.map(texts)).size, choices.length, label);
    assert.equal(choices.filter(c => c.key === target.key).length, 1, label);
    for (const c of choices) if (c.key !== target.key) assert.notEqual(promptKey(POOL.find(p => p.key === c.key), modeId), promptKey(target, modeId), label);
    assert.deepEqual(reviewChoices(POOL, target.key, at), choices, label);
  }
});

test('a word that would also be right is never offered as a wrong choice', () => {
  for (let seed = 0; seed < 60; seed++) for (const round of [1, 2]) {
    const keys = (target, modeId) => reviewChoices(POOL, target, { modeId, seed, round }).map(c => c.key);
    assert(!keys('ri', 'en-hanzi').includes('ty')); assert(!keys('hello', 'en-pinyin').includes('hi')); assert(!keys('hi', 'zh-english').includes('hello'));
    assert(!keys('shi1', 'zh-pinyin').includes('shi2'), 'both are written shi');
  }
});

test('after hearing English the choices do not show the English', () => {
  for (const modeId of MODE_ORDER) for (const item of POOL) {
    const parts = choiceParts(item, modeId).map(p => p.part);
    assert(parts.length >= 1); if (MODES[modeId].prompt === 'en') assert(!parts.includes('english')); else assert.equal(parts.length, answerParts(item, modeId).length);
  }
});

test('a small dictation: fewer choices, and with nothing to choose from the student goes straight to writing', () => {
  const at = { modeId: 'zh-pinyin', seed: 1, round: 1 };
  assert.equal(reviewChoices(POOL.slice(0, 3), 'ri', at).length, 3); assert.equal(reviewChoices(POOL.slice(0, 2), 'ri', at).length, 2);
  assert.equal(reviewChoices(POOL.slice(0, 1), 'ri', at).length, 1); assert.equal(reviewChoices(POOL.slice(2, 4), 'shi1', at).length, 1);
  assert.equal(reduce(reduce(offered(), { type: 'startRound' }), { type: 'toWrite', noChoices: true }).review.step, 'write');
});

test('page: automatic readings are not counted by the Listening Break, and answers stay hidden while writing', () => {
  const app = fs.readFileSync(new URL('../tools/dictation/app.mjs', import.meta.url), 'utf8');
  const part = (from, to) => app.slice(app.indexOf(from), app.indexOf(to));
  assert(!/guard\.tap/.test(part('async function playReview', 'function stopReviewAudio')));
  assert(/guard\.tap/.test(part('function listenAgain', 'function startRound')));
  assert(app.includes("else $('review-choices').innerHTML = '';")); assert(app.includes("} else $('review-answer').innerHTML = '';"));
  assert(!/score|points|leaderboard/i.test(part('// ---------- Review Practice', 'function showFinished')));
});
