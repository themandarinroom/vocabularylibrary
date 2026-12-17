// Build the Great Wall v0.2 — Solo listening game. No sign-in, no saving, no writes.
import { loadCatalogueWithTimeout, loadVoice } from '../listening-core/library.mjs';
import { listeningPool, yearLabel } from '../listening-core/vocabulary.mjs';
import { LEVELS, LEVEL_ORDER, levelAvailability, supportedLevel, MIN_POOL } from '../listening-core/rounds.mjs';
import { createAudioPlayer } from '../listening-core/audio-player.mjs';
import { canUseAiVoice, speakMandarin, playTeacherVoice } from '../listening-core/shared/js/audio.js';
import { createWallGame, TARGET_BRICKS } from './game.mjs';
import { sceneMarkup, renderStones } from './scene.mjs';
import { SLOTS } from './wall.mjs';
import { REWARDS, assignBoxes, rewardById, VIDEO_SECONDS } from './rewards.mjs';
// Bingo Solo's Production-accepted Listening Break guard, reused unchanged (no copy of its logic).
import { createListenGuard } from '../bingo-board/listen-guard.mjs';
import { DISPLAY, meaningKey, ambiguousMeanings, originalContent, cardContent, promptFor, toggleLabel, meaningSize } from './answer-display.mjs';

const $ = id => document.getElementById(id);
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ADVANCE_MS = 600;      // Same pause as Bingo Solo's iPad-verified auto-advance after a tap.
const CELEBRATE_MS = 2600;
const params = new URLSearchParams(location.search);

let catalogue = [], loading = false;
// ?set=<id> or ?set=<id>,<id>,… preselects one or more published sets.
let chosenSetIds = (params.get('set') || '').split(',').map(id => id.trim()).filter(Boolean), chosenLevel = LEVELS[params.get('level')] ? params.get('level') : 'easy';
let pool = [], entries = new Map(), game = null, heardOnce = false, justPlaced = null, timers = [];
const brokenImages = new Set();
let boxes = [];
// Answer display (original / English): presentation only. Kept for the whole game and for Build Again;
// a game started from the setup screen begins with the original display (pictures or Chinese characters).
let display = DISPLAY.ORIGINAL;

const later = (fn, ms) => { const id = setTimeout(() => { timers = timers.filter(t => t !== id); fn(); }, ms); timers.push(id); return id; };
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

// Listen anti-spam: same thresholds as Bingo Solo (5 deliberate Listen taps in 2 s → 30 s Listening Break).
// Great Wall stores its own break expiry, so a break in one game never locks the other.
// The test harness may pass a shorter config, as in Bingo Solo.
export const GREAT_WALL_BREAK_KEY = 'tmr-great-wall-listen-break-until';
const guard = createListenGuard({ config: { STORAGE_KEY: GREAT_WALL_BREAK_KEY, ...globalThis.__TMR_LISTEN_GUARD_CONFIG__ } });
let audioBusySince = null, breakTimer = null;
const audioBusy = () => audioBusySince !== null && Date.now() - audioBusySince < guard.config.BUSY_MAX_MS;
const onBreak = () => guard.active();
function stopAudio() { player.cancel(); audioBusySince = null; }

const player = createAudioPlayer({ getVoice: loadVoice, canUseAiVoice, speakMandarin, playTeacherVoice,
  stopAi: () => window.speechSynthesis?.cancel(),
  onStatus: status => {
    // Playback is "busy" from the first loading/playing report until it ends or fails (overlapping Listen taps are ignored).
    if (status.kind === 'loading' || status.kind === 'playing') { if (audioBusySince === null) audioBusySince = Date.now(); }
    else audioBusySince = null;
    $('audio-status').textContent = status.message;
    $('listen').classList.toggle('playing', status.kind === 'playing');
    if (status.kind === 'error') { feedback('The sound did not play. Tap Listen to try again.', 'warning'); enableChoices(); }
    else if (status.kind === 'playing') { if ($('feedback').classList.contains('warning')) feedback(''); enableChoices(); }
  }
});

/* ---------- Setup ---------- */
// Each scene gets its own gradient/filter IDs: a hidden SVG's definitions cannot paint a visible one.
[['.hero-scene', 'gwh'], ['#scene', 'gwg'], ['.complete-scene', 'gwc']].forEach(([selector, prefix]) => document.querySelector(selector).insertAdjacentHTML('beforeend', sceneMarkup(prefix)));
renderStones(document.querySelector('.hero-scene .stones'), { placed: [], legal: [] });

