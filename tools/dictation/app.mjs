// Dictation v0.1: the page itself, from setup to dictation, checking, practice and Learning Summary. No sign-in, no uploads.
// Reuses, unchanged: Listening Core's Production-locked vocabulary store and Teacher Voice lookup, its iPad-verified
// audio player, the shared AI Voice (Tingting) and Bingo Solo's Listening Break guard.
import { getSets } from '../listening-core/shared/js/vocabulary-store.js';
import { loadVoice } from '../listening-core/library.mjs';
import { createAudioPlayer } from '../listening-core/audio-player.mjs';
import { canUseAiVoice, playTeacherVoice } from '../listening-core/shared/js/audio.js';
import { createListenGuard } from '../bingo-board/listen-guard.mjs';
import { displayPinyin, displayHanzi, displayEnglish } from '../vocabulary-games-core/vocabulary.mjs';
import { dictationCatalogue, buildPool, spokenPrompt, dictationOrder, newSeed } from './model/pool.mjs';
import { MODES, WRITE_SECONDS, SESSION_MS } from './model/modes.mjs';
import { createSequencer, REPETITIONS, TIMING } from './model/sequencer.mjs';
import { createSession, reduce, dictatedCount, isExpired, initialCounts, unresolvedKeys, improvedKeys, answerKeys } from './model/session.mjs?v=dictation-h1';
import { answerCards } from './model/answers.mjs?v=dictation-h1';
import { remainingMs, clockState, formatClock } from './model/clock.mjs';
import { safeSessionStorage, saveSession, loadSession, clearSession } from './model/persist.mjs';
import { createSummaryPanel } from './summary-panel.mjs?v=dictation-h1';
import { reviewChoices } from './model/review.mjs?v=dictation-h1';
import { createDictationPlayer } from './audio/dictation-player.mjs?v=dictation-h1';
import { chooseVoice, voicesNow, speak, cancelSpeech } from './audio/voices.mjs?v=dictation-h1';
import { YEAR_LEVELS, yearName, setupView, toggleSet, toggleYear, normaliseSelection, selectionFromParams, selectionToParams, modeForHear } from './model/setup.mjs?v=dictation-h1';

// Device diagnostics (?diag=1): an on-page event log for the iPad device spike. Never stored or sent anywhere.
const DIAG = new URLSearchParams(location.search).get('diag') === '1';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let sets = [], loading = false, view = null;
let selection = selectionFromParams(new URLSearchParams(location.search));

// ---------- Listening (browse only in Phase B) ----------
// Same thresholds as Bingo Solo and Build the Great Wall (Owner D-10); Dictation keeps its own break.
export const DICTATION_BREAK_KEY = 'tmr-dictation-listen-break-until';
const guard = createListenGuard({ config: { STORAGE_KEY: DICTATION_BREAK_KEY, ...globalThis.__TMR_LISTEN_GUARD_CONFIG__ } });
let breakTimer = null, playingKey = null;
const player = createAudioPlayer({ getVoice: loadVoice, canUseAiVoice, playTeacherVoice,
  speakMandarin: (text, callbacks) => speak(text, { lang: 'zh', ...callbacks }), // same voice and speed as the shared one
  stopAi: () => cancelSpeech(),
  onStatus: status => {
    $('audio-status').textContent = status.message;
    if (status.kind === 'ready' || status.kind === 'error') markPlaying(null);
  } });

function markPlaying(key) {
  playingKey = key;
  for (const button of document.querySelectorAll('[data-listen]')) button.classList.toggle('playing', button.dataset.listen === key);
}
function tickBreak() {
  const active = guard.active();
  for (const el of document.querySelectorAll('.js-break')) el.hidden = !active;
  $('review-listen').disabled = active;
  $('browse-list').classList.toggle('resting', active);
  if (active) {
    const s = Math.ceil(guard.remainingMs() / 1000);
    for (const el of document.querySelectorAll('.js-break-time')) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (breakTimer === null) breakTimer = setInterval(tickBreak, 250);
  } else if (breakTimer !== null) { clearInterval(breakTimer); breakTimer = null; }
}
// A deliberate Listen tap: counted by the guard. Automatic playback (Phase C) never calls this.
function listen(key) {
  const entry = view?.pool.items.find(item => item.key === key);
  if (!entry) return;
  const verdict = guard.tap();
  if (verdict !== 'allowed') { player.cancel(); markPlaying(null); tickBreak(); $('listening-break').scrollIntoView({ block: 'nearest' }); return; }
  markPlaying(key);
  player.play(entry); // starts inside the tap when the Teacher Voice lookup is already known (iPad Safari)
}

