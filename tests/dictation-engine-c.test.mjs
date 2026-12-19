// Dictation v0.1, Phase C: playback sequencer, global session clock, session record, refresh persistence, voices.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSequencer, REPETITIONS, TIMING } from '../tools/dictation/model/sequencer.mjs';
import { deadlineFrom, remainingMs, clockState, formatClock, timeSpentMs, WARNING_MS } from '../tools/dictation/model/clock.mjs';
import { createSession, reduce, dictatedCount, isExpired } from '../tools/dictation/model/session.mjs';
import { saveSession, loadSession, clearSession, SESSION_KEY } from '../tools/dictation/model/persist.mjs';
import { SESSION_MS } from '../tools/dictation/model/modes.mjs';
import { chooseEnglishVoice, speechRate, teacherRate, SLOW_FACTOR } from '../tools/dictation/audio/voices.mjs';
import { silentWavUrl } from '../tools/dictation/audio/dictation-player.mjs';

// ---- A fake clock and scheduler ----
function fakeTime() {
  let t = 0, seq = 0; const jobs = [];
  return {
    now: () => t,
    schedule: (fn, ms) => { const id = ++seq; jobs.push({ id, at: t + ms, fn }); return id; },
    unschedule: id => { const i = jobs.findIndex(j => j.id === id); if (i >= 0) jobs.splice(i, 1); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        await flush();
        jobs.sort((a, b) => a.at - b.at || a.id - b.id);
        if (!jobs.length || jobs[0].at > end) break;
        const job = jobs.shift(); t = job.at; job.fn();
      }
      t = end; await flush();
    },
    pending: () => jobs.length
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

// A fake audio player: each playback "lasts" 800 ms unless told otherwise.
function fakeAudio(time, { results = {}, durationMs = 800 } = {}) {
  const calls = []; let cancelled = 0, live = null;
  return {
    calls, get cancelled() { return cancelled; },
    play(index, rep) {
      calls.push(`${index}:${rep.id}`);
      const result = results[`${index}:${rep.id}`] || 'ended';
      return new Promise(resolve => {
        live = resolve;
        time.schedule(() => { if (live === resolve) { live = null; resolve(result); } }, durationMs);
      });
    },
    cancelAudio() { cancelled++; if (live) { const r = live; live = null; r('cancelled'); } }
  };
}
function setup({ count = 3, writeMs = 10000, results, durationMs } = {}) {
  const time = fakeTime(), audio = fakeAudio(time, { results, durationMs }), events = [], states = [];
  const seq = createSequencer({ count, writeMs, play: audio.play, cancelAudio: audio.cancelAudio, timing: TIMING,
    schedule: time.schedule, unschedule: time.unschedule, now: time.now,
    onChange: s => states.push(s), onDictated: i => events.push(`dictated:${i}`), onWord: i => events.push(`word:${i}`), onFinished: () => events.push('finished') });
  return { time, audio, events, states, seq };
}

test('each word: normal → slow → normal, then writing; countdown starts only after the third playback', async () => {
  const { time, audio, events, seq } = setup({ count: 2 });
  assert.deepEqual(REPETITIONS.map(r => r.speed), ['normal', 'slow', 'normal']);
  seq.start();
  await time.advance(800); // first playback ends
  assert.equal(seq.state.step, 'gap'); assert.deepEqual(audio.calls, ['0:normal-1']);
  await time.advance(1000 + 800); // gap, slow playback
  assert.deepEqual(audio.calls, ['0:normal-1', '0:slow']);
  assert.notEqual(seq.state.step, 'writing');
  assert(!events.includes('dictated:0'), 'no writing time yet');
  await time.advance(1000 + 799);
  assert.equal(seq.state.step, 'playing', 'third playback still going');
  await time.advance(1);
  assert.equal(seq.state.step, 'writing'); assert.equal(seq.state.writingRemainingMs, 10000);
  assert.deepEqual(events, ['word:0', 'dictated:0']);
  await time.advance(9999); assert.equal(seq.state.step, 'writing');
  await time.advance(1); assert.equal(seq.state.step, 'between'); assert.equal(seq.state.index, 1);
  await time.advance(1500 + 3 * 800 + 2 * 1000 + 10000);
  assert.deepEqual(audio.calls.slice(3), ['1:normal-1', '1:slow', '1:normal-2']);
  assert.equal(seq.state.step, 'done'); assert.equal(events.at(-1), 'finished');
  assert.deepEqual(events, ['word:0', 'dictated:0', 'word:1', 'word:1', 'dictated:1', 'finished']);
});

test('pause during writing keeps the remaining writing time; resume continues from it', async () => {
  const { time, seq } = setup();
  seq.start(); await time.advance(3 * 800 + 2 * 1000); // into writing
  await time.advance(4000);
  seq.pause(); assert.equal(seq.state.paused, true); assert.equal(seq.state.writingRemainingMs, 6000);
  await time.advance(60000); // a long pause: the word's writing time does not run
  assert.equal(seq.state.step, 'writing'); assert.equal(seq.state.index, 0);
  seq.resume(); await time.advance(5999); assert.equal(seq.state.step, 'writing');
  await time.advance(1); assert.equal(seq.state.step, 'between');
});

test('pause during playback stops audio; resume restarts that repetition (a half-heard word is not useful)', async () => {
  const { time, audio, seq } = setup();
  seq.start(); await time.advance(800 + 1000 + 300); // in the slow playback
  seq.pause(); assert(audio.cancelled >= 1);
  await time.advance(5000); assert.deepEqual(audio.calls, ['0:normal-1', '0:slow']);
  seq.resume(); await time.advance(10);
  assert.deepEqual(audio.calls, ['0:normal-1', '0:slow', '0:slow']);
  // pausing in the gap resumes with the next repetition, not a repeat
  await time.advance(800 + 300); seq.pause(); seq.resume(); await time.advance(10);
  assert.equal(audio.calls.at(-1), '0:normal-2');
});

test('Next skips straight to the next word; Next on the last word finishes', async () => {
  const { time, audio, events, seq } = setup({ count: 2 });
  seq.start(); await time.advance(500); seq.next();
  assert.equal(seq.state.index, 1); assert.equal(seq.state.step, 'between');
  assert(!events.includes('dictated:0'), 'a word skipped before writing is not counted as dictated');
  await time.advance(1500 + 10); assert.equal(audio.calls.at(-1), '1:normal-1');
  seq.next(); assert.equal(seq.state.step, 'done'); assert.equal(events.at(-1), 'finished');
});

test('a word that never played is not skipped silently; a blocked autoplay waits for a tap', async () => {
  const all = { '0:normal-1': 'error', '0:slow': 'error', '0:normal-2': 'error' };
  const { time, seq, events } = setup({ results: all });
  seq.start(); await time.advance(3 * 800 + 2 * 1000 + 50);
  assert.equal(seq.state.step, 'failed'); assert(!events.includes('dictated:0'));
  const b = setup({ results: { '0:normal-1': 'blocked' } });
  b.seq.start(); await b.time.advance(900);
  assert.equal(b.seq.state.step, 'needs-tap');
  b.seq.resume(); await b.time.advance(10); assert.deepEqual(b.audio.calls, ['0:normal-1', '0:normal-1']);
  // one failed repetition out of three still gives writing time
  const c = setup({ results: { '0:slow': 'error' } });
  c.seq.start(); await c.time.advance(3 * 800 + 2 * 1000 + 10); assert.equal(c.seq.state.step, 'writing');
});

test('stop (deadline / finish early) cancels audio and every timer, and nothing continues', async () => {
  const { time, audio, seq, events } = setup();
  seq.start(); await time.advance(300); seq.stop();
  assert.equal(seq.state.step, 'stopped'); assert(audio.cancelled >= 1);
  await time.advance(60000);
  assert.deepEqual(audio.calls, ['0:normal-1']); assert.equal(time.pending(), 0);
  seq.resume(); seq.next(); assert.equal(seq.state.step, 'stopped'); assert(!events.includes('finished'));
});

test('global clock: absolute deadline, never extended; monotonic reading guards clock changes; warning at 2 min', () => {
  assert.equal(SESSION_MS, 15 * 60 * 1000); assert.equal(WARNING_MS, 120000);
  const clock = { startedAt: 1000, deadlineAt: deadlineFrom(1000) };
  assert.equal(clock.deadlineAt, 1000 + SESSION_MS);
  assert.equal(remainingMs(clock, { now: 1000 }), SESSION_MS);
  assert.equal(remainingMs(clock, { now: 1000 + SESSION_MS + 5 }), 0);
  // The device clock is moved back 10 minutes mid-session: the in-page monotonic deadline still wins.
  assert.equal(remainingMs(clock, { now: 1000 + 60000 - 600000, mono: 60000, monoDeadline: SESSION_MS }), SESSION_MS - 60000);
  assert.equal(clockState(SESSION_MS), 'normal'); assert.equal(clockState(120000), 'warning'); assert.equal(clockState(0), 'ended');
  assert.equal(formatClock(SESSION_MS), '15:00'); assert.equal(formatClock(61001), '1:02'); assert.equal(formatClock(0), '0:00');
  assert.equal(timeSpentMs(clock, clock.deadlineAt + 99999), SESSION_MS);
});

const config = { setIds: ['a'], modeId: 'zh-pinyin', writeSeconds: 15 };
test('session record: dictated words, the first ending wins, the deadline is never later than the clock', () => {
  let s = createSession({ config, order: ['k1', 'k2', 'k3'], seed: 7, now: 5000 });
  assert.equal(s.clock.deadlineAt, 5000 + SESSION_MS); assert.equal(s.phase, 'dictating');
  assert.deepEqual(s.items.k1, { order: 1, dictated: false, initial: { status: 'unassessed', parts: {} }, review: [] });
  s = reduce(s, { type: 'dictated', key: 'k1' }); s = reduce(s, { type: 'cursor', index: 1 });
  assert.equal(dictatedCount(s), 1); assert.equal(s.cursor.index, 1);
  assert.equal(isExpired(s, 5000 + SESSION_MS), true);
  const late = reduce(s, { type: 'deadline' });
  assert.equal(late.clock.endedAt, s.clock.deadlineAt); assert.equal(late.clock.endReason, 'deadline');
  assert.equal(reduce(late, { type: 'finishEarly', now: 1 }), late, 'already ended');
  assert.equal(reduce(late, { type: 'dictated', key: 'k2' }), late, 'no progress after the end');
  const early = reduce(s, { type: 'finishEarly', now: 9000 });
  assert.equal(early.clock.endReason, 'finished-early'); assert.equal(early.clock.endedAt, 9000);
  assert.equal(early.items.k2.initial.status, 'unassessed', 'unfinished words are never marked incorrect');
  const done = reduce(s, { type: 'dictationDone' }); assert.equal(done.phase, 'reveal-ready');
  assert.throws(() => createSession({ config, order: [], seed: 1, now: 0 }));
  assert.throws(() => createSession({ config: { ...config, modeId: 'x' }, order: ['k'], seed: 1, now: 0 }));
  assert.throws(() => createSession({ config: { ...config, writeSeconds: 5 }, order: ['k'], seed: 1, now: 0 }), /writing time/);
  assert.throws(() => reduce(s, { type: 'cheat' }));
});

test('refresh persistence: sessionStorage only, no names, never a longer session, expires 2 h after the deadline', () => {
  const store = new Map(), storage = { get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v), remove: k => store.delete(k) };
  const s = createSession({ config, order: ['k1'], seed: 1, now: 1000 });
  saveSession(s, storage);
  assert.deepEqual(loadSession(storage, { now: 2000, knownSetIds: new Set(['a']) }), JSON.parse(JSON.stringify(s)));
  assert(!/firstName|className|student/.test(store.get(SESSION_KEY)));
  assert.equal(loadSession(storage, { now: 2000, knownSetIds: new Set(['b']) }), null, 'a set that no longer exists');
  assert.equal(store.has(SESSION_KEY), false, 'invalid sessions are removed');
  saveSession({ ...s, clock: { ...s.clock, deadlineAt: s.clock.deadlineAt + 60000 } }, storage);
  assert.equal(loadSession(storage, { now: 2000 }), null, 'a tampered, longer session is refused');
  saveSession(s, storage);
  assert.equal(loadSession(storage, { now: s.clock.deadlineAt + 2 * 3600 * 1000 }), null);
  store.set(SESSION_KEY, '{not json'); assert.equal(loadSession(storage, { now: 0 }), null);
  saveSession(s, storage); clearSession(storage); assert.equal(store.size, 0);
  // A session saved before 17 Dec with writeSeconds 5 is kept (same words, cursor and deadline) at the default 15 s.
  saveSession({ ...s, config: { ...s.config, writeSeconds: 5 } }, storage);
  const old = loadSession(storage, { now: 2000 });
  assert.equal(old.config.writeSeconds, 15); assert.equal(old.clock.deadlineAt, s.clock.deadlineAt); assert.deepEqual(old.order, ['k1']);
  assert.equal(JSON.parse(store.get(SESSION_KEY)).config.writeSeconds, 15, 'the corrected value is saved back');
});