// The chosen sets, in catalogue order. Their words are merged into one listening pool; a Chinese
// word that appears in more than one set is asked once (listeningPool keeps the first).
function currentSets() { return catalogue.filter(set => chosenSetIds.includes(set.id)); }
function setPickerDisabled(disabled) {
  $('set-picker').setAttribute('aria-busy', String(disabled));
  $('set-picker').querySelectorAll('input').forEach(input => { input.disabled = disabled; });
}
function updateSetup() {
  const sets = currentSets(), set = sets.length ? sets : null, many = sets.length > 1;
  ({ pool } = listeningPool({ items: sets.flatMap(chosen => chosen.items) }));
  $('set-count').textContent = sets.length ? `${sets.length} set${many ? 's' : ''} selected · ${pool.length} different words` : '';
  const available = levelAvailability(pool.length);
  for (const id of LEVEL_ORDER) {
    const input = document.querySelector(`input[name="level"][value="${id}"]`);
    input.disabled = !available[id];
    input.closest('label').classList.toggle('unavailable', !available[id]);
    document.querySelector(`[data-level-note="${id}"]`).textContent = available[id] ? `${LEVELS[id].choices} choices` : `Needs ${LEVELS[id].choices} different words`;
  }
  const level = supportedLevel(pool.length, chosenLevel);
  let message;
  if (!set) message = catalogue.length ? 'Choose one or more Vocabulary Sets.' : 'No Vocabulary Sets are available yet.';
  else if (!level) message = `${many ? 'These sets have' : 'This set has'} only ${pool.length} different word${pool.length === 1 ? '' : 's'}. Choose ${many ? 'more sets' : 'another set, or add more sets,'} to reach at least ${MIN_POOL}.`;
  else {
    if (level !== chosenLevel) { message = `${many ? 'These sets have' : 'This set has'} ${pool.length} different words, so ${LEVELS[chosenLevel].label} isn’t available. ${LEVELS[level].label} is selected.`; }
    else message = `${pool.length} words ready · ${LEVELS[level].label}, ${LEVELS[level].choices} choices.`;
    document.querySelector(`input[name="level"][value="${level}"]`).checked = true;
  }
  $('config-status').textContent = message;
  $('start').disabled = loading || !set || !level;
  $('set-preview').replaceChildren(...pool.slice(0, 24).map(item => {
    const chip = document.createElement('span'); chip.className = 'word-chip';
    const zh = document.createElement('strong'); zh.lang = 'zh-Hans'; zh.textContent = item.chinese;
    chip.append(zh);
    if (item.english) { const en = document.createElement('small'); en.textContent = item.english; chip.append(en); }
    return chip;
  }));
  if (pool.length > 24) { const more = document.createElement('span'); more.className = 'help'; more.textContent = `+ ${pool.length - 24} more`; $('set-preview').append(more); }
}

async function refreshCatalogue() {
  if (loading) return;
  loading = true; $('reload').disabled = true; $('start').disabled = true; setPickerDisabled(true);
  $('load-status').textContent = 'Loading published vocabulary…';
  try {
    const result = await loadCatalogueWithTimeout();
    catalogue = [...result.sets].filter(set => set.items.length).sort((a, b) => (Number(a.yearLevel) || 0) - (Number(b.yearLevel) || 0) || a.title.localeCompare(b.title));
    chosenSetIds = chosenSetIds.filter(id => catalogue.some(set => set.id === id));
    if (!chosenSetIds.length && catalogue.length) chosenSetIds = [catalogue[0].id];
    const groups = new Map();
    for (const set of catalogue) { const label = yearLabel(set.yearLevel); if (!groups.has(label)) groups.set(label, []); groups.get(label).push(set); }
    $('set-picker').replaceChildren(...[...groups].map(([label, sets]) => {
      const group = document.createElement('div'); group.className = 'set-group'; group.setAttribute('role', 'group');
      const heading = document.createElement('p'); heading.className = 'set-group-title'; heading.textContent = label;
      heading.id = `set-group-${groups.size}-${label.replace(/\W+/g, '-')}`; group.setAttribute('aria-labelledby', heading.id);
      group.append(heading, ...sets.map(set => {
        const option = document.createElement('label'); option.className = 'set-option';
        const box = document.createElement('input'); box.type = 'checkbox'; box.value = set.id; box.checked = chosenSetIds.includes(set.id);
        const name = document.createElement('span'); name.textContent = set.title;
        if (set.chineseTitle) name.append(' ', Object.assign(document.createElement('span'), { lang: 'zh-Hans', textContent: set.chineseTitle }));
        const count = document.createElement('small'); count.textContent = `${listeningPool(set).pool.length} words`;
        option.append(box, name, count);
        return option;
      }));
      return group;
    }));
    setPickerDisabled(!catalogue.length);
    $('load-status').textContent = catalogue.length ? `${catalogue.length} published Vocabulary Sets.` : 'No vocabulary is available right now. Check your connection and tap Reload vocabulary.';
    $('boot-retry').hidden = catalogue.length > 0;
  } catch {
    $('load-status').textContent = 'Could not load the Vocabulary Library. Check your connection and tap Reload vocabulary.';
    setPickerDisabled(!catalogue.length);
  } finally { loading = false; $('reload').disabled = false; updateSetup(); }
}