// ---------- Setup ----------
function chip(label, pressed, value) {
  return `<button type="button" class="year-chip" data-year="${value}" aria-pressed="${pressed}">${esc(label)}</button>`;
}
function setCard(set, checked, disabled) {
  const cover = set.cover ? `<img src="${esc(set.cover)}" alt="" loading="lazy" decoding="async">` : `<span class="cover-fallback" lang="zh-Hans" aria-hidden="true">文</span>`;
  return `<label class="set-card${checked ? ' chosen' : ''}${disabled ? ' full' : ''}">
    <input type="checkbox" name="set" value="${esc(set.id)}" ${checked ? 'checked' : ''}>
    <span class="set-cover">${cover}</span>
    <span class="set-text"><strong>${esc(set.title)}</strong>${set.chineseTitle ? `<span lang="zh-Hans">${esc(set.chineseTitle)}</span>` : ''}<small>${set.items.length} words</small></span>
  </label>`;
}

function render() {
  const focused = document.activeElement?.matches?.('#setup input') ? { name: document.activeElement.name, value: document.activeElement.value } : null;
  view = setupView(sets, selection);
  // Until the catalogue has loaded, keep the requested sets (from the URL) instead of dropping them as unknown.
  if (sets.length) selection = view.selection;
  const chosen = new Set(selection.setIds), full = selection.setIds.length >= 2;

  $('year-filter').innerHTML = chip('All', !selection.years.length, 'all') + YEAR_LEVELS.map(y => chip(yearName(y), selection.years.includes(y), y)).join('');
  $('set-picker').setAttribute('aria-busy', String(loading));
  $('set-picker').innerHTML = !sets.length ? `<p class="help">${loading ? 'Loading…' : ''}</p>`
    : !view.groups.length ? '<p class="help">No Vocabulary Sets for these year levels yet.</p>'
    : view.groups.map((g, i) => `<div class="set-group" role="group" aria-labelledby="set-group-${i}"><p class="set-group-title" id="set-group-${i}">${esc(g.label)}</p>
      <div class="set-cards">${g.sets.map(s => setCard(s, chosen.has(s.id), full && !chosen.has(s.id))).join('')}</div></div>`).join('');

  $('chosen-sets').innerHTML = view.chosenSets.map(s => `<span class="chosen-chip"><span>${esc(s.title)}</span><button type="button" class="chip-remove" data-remove="${esc(s.id)}" aria-label="Remove ${esc(s.title)}">✕</button></span>`).join('');
  $('exclusions').innerHTML = view.exclusionLines.map(line => `<p>${esc(line)}</p>`).join('');
  $('browse').hidden = !view.ready;

  // Practice Mode: what the student hears, then the written answers offered for it.
  const current = view.modes.find(m => m.selected);
  const options = (list, chosenValue) => list.map(([value, text]) => `<option value="${esc(value)}"${value === chosenValue ? ' selected' : ''}>${esc(text)}</option>`).join('');
  $('mode-hear').innerHTML = options([...new Set(view.modes.map(m => m.hear))].map(h => [h, h]), current.hear);
  $('mode-write').innerHTML = options(view.modes.filter(m => m.hear === current.hear).map(m => [m.modeId, m.write]), current.modeId);
  $('write-time').innerHTML = '<legend class="field-label">Writing time (seconds)</legend>' + WRITE_SECONDS.map(s => `
    <label class="time-option"><input type="radio" name="write" value="${s}" ${s === selection.writeSeconds ? 'checked' : ''}><span>${s}</span></label>`).join('');

  $('config-status').textContent = view.message;
  $('time-note').hidden = !view.timeNote; $('time-note').textContent = view.timeNote;
  $('start').disabled = loading || !view.ready;
  if (sets.length) history.replaceState(null, '', `?${selectionToParams(selection)}${DIAG ? '&diag=1' : ''}`);
  if (focused) [...document.querySelectorAll('#setup input')].find(i => i.name === focused.name && i.value === focused.value)?.focus({ preventScroll: true });
}

function refuse(message) {
  $('set-refused').textContent = message; $('set-refused').hidden = !message;
}

// Loading messages appear only when something went wrong.
function problem(message) { $('load-status').textContent = message; $('load-problem').hidden = !message; }

async function refreshCatalogue() {
  if (loading) return;
  loading = true; $('reload').disabled = true; $('start').disabled = true;
  problem('');
  render();
  try {
    let timer;
    const raw = await Promise.race([getSets(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 15000); })]).finally(() => clearTimeout(timer));
    sets = dictationCatalogue(raw).sets;
    problem(sets.length ? '' : 'No Vocabulary Sets are available yet.');
  } catch {
    problem('Vocabulary could not be loaded. Check your connection and try again.');
  } finally {
    loading = false; $('reload').disabled = false;
    selection = normaliseSelection(sets, selection);
    render();
    if (!session && sets.length) restoreSession();
  }
}