test('voices: Australian English preferred, novelty voices excluded; slow is 0.5× for every voice', () => {
  const v = (name, lang, localService = true) => ({ name, lang, localService, voiceURI: name });
  assert.equal(chooseEnglishVoice([v('Samantha', 'en-US'), v('Daniel', 'en-GB'), v('Karen', 'en-AU')]).name, 'Karen');
  assert.equal(chooseEnglishVoice([v('Samantha', 'en-US'), v('Daniel', 'en-GB')]).name, 'Daniel');
  assert.equal(chooseEnglishVoice([v('Eddy', 'en-AU'), v('Samantha', 'en-US')]).name, 'Samantha', 'novelty voice skipped');
  assert.equal(chooseEnglishVoice([v('Zarvox', 'en-US')]), null);
  assert.equal(chooseEnglishVoice([v('Google UK English Female', 'en_GB', false)]).name, 'Google UK English Female');
  assert.equal(SLOW_FACTOR, 0.5);
  assert.equal(teacherRate('normal'), 1); assert.equal(teacherRate('slow'), 0.5);
  assert.equal(speechRate('zh', 'normal'), 0.82); assert.equal(speechRate('zh', 'slow'), 0.41);
  assert.equal(speechRate('en', 'normal'), 0.95); assert.equal(speechRate('en', 'slow'), 0.475);
  assert.match(silentWavUrl(), /^data:audio\/wav;base64,UklGR/);
});

