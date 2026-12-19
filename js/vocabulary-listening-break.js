// Vocabulary Browser (Student View) Listening Break v0.1.
// The protection logic is the Production-accepted Listen Guard of Bingo Solo and Build the Great Wall
// (tools/bingo-board/listen-guard.mjs), reused unchanged. Only the configuration below and the
// non-blocking panel (student.html, js/student.js) are specific to the Vocabulary Browser.
import { createListenGuard } from "../tools/bingo-board/listen-guard.mjs";

// Owner-approved configuration (8 → 5 on 19 Dec 2026): the 5th audio request within a rolling 2 s window starts a
// 30 s Listening Break. Its own storage key, so it never shares a break with the Listening Games.
export const VOCABULARY_LISTEN_GUARD = Object.freeze({
  TAP_LIMIT: 5,
  WINDOW_MS: 2000,
  COOLDOWN_MS: 30000,
  STORAGE_KEY: "tmr-vocabulary-browser-listen-break-until"
});

const TICK_MS = 250;

// request() is called once per student audio request (Teacher Voice or AI Voice) and returns true only
// when playback may start. The request that starts a break, and every request during it, returns false;
// requests during a break never extend it. The expiry is an absolute time in localStorage, so a refresh,
// another set or Back/Forward cannot skip the rest of a break. Nothing plays when a break ends.
export function createVocabularyListeningBreak({
  now, storage, stopAudio = () => {}, onChange = () => {},
  setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = (id) => clearInterval(id)
} = {}) {
  const makeGuard = () => createListenGuard({ config: VOCABULARY_LISTEN_GUARD, now, storage });
  let guard = makeGuard();
  let timer = null;

  const state = () => {
    const active = guard.active();
    const remainingMs = active ? guard.remainingMs() : 0;
    return { active, remainingMs, fraction: remainingMs / VOCABULARY_LISTEN_GUARD.COOLDOWN_MS };
  };
  function tick() {
    const current = state();
    if (!current.active && timer !== null) { clearTimer(timer); timer = null; }
    onChange(current);
    return current;
  }
  function show() {
    if (timer === null) timer = setTimer(tick, TICK_MS);
    return tick();
  }
  function request() {
    const verdict = guard.tap();
    if (verdict === "allowed") return true;
    if (verdict === "break") { stopAudio(); show(); }
    return false;
  }
  // Pick up a break that another page of the Student View stored (another set, another tab, or this
  // page restored from the Back/Forward cache), then redraw from the absolute expiry time.
  function sync() {
    if (!guard.active()) {
      const stored = makeGuard();
      if (stored.active()) guard = stored;
    }
    return guard.active() ? show() : tick();
  }
  return { request, sync, active: () => guard.active(), state, config: VOCABULARY_LISTEN_GUARD };
}

export function formatBreakTime(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