// ---------- Browse (not timed) ----------
function openBrowse() {
  if (!view?.ready) return;
  $('browse-list').innerHTML = view.pool.items.map((item, i) => `
    <li class="browse-item">
      <span class="browse-number">${i + 1}</span>
      ${item.image ? `<img class="browse-picture" src="${esc(item.image)}" alt="" loading="lazy" decoding="async">` : '<span class="browse-picture empty" aria-hidden="true"></span>'}
      <span class="browse-words"><span class="browse-hanzi" lang="zh-Hans">${esc(displayHanzi(item.chinese))}</span>
        <span class="browse-pinyin" lang="zh-Latn-pinyin">${esc(displayPinyin(item.pinyin))}</span>
        <span class="browse-english">${esc(displayEnglish(item.english))}</span></span>
      <button type="button" class="listen-small" data-listen="${esc(item.key)}" aria-label="Listen to ${esc(displayHanzi(item.chinese))}"><span aria-hidden="true">▶</span> Listen</button>
    </li>`).join('');
  view.pool.items.forEach(item => player.prepare(item)); // look up Teacher Voice ahead, so a tap can play at once
  $('setup').hidden = true; $('browse-panel').hidden = false;
  tickBreak();
  window.scrollTo(0, 0); $('browse-title').focus({ preventScroll: true });
}
function closeBrowse() {
  player.cancel(); markPlaying(null); $('audio-status').textContent = '';
  $('browse-panel').hidden = true; $('setup').hidden = false;
  $('browse').focus({ preventScroll: true });
}

// ---------- Dictation session (Phase C) ----------
// The 15-minute session starts at the "I'm ready" tap, after the Start Dictation reminder page. Its deadline is absolute and stored with the session,
// so pausing, refreshing or switching tabs cannot extend it. A test harness may shorten (never lengthen) the limit.
const TEST = globalThis.__TMR_DICTATION_TEST__ || {};
const SESSION_LIMIT_MS = Math.min(SESSION_MS, Number(TEST.sessionMs) || SESSION_MS);
const SEQ_TIMING = { ...TIMING, ...(TEST.timing || {}) };
const storage = safeSessionStorage();
const SCREENS = ['setup', 'ready-screen', 'browse-panel', 'resume-screen', 'dictation', 'answers', 'review', 'finished'];
let session = null, run = null, items = new Map(), monoDeadline = null, clockTimer = null, autoPaused = false, audioUnlocked = false, reviewPlay = 0, summaryPanel = null;
const diagStart = Date.now();

function log(event, detail) {
  if (!DIAG) return;
  const line = `${((Date.now() - diagStart) / 1000).toFixed(2)}s ${event}${detail ? ' ' + JSON.stringify(detail) : ''}`;
  $('diag-log').textContent = `${line}\n${$('diag-log').textContent}`.slice(0, 20000);
}
const dplayer = createDictationPlayer({ loadVoice, log });

function show(id) {
  for (const screen of SCREENS) $(screen).hidden = screen !== id;
  window.scrollTo(0, 0);
}
function commit(action) { session = reduce(session, action); saveSession(session, storage); }
const itemAt = i => items.get(session.order[i]);
const promptAt = i => spokenPrompt(itemAt(i), session.config.modeId);
function loadItems(config) {
  items = new Map(buildPool(sets, config.setIds, config.modeId).items.map(item => [item.key, item]));
  return session ? session.order.every(key => items.has(key)) : true;
}
function prepareAhead(index) {
  for (let i = index; i < Math.min(session.order.length, index + 3); i++) dplayer.prepare(itemAt(i), promptAt(i));
}

// ----- Session clock -----
function syncMono() { monoDeadline = performance.now() + (session.clock.deadlineAt - Date.now()); }
function remaining() { return remainingMs(session.clock, { now: Date.now(), mono: performance.now(), monoDeadline }); }
function tickClock() {
  if (!session || session.phase === 'ended') return stopClock();
  const ms = remaining(), state = clockState(ms);
  for (const el of document.querySelectorAll('.js-session-time-text')) el.textContent = formatClock(ms);
  for (const el of document.querySelectorAll('.js-session-time')) el.dataset.state = state;
  for (const el of document.querySelectorAll('.js-time-warning')) el.hidden = state !== 'warning';
  if (state === 'ended') onDeadline();
}
function startClock() { stopClock(); tickClock(); clockTimer = setInterval(tickClock, 250); }
function stopClock() { if (clockTimer !== null) clearInterval(clockTimer); clockTimer = null; }
function onDeadline() {
  run?.stop(); dplayer.cancel(); stopClock();
  log('deadline');
  commit({ type: 'deadline' });
  showFinished();
}

