// Dictation v0.1: the playback sequencer (no DOM; audio and time are injected, so every path is unit-tested).
//
// For each word:  play normal → gap → play slow → gap → play normal → writing countdown → next word.
// The writing countdown starts only after the third playback has finished (Owner brief §5).
// Pause / Resume / Next act on this word only; the global session clock is separate and never paused here.
// Automatically scheduled playback never touches the Listening Break guard.

export const REPETITIONS = Object.freeze([
  Object.freeze({ id: 'normal-1', speed: 'normal', label: 'Normal' }),
  Object.freeze({ id: 'slow', speed: 'slow', label: 'Slow' }),
  Object.freeze({ id: 'normal-2', speed: 'normal', label: 'Normal' })
]);
export const TIMING = Object.freeze({ gapMs: 1000, nextWordMs: 1500, tickMs: 200 });

/**
 * @param {object} deps
 * @param {number} deps.count                       number of words
 * @param {number} deps.writeMs                     writing time per word
 * @param {(index:number, rep:object) => Promise<'ended'|'error'|'blocked'|'cancelled'>} deps.play
 * @param {() => void} deps.cancelAudio
 * @param {(state:object) => void} [deps.onChange]
 * @param {(index:number) => void} [deps.onDictated]   writing began for this word
 * @param {(index:number) => void} [deps.onWord]       this word is now current
 * @param {() => void} [deps.onFinished]               the last word's writing time ended (or Next on the last word)
 */
export function createSequencer({ count, writeMs, play, cancelAudio, onChange = () => {}, onDictated = () => {}, onWord = () => {},
  onFinished = () => {}, timing = TIMING, schedule = setTimeout, unschedule = clearTimeout, now = () => Date.now() }) {
  if (!Number.isInteger(count) || count < 1) throw new Error('The sequencer needs at least one word.');
  let state = { index: 0, step: 'idle', rep: 0, failures: 0, writingRemainingMs: writeMs, paused: false };
  let timer = null, writingEndsAt = null, token = 0, stopped = false;
  const dictated = new Set();

  const emit = patch => { state = Object.freeze({ ...state, ...patch }); onChange(state); };
  const clearTimer = () => { if (timer !== null) unschedule(timer); timer = null; };
  const wait = (ms, fn) => { clearTimer(); const t = token; timer = schedule(() => { timer = null; if (t === token && !stopped) fn(); }, ms); };
  const invalidate = () => { token++; clearTimer(); cancelAudio(); };

  async function playRep() {
    const t = ++token;
    emit({ step: 'playing', paused: false });
    let result;
    try { result = await play(state.index, REPETITIONS[state.rep]); } catch { result = 'error'; }
    if (t !== token || stopped || result === 'cancelled') return;
    if (result === 'blocked') { emit({ step: 'needs-tap' }); return; } // iPad refused automatic audio: wait for a tap
    const failures = state.failures + (result === 'ended' ? 0 : 1);
    if (state.rep < REPETITIONS.length - 1) { emit({ failures, step: 'gap' }); wait(timing.gapMs, () => { emit({ rep: state.rep + 1 }); playRep(); }); return; }
    if (failures >= REPETITIONS.length) { emit({ failures, step: 'failed' }); return; } // never heard at all: no silent auto-advance
    emit({ failures }); startWriting(writeMs);
  }

  function startWriting(ms) {
    if (!dictated.has(state.index)) { dictated.add(state.index); onDictated(state.index); }
    writingEndsAt = now() + ms;
    emit({ step: 'writing', writingRemainingMs: ms, paused: false });
    tick();
  }
  function tick() {
    const left = Math.max(0, writingEndsAt - now());
    if (left !== state.writingRemainingMs) emit({ writingRemainingMs: left });
    if (left <= 0) { advance(); return; }
    wait(Math.min(timing.tickMs, left), tick);
  }

  function beginWord(index) {
    emit({ index, rep: 0, failures: 0, writingRemainingMs: writeMs, step: 'starting', paused: false });
    onWord(index);
    playRep();
  }
  function advance() {
    invalidate();
    if (state.index + 1 >= count) { emit({ step: 'done' }); onFinished(); return; }
    const next = state.index + 1;
    emit({ step: 'between', index: next, rep: 0, failures: 0, writingRemainingMs: writeMs });
    onWord(next);
    wait(timing.nextWordMs, () => beginWord(next));
  }

  return {
    get state() { return state; },
    start(index = 0) { stopped = false; invalidate(); beginWord(index); },
    pause() {
      if (stopped || state.paused || ['done', 'idle', 'failed'].includes(state.step)) return;
      const writing = state.step === 'writing';
      const remaining = writing ? Math.max(0, writingEndsAt - now()) : state.writingRemainingMs;
      const pausedStep = writing ? 'writing' : state.step === 'gap' ? 'gap' : state.step === 'between' ? 'between' : 'playing';
      invalidate();
      emit({ paused: true, pausedStep, writingRemainingMs: remaining });
    },
    resume() {
      if (stopped) return;
      if (state.step === 'needs-tap') { playRep(); return; } // the student's tap re-unlocks audio
      if (!state.paused) return;
      if (state.pausedStep === 'writing') startWriting(state.writingRemainingMs);
      else if (state.pausedStep === 'between') beginWord(state.index);
      else if (state.pausedStep === 'gap') { emit({ rep: state.rep + 1 }); playRep(); } // the next repetition
      else playRep(); // a half-heard word is not useful: this repetition starts again
    },
    retry() { if (!stopped && state.step === 'failed') { emit({ rep: 0, failures: 0 }); playRep(); } },
    next() { if (!stopped && state.step !== 'done') advance(); },
    stop() { stopped = true; invalidate(); emit({ step: 'stopped', paused: false }); }
  };
}