/* ---------- Game ---------- */
const sceneStones = () => $('scene').querySelector('.stones');
function feedback(message, kind = '') { $('feedback').textContent = message; $('feedback').className = `feedback ${kind}`; }
function enableChoices() { heardOnce = true; document.querySelectorAll('#choices .choice').forEach(button => { if (!button.classList.contains('tried')) button.disabled = false; }); }

function renderProgress() {
  const placed = game.state.placed.length;
  $('progress').replaceChildren(...Array.from({ length: TARGET_BRICKS }, (_, i) => { const pip = document.createElement('span'); pip.className = `pip${i < placed ? ' done' : ''}`; return pip; }));
  $('progress').setAttribute('aria-label', `${placed} of ${TARGET_BRICKS} stones built`);
  $('progress-text').textContent = `${placed} / ${TARGET_BRICKS}`;
}
function renderWall() {
  const { state } = game;
  renderStones(sceneStones(), { placed: state.placed, legal: game.legalSlots(), justPlaced, onPick: placeStone });
  $('scene').classList.toggle('placing', state.phase === 'place');
}
function renderChoices() {
  const { question } = game.state;
  $('choices').className = `choices count-${question.options.length} mode-${question.mode}`;
  $('choices').replaceChildren(...question.options.map((key, index) => {
    const item = entries.get(key);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'choice'; button.dataset.key = key;
    const tried = question.wrong.includes(key);
    if (tried) button.classList.add('tried');
    button.disabled = tried || !heardOnce;
    if (item.english) button.setAttribute('aria-label', `Answer ${index + 1}: ${item.english}`);
    // Every card holds the representations it may show; the display toggle only shows or hides them.
    if (question.mode === 'picture') {
      if (!item.english) button.setAttribute('aria-label', `Answer ${index + 1}: picture`);
      const image = document.createElement('img');
      image.src = item.image; image.alt = ''; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.draggable = false;
      image.addEventListener('error', () => { brokenImages.add(key); game.refreshMode(); renderChoices(); }, { once: true });
      button.append(image);
    }
    if (item.english) {
      const meaning = document.createElement('span'); meaning.className = `meaning ${meaningSize(item.english)}`; meaning.textContent = item.english;
      button.append(meaning);
    }
    if (question.mode !== 'picture') {
      const word = document.createElement('span'); word.className = 'hanzi'; word.lang = 'zh-Hans'; word.textContent = item.chinese;
      button.append(word);
    }
    button.addEventListener('click', () => answer(key));
    return button;
  }));
  applyDisplay();
}
// Shows each card's original representation (picture or Chinese characters) or its English meaning.
// It never re-creates, reorders, enables or disables a card, so the question and its state are untouched.
function applyDisplay() {
  const question = game?.state.question;
  if (!question) { setToggleLabel(toggleLabel(display)); return; }
  const items = question.options.map(key => entries.get(key)), ambiguous = ambiguousMeanings(items);
  const contents = items.map(item => cardContent(item, { questionMode: question.mode, display, ambiguous }));
  setToggleLabel(toggleLabel(display, items.map(() => originalContent(question.mode))));
  // Picture cards have a fixed size, so the unused representation is removed from the layout. Chinese-character
  // cards size to their text, so both texts keep their space (the unused one invisible): no layout shift.
  const textCards = question.mode !== 'picture';
  document.querySelectorAll('#choices .choice').forEach((button, index) => {
    const kind = contents[index];
    button.dataset.shows = kind;
    button.querySelector('img')?.toggleAttribute('hidden', kind !== 'picture');
    for (const [selector, own] of [['.meaning', 'english'], ['.hanzi', 'chinese']]) {
      const node = button.querySelector(selector);
      if (!node) continue;
      node.toggleAttribute('hidden', !textCards && kind !== own);
      node.classList.toggle('off', textCards && kind !== own);
    }
  });
  $('choices').classList.toggle('display-english', display === DISPLAY.ENGLISH);
  if (!$('listen').classList.contains('invite')) $('prompt').textContent = promptFor(contents);
}
// Visible text is the display it switches to ("English"); the accessible name keeps the action ("Show English").
function setToggleLabel(label) { $('display-toggle').textContent = label; $('display-toggle').setAttribute('aria-label', `Show ${label}`); }
function toggleDisplay() {
  if (!game || onBreak()) return;
  display = display === DISPLAY.ENGLISH ? DISPLAY.ORIGINAL : DISPLAY.ENGLISH;
  applyDisplay();
}
function renderGame() {
  const { state } = game;
  renderProgress(); renderWall();
  $('question-area').hidden = state.phase !== 'question';
  $('place-area').hidden = state.phase !== 'place';
  if (state.phase === 'question') renderChoices();
}
function prepareAudio() {
  if (game.state.phase === 'question') player.prepare(entries.get(game.state.question.targetKey));
  player.prepare(entries.get(game.upcomingKey()));
}
function answer(key) {
  if (!game || game.state.phase !== 'question' || onBreak()) return;
  const outcome = game.answer(key);
  if (outcome === 'correct') {
    stopAudio();
    feedback(['Correct! 对了！', 'Well done! 太棒了！', 'Great listening! 很好！'][game.state.correct % 3], 'correct');
    document.querySelector(`#choices [data-key="${CSS.escape(key)}"]`)?.classList.add('right');
    document.querySelectorAll('#choices .choice').forEach(button => { button.disabled = true; });
    later(() => { renderGame(); focusFirstSlot(); }, reducedMotion() ? 250 : 700);
  } else if (outcome === 'incorrect') {
    feedback('Not quite. Listen again and try another one.', 'incorrect');
    renderChoices();
    if (!reducedMotion()) document.querySelector(`#choices [data-key="${CSS.escape(key)}"]`)?.classList.add('shake');
  }
}
let lastInput = 'pointer';
document.addEventListener('pointerdown', () => { lastInput = 'pointer'; }, true);
document.addEventListener('keydown', () => { lastInput = 'keyboard'; }, true);
function focusFirstSlot() { if (lastInput === 'keyboard') sceneStones().querySelector('.slot.legal')?.focus(); }