// ----- Dictation screen -----
// Beside the countdown: what to write in the chosen Practice Mode (students forget which one they picked).
function renderWritePrompt() {
  $('write-parts').innerHTML = MODES[session.config.modeId].write.split(' + ').map(part => `<strong>${esc(part)}</strong>`).join(' <span class="write-plus">+</span> ');
}
function renderStep(state) {
  const total = session.order.length;
  const progress = `Word ${Math.min(state.index + 1, total)} of ${total}`;
  if ($('word-progress').textContent !== progress) $('word-progress').textContent = progress;
  const writing = state.step === 'writing';
  [...$('reps').children].forEach((li, i) => {
    const gapDone = state.step === 'gap' || (state.paused && state.pausedStep === 'gap');
    li.classList.toggle('done', writing || i < state.rep || (gapDone && i === state.rep));
    li.classList.toggle('active', !writing && !state.paused && i === state.rep && ['playing', 'starting'].includes(state.step));
  });
  $('listening-visual').hidden = writing;
  $('listening-visual').classList.toggle('live', state.step === 'playing' && !state.paused);
  $('write-visual').hidden = !writing;
  const seconds = Math.ceil(state.writingRemainingMs / 1000);
  $('countdown-text').textContent = String(seconds);
  $('countdown').style.setProperty('--left', String(state.writingRemainingMs / (session.config.writeSeconds * 1000)));
  const slow = REPETITIONS[state.rep]?.speed === 'slow';
  const text = state.paused ? 'Paused. The session clock keeps running. Tap Resume when you are ready.'
    : state.step === 'playing' ? (slow ? 'Listen slowly…' : state.rep === 2 ? 'Listen one more time…' : 'Listen…')
    : state.step === 'gap' ? 'Get ready to listen again…'
    : state.step === 'between' ? `Get ready for word ${state.index + 1}…`
    : writing ? `Write ${MODES[session.config.modeId].write}.`
    : state.step === 'starting' ? 'Listen…' : '';
  $('step-text').textContent = text;
  // While writing, the reminder beside the countdown says it; this line is then for screen readers only.
  $('step-text').classList.toggle('sr-only', writing && !state.paused);
  $('trouble').hidden = state.step !== 'failed';
  if (state.step === 'failed') $('trouble-text').textContent = 'The sound did not play. Check the volume, then try again, or go to the next word.';
  $('tap-continue').hidden = state.step !== 'needs-tap';
  $('pause').textContent = state.paused ? 'Resume' : 'Pause';
  $('pause').disabled = ['failed', 'needs-tap', 'done', 'stopped'].includes(state.step);
  $('next').textContent = state.index + 1 >= total ? 'Finish the last word →' : 'Next word →';
}

function enterDictation(index) {
  show('dictation'); renderWritePrompt();
  $('dictation-title').focus({ preventScroll: true });
  startClock();
  run = createSequencer({ count: session.order.length, writeMs: session.config.writeSeconds * 1000, timing: SEQ_TIMING,
    play: (i, rep) => dplayer.play(itemAt(i), promptAt(i), rep),
    cancelAudio: () => dplayer.cancel(),
    onChange: state => { log('step', { index: state.index, step: state.step, rep: state.rep, paused: state.paused }); renderStep(state); },
    onDictated: i => commit({ type: 'dictated', key: session.order[i] }),
    onWord: i => { commit({ type: 'cursor', index: i }); prepareAhead(i); },
    onFinished: () => { commit({ type: 'dictationDone' }); showFinished(); } });
  run.start(index);
}

// Start Dictation first shows what to get ready. Nothing is timed until the student taps "I'm ready".
function openReady() {
  if (!view?.start || session) return;
  show('ready-screen'); $('ready-title').focus({ preventScroll: true });
}
// Must be called from the "I'm ready" tap: unlocking audio needs the student's gesture (iPad Safari).
function startDictation() {
  if (!view?.start || session) return;
  audioUnlocked = true;
  dplayer.unlock();
  const pool = buildPool(sets, view.start.setIds, view.start.modeId);
  const seed = newSeed();
  session = createSession({ config: view.start, order: dictationOrder(pool.items, seed), seed, now: Date.now(), limitMs: SESSION_LIMIT_MS });
  saveSession(session, storage);
  loadItems(session.config); syncMono();
  if (DIAG) log('voices', { zh: chooseVoice('zh', voicesNow())?.name || '(none)', en: chooseVoice('en', voicesNow())?.name || '(none)', count: voicesNow().length });
  enterDictation(0);
}

