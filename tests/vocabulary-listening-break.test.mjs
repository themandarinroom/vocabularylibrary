// Vocabulary Browser (Student View) Listening Break v0.1: 8 audio requests in 2 s → 30 s break.
// It reuses Bingo Solo's Production-accepted Listen Guard (tools/bingo-board/listen-guard.mjs) unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createListenGuard, LISTEN_GUARD } from '../tools/bingo-board/listen-guard.mjs';
import { createVocabularyListeningBreak, formatBreakTime, VOCABULARY_LISTEN_GUARD } from '../js/vocabulary-listening-break.js';

const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
function memory() { const m = new Map(); return { get: k => m.get(k) ?? null, set: (k, v) => m.set(k, String(v)), remove: k => m.delete(k), m }; }
function harness({ clock = { t: 1_000_000 }, storage = memory() } = {}) {
  const calls = { stop: 0, changes: [] }; const timers = new Map(); let nextTimer = 1;
  const vb = createVocabularyListeningBreak({
    now: () => clock.t, storage, stopAudio: () => { calls.stop += 1; }, onChange: s => calls.changes.push(s),
    setTimer: fn => { const id = nextTimer++; timers.set(id, fn); return id; }, clearTimer: id => timers.delete(id)
  });
  const tickAll = () => { for (const fn of [...timers.values()]) fn(); };
  return { vb, clock, storage, calls, timers, tickAll };
}
const KEY = 'tmr-vocabulary-browser-listen-break-until';

test('approved configuration: 8 requests / 2 s window / 30 s break, own storage key', () => {
  assert.deepEqual({ ...VOCABULARY_LISTEN_GUARD }, { TAP_LIMIT: 8, WINDOW_MS: 2000, COOLDOWN_MS: 30000, STORAGE_KEY: KEY });
  assert(Object.isFrozen(VOCABULARY_LISTEN_GUARD));
  assert.notEqual(KEY, LISTEN_GUARD.STORAGE_KEY);
  assert.notEqual(KEY, read('tools/great-wall/app.mjs').match(/GREAT_WALL_BREAK_KEY = '([^']+)'/)[1]);
});

test('E05/E06: the shared Listen Guard and the Listening Games policies are unchanged', () => {
  assert.deepEqual({ ...LISTEN_GUARD }, { TAP_LIMIT: 5, WINDOW_MS: 2000, COOLDOWN_MS: 30000, BUSY_MAX_MS: 6000, STORAGE_KEY: 'tmr-bingo-solo-listen-break-until' });
  assert.match(read('tools/bingo-board/app.mjs'), /createListenGuard\(\{ config: globalThis\.__TMR_LISTEN_GUARD_CONFIG__ \}\)/);
  assert.match(read('tools/great-wall/app.mjs'), /GREAT_WALL_BREAK_KEY = 'tmr-great-wall-listen-break-until'/);
  // The Bingo default still breaks at the 5th tap, so a Vocabulary config never leaks into the games.
  const clock = { t: 0 }, g = createListenGuard({ now: () => clock.t, storage: memory() });
  for (let i = 0; i < 4; i++) assert.equal(g.tap(), 'allowed');
  assert.equal(g.tap(), 'break');
});