function placeStone(slotId) {
  if (!game || game.state.phase !== 'place' || onBreak()) return;
  const outcome = game.place(slotId);
  if (outcome === 'illegal' || outcome === 'inactive') return;
  justPlaced = slotId;
  feedback(outcome === 'complete' ? 'The last stone! 最后一块！' : 'Stone placed!', 'correct');
  renderProgress(); renderWall();
  $('place-area').hidden = true;
  if (outcome === 'complete') { later(celebrate, reducedMotion() ? 300 : 800); return; }
  // Next question; its audio was prepared in advance so it can start inside this tap's timer (iPad Safari).
  later(() => {
    justPlaced = null; feedback('');
    renderGame(); prepareAudio();
    if (!onBreak()) player.play(entries.get(game.state.question.targetKey)); // automatic: never counted, never during a break
    if (lastInput === 'keyboard') $('listen').focus();
  }, ADVANCE_MS);
}

function startGame({ keepDisplay = false } = {}) {
  const level = supportedLevel(pool.length, chosenLevel);
  if (!level || onBreak()) return;
  clearTimers(); stopAudio(); closeViewer(false);
  try { game = createWallGame({ pool, level, brokenImages, meaningKey: item => meaningKey(item.english) }); }
  catch (error) { $('config-status').textContent = error.message; return; }
  entries = new Map(pool.map(item => [item.key, item]));
  if (!keepDisplay) display = DISPLAY.ORIGINAL;
  heardOnce = false; justPlaced = null; boxes = assignBoxes();
  $('scene').querySelector('.celebration').setAttribute('hidden', '');
  $('scene').classList.remove('done');
  for (const id of ['setup', 'reward', 'complete']) $(id).hidden = true;
  $('change-set').hidden = false;
  $('game').hidden = false;
  feedback(''); $('audio-status').textContent = '';
  renderGame(); prepareAudio();
  $('prompt').textContent = 'Tap Listen to hear your first word.';
  $('listen').classList.add('invite');
  $('game-title').focus({ preventScroll: true });
}