// ---------- Answers and self-assessment (Phase D) ----------
// Cards are built once; ticking only updates the session, so focus and scrolling stay where the student is.
const words = n => `${n} ${n === 1 ? 'word' : 'words'}`;
const langOf = part => part === 'hanzi' ? ' lang="zh-Hans"' : part === 'pinyin' ? ' lang="zh-Latn-pinyin"' : '';
function renderTickProgress() {
  const parts = MODES[session.config.modeId].parts, keys = answerKeys(session), total = keys.length;
  const done = keys.filter(key => parts.every(part => session.items[key].initial.parts[part])).length;
  for (const card of document.querySelectorAll('#answer-list [data-card]')) card.classList.toggle('ticked', parts.every(part => session.items[card.dataset.card].initial.parts[part]));
  $('tick-progress').textContent = `${done} of ${total} correct`;
}
function showAnswers() {
  commit({ type: 'showAnswers' });
  const several = MODES[session.config.modeId].parts.length > 1;
  $('answers-help').textContent = `Look at your paper or whiteboard. Tick ${several ? 'each part' : 'each answer'} you wrote correctly. Words with ${several ? 'a missing tick' : 'no tick'} are kept for practice.`;
  $('answer-list').classList.toggle('several', several);
  const shown = new Set(answerKeys(session));
  $('answer-list').innerHTML = answerCards(session.order.map(key => items.get(key)), session.config.modeId).filter(card => shown.has(card.key)).map(card => `
    <li class="answer-card" data-card="${esc(card.key)}"><span class="answer-number" aria-hidden="true">${card.number}</span>
      <div class="answer-body">
        ${card.parts.map(p => `<label class="answer-part"><input type="checkbox" data-key="${esc(card.key)}" data-part="${p.part}" ${session.items[card.key].initial.parts[p.part] ? 'checked' : ''} aria-label="Word ${card.number}, ${p.label}: ${esc(p.text)}. I wrote this correctly">
          <span class="answer-text">${several ? `<small>${p.label}</small>` : ''}<strong class="answer-${p.part}"${langOf(p.part)}>${esc(p.text)}</strong></span></label>`).join('')}
        ${card.context.length ? `<p class="answer-context">${card.context.map(c => `<span${langOf(c.field)}>${esc(c.text)}</span>`).join(' · ')}</p>` : ''}
        ${card.also.length ? `<p class="answer-also">Also correct: ${card.also.map(esc).join(' or ')}</p>` : ''}
      </div></li>`).join('');
  renderTickProgress();
  show('answers'); startClock();
  if (session.phase === 'checking') $('answers-title').focus({ preventScroll: true });
}
function confirmChecks() {
  tickClock(); // a deadline that has just passed wins
  if (session?.phase !== 'checking') return;
  commit({ type: 'confirmChecks', now: Date.now() }); showFinished();
}

// ---------- Review Practice and Focus Practice (Phase E) ----------
// Each word: listen and choose → listen and write → check. The word is read once, automatically, at the first two steps.
const reviewItem = () => items.get(session.review.queue[session.review.index]);
const partText = p => `<span class="answer-${p.part}"${langOf(p.part)}>${esc(p.text)}</span>`;
const choicesNow = () => reviewChoices([...items.values()], reviewItem().key, { modeId: session.config.modeId, seed: session.seed, round: session.review.round });