test('Vocabulary reuses the shared guard module and does not re-implement it', () => {
  const mod = read('js/vocabulary-listening-break.js');
  assert.match(mod, /import \{ createListenGuard \} from "\.\.\/tools\/bingo-board\/listen-guard\.mjs";/);
  for (const f of ['js/vocabulary-listening-break.js', 'js/student.js']) assert(!/taps\.filter|\.filter\(at =>/.test(read(f)), `${f} must not re-implement the rolling window`);
});

test('A01: a normal individual request plays', () => {
  const { vb, calls } = harness();
  assert.equal(vb.request(), true); assert.equal(vb.active(), false); assert.equal(calls.stop, 0);
});

test('A02: seven requests within two seconds do not start a break', () => {
  const { vb, clock, storage } = harness();
  for (let i = 0; i < 7; i++) { assert.equal(vb.request(), true, `request ${i + 1}`); clock.t += 280; }
  assert.equal(vb.active(), false); assert.equal(storage.get(KEY), null);
});

test('A03 / B01: the 8th request within two seconds starts the break, stops audio and does not play', () => {
  const { vb, clock, storage, calls } = harness();
  for (let i = 0; i < 7; i++) { vb.request(); clock.t += 250; }
  assert.equal(vb.request(), false, 'the triggering request must not start playback');
  assert.equal(vb.active(), true); assert.equal(calls.stop, 1, 'audio stopped once');
  assert.equal(vb.state().remainingMs, 30000);
  assert.equal(Number(storage.get(KEY)), clock.t + 30000, 'absolute expiry stored');
  const last = calls.changes.at(-1); assert.equal(last.active, true); assert.equal(last.fraction, 1);
});

test('A04: requests outside the rolling window expire', () => {
  const { vb, clock } = harness();
  for (let i = 0; i < 7; i++) { vb.request(); clock.t += 100; }   // 7 requests in 0.7 s
  clock.t += 2000;                                                  // window passes
  for (let i = 0; i < 7; i++) { assert.equal(vb.request(), true); clock.t += 100; }
  assert.equal(vb.active(), false);
  // Rolling, not fixed buckets: a steady 3 requests per second never breaks, however long it goes on;
  // 4 per second puts 8 requests inside 2 s and does.
  const h = harness();
  for (let i = 0; i < 60; i++) { assert.equal(h.vb.request(), true, `steady request ${i + 1}`); h.clock.t += 334; }
  const fast = harness(); const verdicts = [];
  for (let i = 0; i < 8; i++) { verdicts.push(fast.vb.request()); fast.clock.t += 250; }
  assert.deepEqual(verdicts, [true, true, true, true, true, true, true, false]);
});

test('B03/B04/B07: every request during the break is blocked and never extends it', () => {
  const { vb, clock, calls } = harness();
  for (let i = 0; i < 8; i++) vb.request();
  for (let i = 0; i < 50; i++) { assert.equal(vb.request(), false); clock.t += 200; }   // 10 s of tapping
  assert.equal(vb.state().remainingMs, 20000);
  assert.equal(calls.stop, 1, 'stopAudio is not re-run by blocked requests');
});

test('B08/B09/B10/D09: unlocks by itself after 30 s, plays nothing, then a new request plays', () => {
  const { vb, clock, calls, timers, tickAll } = harness();
  for (let i = 0; i < 8; i++) vb.request();
  assert.equal(timers.size, 1, 'one countdown timer');
  clock.t += 29999; tickAll(); assert.equal(calls.changes.at(-1).active, true);
  clock.t += 1; tickAll();
  assert.equal(calls.changes.at(-1).active, false); assert.equal(timers.size, 0, 'timer cleared when the break ends');
  assert.equal(calls.stop, 1, 'nothing else ran at unlock');
  assert.equal(vb.request(), true, 'a new intentional request plays');
});

test('D02: countdown and progress come from the same remaining time', () => {
  const { vb, clock, calls, tickAll } = harness();
  for (let i = 0; i < 8; i++) vb.request();
  const base = clock.t;
  for (const elapsed of [0, 250, 7500, 15000, 29750]) {
    clock.t = base + elapsed; tickAll();
    const s = calls.changes.at(-1);
    assert.equal(s.remainingMs, 30000 - elapsed); assert.equal(s.fraction, (30000 - elapsed) / 30000);
    assert.equal(formatBreakTime(s.remainingMs), `0:${String(Math.ceil((30000 - elapsed) / 1000)).padStart(2, '0')}`);
  }
});

test('C01/C06: a refresh or a reopened browser keeps the remaining break', () => {
  const storage = memory(), clock = { t: 5000 };
  const first = harness({ clock, storage });
  for (let i = 0; i < 8; i++) first.vb.request();
  clock.t += 12000;
  const reloaded = harness({ clock, storage });
  assert.equal(reloaded.vb.active(), true);
  assert.equal(reloaded.vb.sync().remainingMs, 18000);
  assert.equal(reloaded.vb.request(), false);
});

test('C02/C04/C05: a break stored by another set or page is picked up by sync()', () => {
  const storage = memory(), clock = { t: 0 };
  const setA = harness({ clock, storage });          // e.g. a page kept in the Back/Forward cache
  const setB = harness({ clock, storage });          // another set opened after it
  for (let i = 0; i < 8; i++) setB.vb.request();
  clock.t += 3000;
  assert.equal(setA.vb.sync().active, true, 'set A sees the break after pageshow / storage / visibility');
  assert.equal(setA.vb.state().remainingMs, 27000);
  assert.equal(setA.vb.request(), false);
});

test('C07: an expired stored break does not block, and is cleared', () => {
  const storage = memory(); storage.set(KEY, String(1000));
  const h = harness({ clock: { t: 50_000 }, storage });
  assert.equal(h.vb.sync().active, false); assert.equal(storage.get(KEY), null);
  assert.equal(h.vb.request(), true);
});

test('C08: backgrounding is measured from the absolute expiry, not from timer ticks', () => {
  const { vb, clock, calls, tickAll } = harness();
  for (let i = 0; i < 8; i++) vb.request();
  clock.t += 21_400;           // no ticks while the tab was hidden
  vb.sync();
  assert.equal(calls.changes.at(-1).remainingMs, 8600); assert.equal(formatBreakTime(8600), '0:09');
  clock.t += 9000; tickAll(); assert.equal(vb.active(), false);
});

test('a stored expiry too far in the future (wrong clock) is clamped to 30 s', () => {
  const storage = memory(); storage.set(KEY, String(10_000_000));
  const h = harness({ clock: { t: 0 }, storage });
  assert.equal(h.vb.state().remainingMs, 30000);
});

test('formatBreakTime', () => {
  assert.equal(formatBreakTime(30000), '0:30'); assert.equal(formatBreakTime(29001), '0:30');
  assert.equal(formatBreakTime(9000), '0:09'); assert.equal(formatBreakTime(1), '0:01'); assert.equal(formatBreakTime(0), '0:00');
});

test('A05–A09: Student View routes both voices through one guard, once per tap', () => {
  const js = read('js/student.js');
  assert.equal((js.match(/createVocabularyListeningBreak\(/g) || []).length, 1, 'one guard per page');
  assert.equal((js.match(/listeningBreak\.request\(\)/g) || []).length, 2, 'only the two audio handlers count requests');
  assert.match(js, /\$\("#ai-voice"\)\.onclick = \(\) => \{\n    if \(!listeningBreak\.request\(\)\) \{ revealBreakPanel\(\); return; \}/);
  assert.match(js, /\$\("#teacher-voice"\)\.onclick = \(\) => \{\n    if \(!teacherVoiceUrl\) return;\n    if \(!listeningBreak\.request\(\)\) \{ revealBreakPanel\(\); return; \}/);
  assert.match(js, /scrollIntoView\(\{ block: "nearest" \}\)/, 'no smooth-scroll animation');
  assert(!/addEventListener\("(click|pointer\w+|touch\w+)"/.test(js), 'no second click/touch/pointer handler that could double-count');
  for (const handler of ['#previous', '#next', '#show-pinyin', '#hide-pinyin', '#flashcard']) {
    const line = js.split('\n').find(l => l.includes(`$("${handler}").onclick`));
    assert(line && !line.includes('listeningBreak'), `${handler} does not count as audio`);
  }
});

test('B02/B05/B06: the break stops Teacher Voice and speech, and late starts are stopped', () => {
  const js = read('js/student.js');
  assert.match(js, /function stopVocabularyAudio\(\) \{[\s\S]*?audio\.pause\(\)[\s\S]*?speechSynthesis\.cancel\(\)[\s\S]*?audioStatusVersion \+= 1/);
  assert.equal((js.match(/onStart: \(\) => \{ if \(listeningBreak\.active\(\)\) \{ stopVocabularyAudio\(\); return; \}/g) || []).length, 2);
  assert.match(js, /listeningBreak\.sync\(\);/);
  assert.match(js, /addEventListener\("pageshow"/); assert.match(js, /addEventListener\("storage"/); assert.match(js, /addEventListener\("visibilitychange"/);
});

test('D01/D07/D08: a compact panel in the page, no overlay, buttons marked unavailable', () => {
  const html = read('student.html'), css = read('css/styles.css');
  const panel = html.match(/<section id="listening-break"[\s\S]*?<\/section>/)[0];
  assert.match(panel, /hidden>/); assert.match(panel, /Listening Break/); assert.match(panel, /Take a short break from listening\./);
  assert.match(panel, /You can still explore the vocabulary\./); assert.match(panel, /id="listening-break-time">0:30</);
  assert.match(panel, /listening-break-progress/);
  assert(html.indexOf('id="listening-break"') > html.indexOf('class="student-audio'), 'panel sits under the audio buttons');
  assert(!/role="(alert)?dialog"|aria-modal/.test(panel));
  const rules = css.slice(css.lastIndexOf('/*', css.indexOf('Vocabulary Browser Listening Break'))).replace(/\/\*[\s\S]*?\*\//g, '');
  assert(!/position:\s*fixed|inset:|z-index|animation|transition/.test(rules), 'no overlay or animation');
  assert(!/inert/.test(read('js/student.js')), 'nothing on the page is made inert');
  assert.match(rules, /\.student-audio\.audio-resting \.button\{opacity:\.45;cursor:not-allowed\}/);
  assert.match(html, /js\/student\.js\?v=listening-break-1/); assert.match(html, /css\/styles\.css\?v=listening-break-1/);
});

test('E04: teacher pages and the shared audio module do not use the Vocabulary Listening Break', () => {
  for (const f of ['index.html', 'editor.html', 'js/app.js', 'js/editor.js', 'js/audio.js', 'js/recorder.js', 'js/teacher-voice-ui.js', 'js/teacher-voice-cloud.js']) {
    assert(!/listening-break|listeningBreak/i.test(read(f)), `${f} untouched`);
  }
});
