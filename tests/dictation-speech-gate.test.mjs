// Dictation v0.1: speech that has not started must never be cancelled (it wedges Chrome on Mac for the whole browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { speak, cancelSpeech, unlockSpeech, START_LIMIT_MS } from '../tools/dictation/audio/voices.mjs';

// Behaves like Chrome did in the 19 Dec reproduction: cancel() with unstarted speech queued wedges it for good.
function chrome() {
  const queue = [], timers = new Map(); let id = 0;
  const win = { wedged: false, heard: [], timers,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; this.volume = 1; } },
    setTimeout: (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, clearTimeout: t => timers.delete(t),
    speechSynthesis: { getVoices: () => [], speak: u => queue.push(u),
      cancel: () => { if (queue.some(u => !u.started)) win.wedged = true; queue.length = 0; } },
    start() { const u = queue[0]; if (win.wedged || !u) return; u.started = true; if (u.volume) win.heard.push(u.text); u.onstart?.(); },
    end() { if (win.wedged) return; const u = queue.shift(); u?.onend?.(); } };
  return win;
}
const say = (win, text, events) => speak(text, { lang: 'en', win, onStart: () => events.push(`${text} start`), onEnd: () => events.push(`${text} end`), onError: () => events.push(`${text} stopped`) });

test('the unlocking silence is never cancelled: the first word queues behind it', () => {
  const win = chrome(), events = [];
  unlockSpeech(win); cancelSpeech(win); cancelSpeech(win); say(win, 'crane', events);
  win.start(); win.end(); win.start(); win.end();
  assert.equal(win.wedged, false); assert.deepEqual(events, ['crane start', 'crane end']);
});

test('moving on before a word has started: it is stopped as it starts, then the latest word is said', () => {
  const win = chrome(), events = [];
  say(win, 'one', events); say(win, 'two', events); say(win, 'three', events);
  assert.equal(win.wedged, false); assert.deepEqual(events, ['one stopped']);
  win.start(); win.start(); win.end();
  assert.equal(win.wedged, false); assert.deepEqual(events, ['one stopped', 'three start', 'three end']); assert.equal(win.timers.size, 0);
});

test('pausing before a word has started: nothing further is said, and the next word works', () => {
  const win = chrome(), events = [];
  say(win, 'one', events); cancelSpeech(win); win.start(); win.start();
  assert.deepEqual(events, ['one stopped']); assert.equal(win.wedged, false);
  say(win, 'two', events); win.start(); cancelSpeech(win);
  assert.deepEqual(events, ['one stopped', 'two start', 'two stopped'], 'speech that has started stops at once');
  assert.equal(win.wedged, false);
});

test('speech that never starts is given up after a limit, so the page never waits for ever', () => {
  const win = chrome(), events = [];
  say(win, 'one', events); say(win, 'two', events);
  const [timer] = win.timers.values(); assert.equal(timer.ms, START_LIMIT_MS); timer.fn();
  win.wedged = false; win.start(); assert.deepEqual(events, ['one stopped', 'two start']);
});

test('no other Dictation code cancels speech directly, and the player and page share one gate', () => {
  const read = f => fs.readFileSync(new URL(`../tools/dictation/${f}`, import.meta.url), 'utf8');
  const app = read('app.mjs'), player = read('audio/dictation-player.mjs');
  for (const text of [app, player]) assert(!/speechSynthesis/.test(text));
  const url = text => text.match(/voices\.mjs(\?v=[\w-]+)/)[1];
  assert.equal(url(app), url(player), 'a different address would load a second gate');
});
