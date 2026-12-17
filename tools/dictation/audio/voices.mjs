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

// Speeds: normal, then 0.25× for the slow repetition, for every voice (Owner trial, 17 Dec; earlier 0.75×, then 0.5×).
// Speech-synthesis rate changes speed, not pitch; Teacher Voice keeps pitch with preservesPitch.
export const SLOW_FACTOR = 0.25;
export const BASE_RATE = Object.freeze({ zh: 0.82, en: 0.95 }); // zh matches the shared speakMandarin
export const speechRate = (lang, speed) => +(BASE_RATE[lang] * (speed === 'slow' ? SLOW_FACTOR : 1)).toFixed(3);
export const teacherRate = speed => speed === 'slow' ? SLOW_FACTOR : 1;

export const canSpeak = (win = globalThis) => 'speechSynthesis' in win && 'SpeechSynthesisUtterance' in win;
export function voicesNow(win = globalThis) { try { return win.speechSynthesis.getVoices() || []; } catch { return []; } }
export const chooseVoice = (lang, voices) => lang === 'zh' ? chooseMandarinVoice(voices) : chooseEnglishVoice(voices);

/** Speak text in 'zh' or 'en' at a speed; reports the voice used (for the device diagnostics). */
export function speak(text, { lang, speed = 'normal', onStart, onEnd, onError, onUnavailable, onVoice, win = globalThis } = {}) {
  if (!canSpeak(win)) { onUnavailable?.(); return null; }
  win.speechSynthesis.cancel();
  const voice = chooseVoice(lang, voicesNow(win));
  const utterance = new win.SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang || (lang === 'zh' ? 'zh-CN' : 'en-AU');
  if (voice) utterance.voice = voice;
  utterance.rate = speechRate(lang, speed);
  onVoice?.({ name: voice?.name || '(default)', lang: utterance.lang, rate: utterance.rate });
  utterance.onstart = () => onStart?.();
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onError?.();
  win.speechSynthesis.speak(utterance);
  return utterance;
}

if (typeof window !== 'undefined' && canSpeak(window)) voicesNow(window); // Safari fills the list in about a second
