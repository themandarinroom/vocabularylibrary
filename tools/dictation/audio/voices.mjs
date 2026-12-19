// Dictation v0.1: speech voices and speeds (pure helpers + a thin speechSynthesis wrapper).
// Mandarin uses the shared, iPad-verified chooseMandarinVoice (Tingting first). English prompts (modes 4 and 5) use
// AI Voice only, preferring Australian English (Owner-approved order en-AU → en-GB → en-US → other English).
// A voice is always named explicitly: on the iPad 7 a language-only request can land on a silent novelty voice.
import { chooseMandarinVoice } from '../../listening-core/shared/js/audio.js';

// The shared Mandarin chooser's novelty list, plus Apple's older English novelty voices (Albert, Zarvox, Fred…).
const NOVELTY_VOICE_NAMES = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy)\b/i;
const isNovelty = voice => NOVELTY_VOICE_NAMES.test(voice?.name || '') || /eloquence|novelty/i.test(voice?.voiceURI || '');
const ENGLISH_ORDER = [/^en[-_]au/i, /^en[-_]gb/i, /^en[-_]us/i, /^en\b/i];

export function chooseEnglishVoice(voices) {
  const english = (Array.isArray(voices) ? voices : []).filter(v => /^en([-_]|$)/i.test(v?.lang || '') && !isNovelty(v));
  for (const pattern of ENGLISH_ORDER) {
    const group = english.filter(v => pattern.test(v.lang));
    if (group.length) return group.find(v => /karen/i.test(v.name || '')) || group.find(v => v.localService) || group[0];
  }
  return null;
}

// Speeds: normal, then 0.5× for the slow repetition (Owner, 17 Dec; was 0.75×), for every voice.
// Speech-synthesis rate changes speed, not pitch; Teacher Voice keeps pitch with preservesPitch.
export const SLOW_FACTOR = 0.5;
export const BASE_RATE = Object.freeze({ zh: 0.82, en: 0.95 }); // zh matches the shared speakMandarin
export const speechRate = (lang, speed) => +(BASE_RATE[lang] * (speed === 'slow' ? SLOW_FACTOR : 1)).toFixed(3);
export const teacherRate = speed => speed === 'slow' ? SLOW_FACTOR : 1;

export const canSpeak = (win = globalThis) => 'speechSynthesis' in win && 'SpeechSynthesisUtterance' in win;
export function voicesNow(win = globalThis) { try { return win.speechSynthesis.getVoices() || []; } catch { return []; } }
export const chooseVoice = (lang, voices) => lang === 'zh' ? chooseMandarinVoice(voices) : chooseEnglishVoice(voices);

// ---- Speech gate ----
// Chrome on Mac (seen 19 Dec 2026): cancelling speech that is queued but has not started yet wedges speech for the whole
// browser: no sound, no events, until it restarts. Cancelling after it has started is safe. So Dictation never cancels
// unstarted speech: it waits for the start, stops it there, and only then says the next thing. All Dictation speech,
// including the browse list, goes through speak() and cancelSpeech().
export const START_LIMIT_MS = 4000; // speech that never starts: give up waiting (a first start can take over a second)
const gates = new WeakMap();
const gateOf = win => { if (!gates.has(win)) gates.set(win, { live: null, next: null }); return gates.get(win); };

/** Silent speech inside a tap, so later automatic speech is allowed on iPad. The next prompt queues behind it. */
export function unlockSpeech(win = globalThis) {
  if (!canSpeak(win) || gateOf(win).live) return;
  const u = new win.SpeechSynthesisUtterance(' '); u.volume = 0; win.speechSynthesis.speak(u);
}

/** Stop Dictation's speech. Nothing is sent to the browser when nothing of ours is being said. */
export function cancelSpeech(win = globalThis) {
  if (!canSpeak(win)) return;
  const gate = gateOf(win), live = gate.live;
  gate.next = null;
  if (!live) return;
  const { onError } = live; live.onStart = live.onEnd = live.onError = null; // the caller is told once, now
  if (live.started) { gate.live = null; win.speechSynthesis.cancel(); }
  else if (!live.dropped) { live.dropped = true; live.timer = win.setTimeout(() => release(win, live, true), START_LIMIT_MS); }
  onError?.();
}
function release(win, record, stop) {
  const gate = gateOf(win);
  if (gate.live !== record) return;
  win.clearTimeout(record.timer); gate.live = null;
  if (stop) win.speechSynthesis.cancel();
  const next = gate.next; gate.next = null; next?.();
}

/** Speak text in 'zh' or 'en' at a speed; reports the voice used (for the device diagnostics). */
export function speak(text, { lang, speed = 'normal', onStart, onEnd, onError, onUnavailable, onVoice, win = globalThis } = {}) {
  if (!canSpeak(win)) { onUnavailable?.(); return null; }
  cancelSpeech(win);
  const gate = gateOf(win), voice = chooseVoice(lang, voicesNow(win));
  const utterance = new win.SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang || (lang === 'zh' ? 'zh-CN' : 'en-AU');
  if (voice) utterance.voice = voice;
  utterance.rate = speechRate(lang, speed);
  onVoice?.({ name: voice?.name || '(default)', lang: utterance.lang, rate: utterance.rate });
  const record = { utterance, started: false, dropped: false, onStart, onEnd, onError }; // the gate also keeps the utterance alive
  utterance.onstart = () => { record.started = true; if (record.dropped) release(win, record, true); else record.onStart?.(); };
  utterance.onend = () => { const { onEnd: done } = record; release(win, record, false); done?.(); };
  utterance.onerror = () => { const { onError: failed } = record; release(win, record, false); failed?.(); };
  const say = () => { gate.live = record; win.speechSynthesis.speak(utterance); };
  if (gate.live) gate.next = say; else say();
  return utterance;
}

if (typeof window !== 'undefined' && canSpeak(window)) voicesNow(window); // Safari fills the list in about a second