async function playReview() {
  const id = ++reviewPlay, item = reviewItem();
  $('review-audio-status').textContent = 'Listen…';
  const result = await dplayer.play(item, spokenPrompt(item, session.config.modeId), { id: 'review', speed: 'normal' });
  if (id !== reviewPlay || session?.phase !== 'reviewing') return;
  $('review-audio-status').textContent = result === 'ended' ? '' : result === 'error' ? 'The sound did not play. Check the volume, then tap Listen again.' : 'Tap Listen again to hear the word.';
}
function stopReviewAudio() { reviewPlay++; dplayer.cancel(); $('review-audio-status').textContent = 'Tap Listen again to hear the word.'; }
// The student's own tap: the only review playback the Listening Break counts.
function listenAgain() {
  if (session?.phase !== 'reviewing') return;
  if (guard.tap() !== 'allowed') { stopReviewAudio(); $('review-audio-status').textContent = ''; tickBreak(); return; }
  if (!audioUnlocked) { dplayer.unlock(); audioUnlocked = true; }
  playReview();
}
function startRound() {
  tickClock();
  if (!session || session.phase === 'ended') return;
  if (!audioUnlocked) { dplayer.unlock(); audioUnlocked = true; }
  commit({ type: 'startRound' }); openReview();
}
function openReview({ autoplay = true } = {}) {
  show('review'); startClock(); tickBreak();
  if (session.phase === 'reviewing') enterReviewStep(autoplay);
}
function enterReviewStep(autoplay = true) {
  const { review } = session;
  if (review.step === 'choose' && choicesNow().length < 2) commit({ type: 'toWrite', noChoices: true });
  for (const key of review.queue.slice(review.index, review.index + 3)) dplayer.prepare(items.get(key), spokenPrompt(items.get(key), session.config.modeId));
  renderReview();
  window.scrollTo(0, 0); $('review-title').focus({ preventScroll: true });
  if (session.review.step === 'check') { reviewPlay++; dplayer.cancel(); $('review-audio-status').textContent = ''; }
  else if (autoplay) playReview(); else stopReviewAudio();
}
function renderReview() {
  const { round, queue, index, step, wrong, chosen } = session.review, mode = MODES[session.config.modeId];
  $('review-title').innerHTML = round === 1 ? 'Review Practice <span lang="zh-Hans">复习</span>' : `Focus Practice <span lang="zh-Hans">重点练习</span> <small>Round ${round}</small>`;
  $('review-progress').textContent = `Word ${index + 1} of ${queue.length}`;
  const at = ['choose', 'write', 'check'].indexOf(step);
  [...$('review-steps').children].forEach((li, i) => { li.classList.toggle('done', i < at); li.classList.toggle('active', i === at); });
  $('review-text').textContent = step === 'choose' ? (chosen ? 'Yes, that’s it!' : wrong.length ? 'Not that one. Listen and try again.' : 'Listen and choose the answer.')
    : step === 'write' ? 'Listen again and write it on your own.' : 'Check your answer.';
  $('review-audio').hidden = step === 'check';
  $('review-choices').hidden = step !== 'choose';
  if (step === 'choose') $('review-choices').innerHTML = choicesNow().map(choice => {
    const no = wrong.includes(choice.key), yes = chosen && choice.key === queue[index];
    return `<button type="button" class="review-choice${no ? ' wrong' : yes ? ' right' : ''}" data-choice="${esc(choice.key)}" ${no || chosen ? 'disabled' : ''}>${choice.parts.map(partText).join('')}${no ? '<small>Not this one</small>' : yes ? '<small>✓ Correct</small>' : ''}</button>`;
  }).join('');
  else $('review-choices').innerHTML = ''; // hidden answers are not left in the page
  $('review-write').hidden = step !== 'write';
  $('review-write').innerHTML = `<span class="write-prompt-label">Write</span> ${mode.write.split(' + ').map(part => `<strong>${esc(part)}</strong>`).join(' <span class="write-plus">+</span> ')}`;
  $('review-answer').hidden = step !== 'check';
  if (step === 'check') {
    const card = answerCards([...items.values()], session.config.modeId).find(c => c.key === queue[index]), several = card.parts.length > 1;
    $('review-answer').innerHTML = `${card.parts.map(p => `<p class="review-answer-part">${several ? `<small>${p.label}</small>` : ''}${partText(p)}</p>`).join('')}
      ${card.context.length ? `<p class="answer-context">${card.context.map(c => `<span${langOf(c.field)}>${esc(c.text)}</span>`).join(' · ')}</p>` : ''}
      ${card.also.length ? `<p class="answer-also">Also correct: ${card.also.map(esc).join(' or ')}</p>` : ''}
      ${several ? '<p class="help center">Choose “I got it right” only if every part is right.</p>' : ''}`;
  } else $('review-answer').innerHTML = '';
  $('review-to-write').hidden = !(step === 'choose' && chosen);
  $('review-ready').hidden = step !== 'write';
  $('review-yes').hidden = $('review-no').hidden = step !== 'check';
}
function reviewAction(action) {
  tickClock(); // a deadline that has just passed wins
  if (session?.phase !== 'reviewing') return;
  const before = session.review;
  commit(action);
  if (session.phase !== 'reviewing') { showFinished(); return; }
  if (session.review.step !== before.step || session.review.index !== before.index) enterReviewStep();
  else { renderReview(); if (session.review.chosen) $('review-to-write').focus({ preventScroll: true }); }
}

function showFinished() {
  stopClock(); run?.stop(); run = null; reviewPlay++; dplayer.cancel(); closeConfirm();
  const total = session.order.length, heard = dictatedCount(session), count = initialCounts(session), left = unresolvedKeys(session), improved = improvedKeys(session).length;
  const open = session.phase !== 'ended';
  const reason = !open ? session.clock.endReason : ['review-offer', 'round-end'].includes(session.phase) ? session.phase : session.stoppedEarly ? 'stopped' : 'done';
  const titles = { done: 'All words done! <span lang="zh-Hans">全部完成！</span>', deadline: 'Time’s up <span lang="zh-Hans">时间到</span>',
    'finished-early': 'You finished early', stopped: 'You finished early', 'review-offer': 'Good checking! <span lang="zh-Hans">检查好了</span>',
    'round-end': 'Good practice! <span lang="zh-Hans">练得好！</span>',
    mastered: 'Well done! <span lang="zh-Hans">太棒了！</span>', checked: 'Well done! <span lang="zh-Hans">太棒了！</span>' };
  const listened = heard === total ? `You listened to all ${words(total)}.` : `You listened to ${heard} of ${words(total)}.`;
  const notAssessed = count.unassessed ? ` ${words(count.unassessed)} not assessed.` : '';
  const firstTime = `${words(count.correct)} correct the first time`, practised = `${words(improved)} improved through practice`;
  const summaries = { done: listened, stopped: listened, mastered: total === 1 ? 'You wrote the word correctly.' : `You wrote all ${words(total)} correctly.`,
    checked: `You wrote ${words(count.correct)} correctly.${notAssessed}`,
    'review-offer': `${words(count.correct)} correct · ${words(count.incorrect)} to practise.${notAssessed}`,
    'round-end': `${improved ? `${practised} · ` : ''}${words(left.length)} still to practise.` };
  if (improved && (reason === 'mastered' || reason === 'checked')) summaries[reason] = `${firstTime} · ${practised}.${notAssessed}`;
  else if (!open && !summaries[reason] && (improved || left.length)) summaries[reason] = `${firstTime}${improved ? ` · ${practised}` : ''}${left.length ? ` · ${words(left.length)} still to practise` : ''}.${notAssessed}`;
  $('finished-title').innerHTML = titles[reason];
  $('finished-summary').textContent = summaries[reason] || `${listened}${count.correct ? ` You ticked ${words(count.correct)} as correct.` : ''}`;
  $('finished-next').textContent = reason === 'done' ? 'Your answers are ready to be revealed. Get your paper or whiteboard ready to check your work.'
    : reason === 'stopped' ? 'Now check the words you have done. Get your paper or whiteboard ready.'
    : reason === 'review-offer' ? 'Would you like to practise these words now?'
    : reason === 'round-end' ? 'Would you like to keep practising?'
    : 'Everything you have done is kept. Now make your Learning Summary.';
  const practise = left.map(key => items.get(key)).filter(Boolean);
  $('practise').hidden = !practise.length;
  $('practise-list').innerHTML = practise.map(item => `<li><strong lang="zh-Hans">${esc(displayHanzi(item.chinese))}</strong> <span lang="zh-Latn-pinyin">${esc(displayPinyin(item.pinyin))}</span> <span>${esc(displayEnglish(item.english))}</span></li>`).join('');
  const reveal = reason === 'done' || reason === 'stopped';
  $('show-answers').hidden = !reveal;
  const offer = reason === 'review-offer' || reason === 'round-end';
  $('start-review').hidden = !offer; $('change-ticks').hidden = reason !== 'review-offer';
  $('start-review').textContent = reason === 'round-end' ? `Keep practising ${words(left.length)}` : `Practise ${left.length === 1 ? 'this word' : 'these words'}`;
  $('make-summary').hidden = reveal;
  $('make-summary').className = offer ? 'secondary-button' : 'primary-button';
  $('finished-clock').hidden = !open;
  for (const el of document.querySelectorAll('.js-time-warning')) el.hidden = true;
  show('finished');
  $('finished-title').focus({ preventScroll: true });
  if (open) startClock(); // checking and review are inside the 15 minutes
}