test('reuse and safety: shared audio player, no guard calls for scheduled playback, test limits can only shorten', () => {
  const app = fs.readFileSync(new URL('../tools/dictation/app.mjs', import.meta.url), 'utf8');
  const player = fs.readFileSync(new URL('../tools/dictation/audio/dictation-player.mjs', import.meta.url), 'utf8');
  assert(player.includes("from '../../listening-core/audio-player.mjs'"));
  assert(!/guard|tap\(\)/.test(player), 'the dictation player never touches the Listening Break guard');
  assert.equal((app.match(/guard\.tap\(\)/g) || []).length, 2, 'only deliberate taps are counted: Listen while browsing, Listen again in practice');
  for (const name of ['function listen(key)', 'function listenAgain()']) {
    const from = app.indexOf(name);
    assert(from > 0 && app.slice(from, app.indexOf('\n}', from)).includes('guard.tap()'), name);
  }
  assert(app.includes('Math.min(SESSION_MS, Number(TEST.sessionMs) || SESSION_MS)'));
  assert(app.includes('dplayer.unlock();\n  const pool'), 'audio is unlocked inside the tap that starts the session');
  assert(app.includes("$('start').addEventListener('click', openReady)") && app.includes("$('ready-start').addEventListener('click', startDictation)"), 'the reminder page comes before the clock starts');
  const html = fs.readFileSync(new URL('../tools/dictation/index.html', import.meta.url), 'utf8');
  const writeVisual = html.slice(html.indexOf('id="write-visual"'), html.indexOf('id="step-text"'));
  assert(writeVisual.includes('id="countdown"') && writeVisual.includes('id="write-parts"'), 'what to write is shown beside the countdown');
  assert(!html.includes('word-number') && html.includes('id="word-progress"'), 'the word position is shown once, in the top bar');
  assert(!app.includes('Write your answer now'));
  assert(app.includes("show('dictation'); renderWritePrompt();") && app.includes('MODES[session.config.modeId].write'), 'the reminder follows the session mode, also after a refresh');
});