/* ---------- Completion and reward ---------- */
function celebrate() {
  justPlaced = null; renderWall();
  $('change-set').hidden = true; // Nothing to interrupt the finish; Build Again keeps the same words.
  $('scene').querySelector('.celebration').removeAttribute('hidden');
  $('scene').classList.add('done');
  feedback('The wall is finished! 长城建好了！', 'correct');
  later(showBoxes, reducedMotion() ? 1200 : CELEBRATE_MS);
}
function showBoxes() {
  $('boxes').replaceChildren(...boxes.map((id, index) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'mystery-box';
    button.setAttribute('aria-label', `Mystery box ${index + 1}`);
    button.innerHTML = '<span class="lid" aria-hidden="true"></span><span class="box-body" aria-hidden="true"><span class="ribbon"></span><span class="mark">?</span></span>';
    button.addEventListener('click', () => openBox(id, button), { once: true });
    return button;
  }));
  $('reward').hidden = false;
  $('reward-title').focus({ preventScroll: true });
}

const video = $('reward-video');
let viewerTimer = null, viewerStart = 0, viewerDone = false, viewerReturn = null;
function setProgress(fraction) { $('viewer-progress').style.width = `${Math.min(100, Math.max(0, fraction * 100))}%`; }
function openBox(id, button) {
  const reward = rewardById(id);
  document.querySelectorAll('.mystery-box').forEach(box => { box.disabled = true; });
  button.classList.add('opened');
  viewerDone = false; viewerReturn = button;
  $('viewer-title').textContent = '';
  $('viewer-title').append(reward.title, ' ', Object.assign(document.createElement('span'), { lang: 'zh-Hans', textContent: reward.chinese }));
  $('viewer-credit').textContent = reward.available ? reward.credit : '';
  $('viewer-message').textContent = '';
  $('reward-fallback').hidden = true; $('reward-placeholder').hidden = true; video.hidden = true;
  setProgress(0);
  $('viewer').hidden = false;
  if (reward.available) {
    // Started inside the box tap, so iPad Safari allows playback with sound. Never loops.
    video.hidden = false; video.loop = false; video.poster = reward.poster;
    video.src = reward.src;
    video.play().catch(() => showFallback(reward, 'The video could not start, so here is a picture instead.'));
    startClock(true);
  } else {
    $('reward-placeholder').hidden = false;
    $('reward-placeholder').innerHTML = '';
    $('reward-placeholder').append(Object.assign(document.createElement('strong'), { textContent: 'Video placeholder' }),
      Object.assign(document.createElement('span'), { textContent: `“${reward.title}” — the licensed ${VIDEO_SECONDS}-second video has not been added yet.` }));
    startClock(false);
  }
  $('viewer-close').focus({ preventScroll: true });
}
function startClock(followVideo) {
  clearInterval(viewerTimer);
  viewerStart = performance.now();
  viewerTimer = setInterval(() => {
    const seconds = followVideo && !video.hidden && !video.paused ? video.currentTime : (performance.now() - viewerStart) / 1000;
    setProgress(seconds / VIDEO_SECONDS);
    // Exactly VIDEO_SECONDS (15 s): stop then even if a file were longer; never replay.
    if (seconds >= VIDEO_SECONDS) finishViewer();
  }, 100);
}
function showFallback(reward, message) {
  if (viewerDone) return;
  video.pause(); video.hidden = true;
  const image = $('reward-fallback');
  image.hidden = false; image.alt = reward.title;
  image.onerror = () => { image.hidden = true; $('reward-placeholder').hidden = false; $('reward-placeholder').textContent = reward.title; };
  image.src = reward.poster;
  $('viewer-message').textContent = message;
  startClock(false);
}
video.addEventListener('ended', () => finishViewer());
video.addEventListener('error', () => { const reward = REWARDS.find(r => video.src.endsWith(r.src.slice(1))); if (reward && !$('viewer').hidden) showFallback(reward, 'The video could not load, so here is a picture instead.'); });
function closeViewer(showComplete = true) {
  clearInterval(viewerTimer); viewerTimer = null;
  video.pause(); video.removeAttribute('src'); video.load();
  $('viewer').hidden = true;
  if (showComplete) showComplete_();
}
function finishViewer() { if (viewerDone) return; viewerDone = true; setProgress(1); closeViewer(true); }
$('viewer-close').addEventListener('click', () => { viewerDone = true; closeViewer(true); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('viewer').hidden) { viewerDone = true; closeViewer(true); } });
function showComplete_() {
  stopAudio();
  $('reward').hidden = true; $('game').hidden = true;
  const done = document.querySelector('.complete-scene');
  done.querySelector('.celebration').removeAttribute('hidden');
  renderStones(done.querySelector('.stones'), { placed: SLOTS.map(slot => slot.id), legal: [] });
  $('complete').hidden = false;
  $('complete-title').focus({ preventScroll: true });
}