// ---------- Learning Summary (Phase F) ----------
// Choosing the summary ends the session, so its time and results no longer change; making it has no time limit.
function makeSummary() {
  if (session?.phase !== 'ended') {
    tickClock(); // a deadline that has just passed wins
    if (session.phase !== 'ended') { commit({ type: 'finishEarly', now: Date.now() }); showFinished(); }
  }
  summaryPanel ||= createSummaryPanel({ session, items, sets, onNew: newDictation, onHide: () => $('make-summary').focus({ preventScroll: true }) });
  summaryPanel.show();
}

function newDictation() {
  summaryPanel?.close(); summaryPanel = null;
  run?.stop(); run = null; dplayer.cancel(); stopClock();
  clearSession(storage); session = null; autoPaused = false;
  show('setup'); render();
}

// Refresh recovery: called once the catalogue has loaded.
function restoreSession() {
  const stored = loadSession(storage, { now: Date.now(), knownSetIds: new Set(sets.map(s => s.id)) });
  if (!stored) return;
  session = stored;
  if (!loadItems(session.config)) { clearSession(storage); session = null; return; } // the vocabulary changed underneath
  syncMono();
  if (isExpired(session, Date.now())) commit({ type: 'deadline' });
  if (session.phase === 'checking') { showAnswers(); return; }
  if (session.phase === 'reviewing') { openReview({ autoplay: false }); return; } // sound needs a tap after a refresh
  if (session.phase !== 'dictating') { showFinished(); return; }
  const index = Math.min(session.cursor.index, session.order.length - 1);
  $('resume-summary').textContent = `You were on word ${index + 1} of ${session.order.length}. You have ${formatClock(remaining())} left.`;
  show('resume-screen');
  $('resume-title').focus({ preventScroll: true });
}

// While dictating, finishing early goes on to the answers of the words already heard; otherwise it ends the session.
const wordsToCheck = () => session.phase === 'dictating' ? answerKeys(session).length : 0;
function finishEarly() {
  tickClock(); // a deadline that has just passed wins
  if (!session || session.phase === 'ended') return;
  run?.stop(); dplayer.cancel();
  commit(wordsToCheck() ? { type: 'stopDictation' } : { type: 'finishEarly', now: Date.now() });
  closeConfirm(); showFinished();
}
function openConfirm() {
  run?.pause(); if (session.phase === 'reviewing') stopReviewAudio();
  const n = wordsToCheck();
  $('confirm-text').textContent = n ? `The listening stops now. Next, you can check ${n === 1 ? 'the first word' : `the first ${words(n)}`}. The other words are not marked wrong: they are shown as not assessed.`
    : session.phase === 'reviewing' ? 'Your session ends now and you can make your Learning Summary. Words you have not got right yet stay on your practice list.'
    : 'Your session ends now and you can make your Learning Summary. Words you have not checked are not marked wrong: they are shown as not assessed.';
  $('confirm-finish').hidden = false; $('confirm-no').focus(); }
