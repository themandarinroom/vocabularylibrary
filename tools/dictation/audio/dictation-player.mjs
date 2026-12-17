// Dictation v0.1: automatic prompt playback for the sequencer.
// Built on Listening Core's iPad-verified createAudioPlayer (Teacher Voice first, AI Voice fallback, watchdogs,
// silent-speech check), reused unchanged. Dictation injects its own playTeacherVoice and speech functions to add:
//  - the slow repetition (Teacher Voice playbackRate 0.25 with pitch preserved; speech rate × 0.25);
//  - English prompts (AI Voice only, Australian English preferred);
//  - one reusable audio element, unlocked by the Start Dictation tap, so later automatic plays are allowed on iPad;
//  - the Owner's spoken hint after the Chinese word (他 → "male", 她 → "female").
import { createAudioPlayer } from '../../listening-core/audio-player.mjs';
import { speak, canSpeak, teacherRate } from './voices.mjs';

// 0.1 s of silence (8 kHz mono WAV), played inside the Start tap to unlock the shared audio element.
export function silentWavUrl() {
  const samples = 800, bytes = new Uint8Array(44 + samples), view = new DataView(bytes.buffer);
  const text = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, samples, true); bytes.fill(128, 44);
  let binary = ''; bytes.forEach(b => { binary += String.fromCharCode(b); });
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * @param {{ loadVoice:(entry)=>Promise<string>, log?:(event:string, detail?:object)=>void }} options
 * @returns {{ unlock():void, prepare(item):void, play(item, prompt, rep):Promise<string>, cancel():void }}
 */
export function createDictationPlayer({ loadVoice, log = () => {}, win = globalThis, AudioCtor = globalThis.Audio }) {
  const element = AudioCtor ? new AudioCtor() : null; // the one element every Teacher Voice play reuses
  if (element) { element.preload = 'auto'; element.setAttribute?.('playsinline', ''); }
  let current = { lang: 'zh', speed: 'normal' }, pending = null, blocked = false, playId = 0;

  function playTeacherVoice(url, callbacks = {}) {
    if (!url || !element) { callbacks.onUnavailable?.(); return null; }
    element.onplaying = () => { log('teacher-start', { rate: element.playbackRate }); callbacks.onStart?.(); };
    element.onended = () => { log('teacher-end'); callbacks.onEnd?.(); };
    element.onerror = () => { log('teacher-error'); callbacks.onError?.(); };
    element.src = url;
    element.preservesPitch = true; element.webkitPreservesPitch = true; element.mozPreservesPitch = true; // keep tones and pitch
    element.defaultPlaybackRate = element.playbackRate = teacherRate(current.speed);
    const attempt = element.play();
    attempt?.catch?.(error => { if (error?.name === 'NotAllowedError') blocked = true; log('teacher-play-rejected', { name: error?.name }); callbacks.onError?.(); });
    return element;
  }
  const speakPrompt = (text, callbacks) => speak(text, { lang: current.lang, speed: current.speed, win, ...callbacks,
    onVoice: voice => log('speech-voice', voice), onStart: () => { log('speech-start'); callbacks.onStart?.(); },
    onEnd: () => { log('speech-end'); callbacks.onEnd?.(); } });

  const base = createAudioPlayer({
    // English prompts have no Teacher Voice; Chinese prompts look up the item's recording.
    getVoice: entry => entry.lang === 'en' ? '' : loadVoice(entry),
    playTeacherVoice, speakMandarin: speakPrompt, canUseAiVoice: () => canSpeak(win),
    stopAi: () => { try { win.speechSynthesis?.cancel(); } catch {} },
    onStatus: status => {
      log('status', { kind: status.kind });
      if (!pending) return;
      if (status.kind === 'ready') settle('ended');
      else if (status.kind === 'error') settle(blocked ? 'blocked' : 'error');
    },
    onPlaybackStart: kind => log('playback-source', { kind })
  });
  function settle(result) { const p = pending; pending = null; p?.resolve(result); }

  // A playback entry for the shared player. English prompts speak the English words; aiEnabled (a Mandarin setting)
  // does not block English speech (Phase A D-5 recommendation).
  const entryFor = (item, prompt) => prompt.lang === 'zh'
    ? { key: item.key, setId: item.setId, id: item.id, chinese: prompt.text, aiEnabled: item.aiEnabled !== false, lang: 'zh' }
    : { key: `${item.key}|en`, setId: item.setId, id: item.id, chinese: prompt.text, aiEnabled: true, lang: 'en' };

  function sayHint(hint) {
    return new Promise(resolve => {
      current = { ...current, lang: 'en' };
      const done = () => resolve();
      const u = speak(hint, { lang: 'en', speed: current.speed, win, onEnd: done, onError: done, onUnavailable: done, onVoice: v => log('hint-voice', v) });
      if (!u) done();
    });
  }

  return {
    // Must run inside the Start Dictation tap (and any later "Continue" tap).
    unlock() {
      blocked = false;
      try { if (element) { element.src = silentWavUrl(); element.play()?.catch?.(() => {}); } } catch {}
      try { if (canSpeak(win)) { const u = new win.SpeechSynthesisUtterance(' '); u.volume = 0; win.speechSynthesis.speak(u); } } catch {}
      log('unlock');
    },
    prepare(item, prompt) { base.prepare(entryFor(item, prompt)); },
    isReady(item, prompt) { return base.isReady(entryFor(item, prompt)); },
    /** @returns {Promise<'ended'|'error'|'blocked'|'cancelled'>} */
    async play(item, prompt, rep) {
      settle('cancelled');
      const id = ++playId;
      blocked = false;
      current = { lang: prompt.lang, speed: rep.speed };
      log('play', { key: item.key, lang: prompt.lang, speed: rep.speed, rep: rep.id });
      const result = await new Promise(resolve => { pending = { resolve }; base.play(entryFor(item, prompt)); });
      if (result === 'ended' && prompt.hint) { await sayHint(prompt.hint); if (id !== playId) return 'cancelled'; }
      return result;
    },
    cancel() { playId++; base.cancel(); settle('cancelled'); }
  };
}