/* ---------- Events ---------- */
$('boot-retry').onclick = () => window.location.reload();
$('reload').addEventListener('click', refreshCatalogue);
$('set-picker').addEventListener('change', () => {
  chosenSetIds = [...$('set-picker').querySelectorAll('input:checked')].map(input => input.value);
  updateSetup();
});
document.querySelectorAll('input[name="level"]').forEach(input => input.addEventListener('change', event => { chosenLevel = event.target.value; updateSetup(); }));
$('start').addEventListener('click', () => {
  startGame();
});
// Every deliberate Listen tap is counted (including taps ignored while a word is still playing); automatic
// playback after a stone is placed, and the player's own Teacher Voice → AI Voice fallback, are not.
$('listen').addEventListener('click', () => {
  if (!game || game.state.phase !== 'question') return;
  const verdict = guard.tap();
  if (verdict === 'break') { startBreak(); return; }
  if (verdict === 'blocked') return;
  $('listen').classList.remove('invite');
  if (!heardOnce) applyDisplay();
  if (!audioBusy()) player.play(entries.get(game.state.question.targetKey)); // an overlapping request is ignored
});
$('change-set').addEventListener('click', () => { if (onBreak()) return; clearTimers(); stopAudio(); game = null; $('game').hidden = true; $('setup').hidden = false; $('start').focus(); });
$('build-again').addEventListener('click', () => startGame({ keepDisplay: true })); // Same set and level and display; new words order, new box mapping.
// Not a Listen tap: never counted by the Listening Break guard, never plays or stops audio.
$('display-toggle').addEventListener('click', toggleDisplay);
window.addEventListener('pagehide', () => { clearTimers(); stopAudio(); });

// Listening Break (same overlay, wording and timing as Bingo Solo): audio stops and every control is blocked;
// the question, chosen sets, level and placed stones are untouched. It ends by itself, with no audio on unlock.
function startBreak() { stopAudio(); showBreak(); }
function breakBlocked() { return [document.querySelector('header'), $('main'), document.querySelector('footer')].filter(Boolean); }
function showBreak() {
  for (const node of breakBlocked()) node.inert = true;
  $('listen-break').hidden = false; $('break-title').focus({ preventScroll: true });
  tickBreak(); if (breakTimer === null) breakTimer = setInterval(tickBreak, 250);
}
function tickBreak() {
  if (!guard.active()) { endBreak(); return; }
  $('break-count').textContent = String(Math.ceil(guard.remainingMs() / 1000));
}
function endBreak() {
  if (breakTimer !== null) { clearInterval(breakTimer); breakTimer = null; }
  for (const node of breakBlocked()) node.inert = false;
  $('listen-break').hidden = true;
  if (game && !$('game').hidden && game.state.phase === 'question') { $('audio-status').textContent = 'Tap Listen when you are ready.'; $('listen').focus({ preventScroll: true }); }
}
document.addEventListener('visibilitychange', () => { if (breakTimer !== null) tickBreak(); });

refreshCatalogue();
if (onBreak()) showBreak();   // a reload does not skip the rest of a Listening Break