function closeConfirm() { $('confirm-finish').hidden = true; }

// ---------- Events ----------
$('year-filter').addEventListener('click', e => {
  const button = e.target.closest('[data-year]'); if (!button) return;
  selection = toggleYear(selection, button.dataset.year === 'all' ? 'all' : Number(button.dataset.year));
  render();
});
$('set-picker').addEventListener('change', e => {
  if (e.target.name !== 'set') return;
  const result = toggleSet(selection, e.target.value);
  refuse(result.message);
  if (result.refused) e.target.checked = false;
  selection = result.selection; render();
});
$('chosen-sets').addEventListener('click', e => {
  const button = e.target.closest('[data-remove]'); if (!button) return;
  selection = toggleSet(selection, button.dataset.remove).selection; refuse(''); render();
});
$('mode-hear').addEventListener('change', e => { selection = { ...selection, modeId: modeForHear(e.target.value, selection.modeId) }; render(); });
$('mode-write').addEventListener('change', e => { selection = { ...selection, modeId: e.target.value }; render(); });
$('write-time').addEventListener('change', e => { if (e.target.name === 'write') { selection = { ...selection, writeSeconds: Number(e.target.value) }; render(); } });
$('reload').addEventListener('click', refreshCatalogue);
$('browse').addEventListener('click', openBrowse);
$('browse-back').addEventListener('click', closeBrowse);
$('browse-done').addEventListener('click', closeBrowse);
$('browse-list').addEventListener('click', e => { const button = e.target.closest('[data-listen]'); if (button) listen(button.dataset.listen); });
$('start').addEventListener('click', openReady);
$('ready-start').addEventListener('click', startDictation);
$('ready-back').addEventListener('click', () => { show('setup'); $('start').focus({ preventScroll: true }); });
$('pause').addEventListener('click', () => { if (!run) return; autoPaused = false; if (run.state.paused) run.resume(); else run.pause(); });
$('next').addEventListener('click', () => run?.next());
$('tap-continue').addEventListener('click', () => { dplayer.unlock(); audioUnlocked = true; run?.resume(); });
$('trouble-retry').addEventListener('click', () => { dplayer.unlock(); audioUnlocked = true; run?.retry(); });
$('finish-early').addEventListener('click', openConfirm);
$('confirm-no').addEventListener('click', () => { closeConfirm(); run?.resume(); });
$('confirm-yes').addEventListener('click', finishEarly);
$('confirm-finish').addEventListener('keydown', e => { if (e.key === 'Escape') { closeConfirm(); run?.resume(); } });
$('resume-continue').addEventListener('click', () => { dplayer.unlock(); audioUnlocked = true; syncMono(); enterDictation(Math.min(session.cursor.index, session.order.length - 1)); });
$('resume-new').addEventListener('click', newDictation);
$('finished-new').addEventListener('click', newDictation);
$('show-answers').addEventListener('click', showAnswers);
$('answer-list').addEventListener('change', e => {
  const { key, part } = e.target.dataset; if (!key || session?.phase !== 'checking') return;
  commit({ type: 'tick', key, part, on: e.target.checked }); renderTickProgress();
});
$('confirm-checks').addEventListener('click', confirmChecks);
$('answers-finish').addEventListener('click', openConfirm);
$('change-ticks').addEventListener('click', () => { commit({ type: 'changeTicks' }); showAnswers(); });
$('start-review').addEventListener('click', startRound);
$('review-listen').addEventListener('click', listenAgain);
$('review-choices').addEventListener('click', e => { const button = e.target.closest('[data-choice]'); if (button) reviewAction({ type: 'choose', key: button.dataset.choice }); });
$('review-to-write').addEventListener('click', () => reviewAction({ type: 'toWrite' }));
$('review-ready').addEventListener('click', () => reviewAction({ type: 'readyToCheck' }));
$('review-yes').addEventListener('click', () => reviewAction({ type: 'selfAssess', gotIt: true, now: Date.now() }));
$('review-no').addEventListener('click', () => reviewAction({ type: 'selfAssess', gotIt: false, now: Date.now() }));
$('review-finish').addEventListener('click', openConfirm);
$('make-summary').addEventListener('click', makeSummary);
if (DIAG) $('diagnostics').hidden = false;
window.addEventListener('pagehide', () => { player.cancel(); dplayer.cancel(); });
// Leaving the tab pauses this word's audio and writing time; the session clock keeps running (Owner brief §6).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { player.cancel(); markPlaying(null); if (run && !run.state.paused) { run.pause(); autoPaused = true; } if (session?.phase === 'reviewing' && session.review.step !== 'check') stopReviewAudio(); }
  else { tickBreak(); if (session && session.phase !== 'ended') tickClock(); }
});
window.addEventListener('storage', e => { if (e.key === DICTATION_BREAK_KEY) tickBreak(); });

render();
refreshCatalogue();
