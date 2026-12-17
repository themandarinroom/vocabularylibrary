// Dictation v0.1 — Phase B: vocabulary selection, browsing and activity configuration. No sign-in, no writes.
// Reuses, unchanged: Listening Core's Production-locked vocabulary store and Teacher Voice lookup, its iPad-verified
// audio player, the shared AI Voice (Tingting) and Bingo Solo's Listening Break guard.
import { getSets } from '../listening-core/shared/js/vocabulary-store.js';
import { loadVoice } from '../listening-core/library.mjs';
import { createAudioPlayer } from '../listening-core/audio-player.mjs';
import { canUseAiVoice, speakMandarin, playTeacherVoice } from '../listening-core/shared/js/audio.js';
import { createListenGuard } from '../bingo-board/listen-guard.mjs';
import { displayPinyin, displayHanzi, displayEnglish } from '../vocabulary-games-core/vocabulary.mjs';
import { dictationCatalogue } from './model/pool.mjs';
import { MODES, WRITE_SECONDS } from './model/modes.mjs';
import { YEAR_LEVELS, yearName, setupView, toggleSet, toggleYear, normaliseSelection, selectionFromParams, selectionToParams } from './model/setup.mjs';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let sets = [], loading = false, view = null;
let selection = selectionFromParams(new URLSearchParams(location.search));

// ---------- Listening (browse only in Phase B) ----------
// Same thresholds as Bingo Solo and Build the Great Wall (Owner D-10); Dictation keeps its own break.
export const DICTATION_BREAK_KEY = 'tmr-dictation-listen-break-until';
const guard = createListenGuard({ config: { STORAGE_KEY: DICTATION_BREAK_KEY, ...globalThis.__TMR_LISTEN_GUARD_CONFIG__ } });
let breakTimer = null, playingKey = null;
const player = createAudioPlayer({ getVoice: loadVoice, canUseAiVoice, speakMandarin, playTeacherVoice,
  stopAi: () => window.speechSynthesis?.cancel(),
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
  $('listening-break').hidden = !active;
  $('browse-list').classList.toggle('resting', active);
  if (active) {
    const s = Math.ceil(guard.remainingMs() / 1000);
    $('listening-break-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
    <span class="set-text"><strong>${esc(set.title)}</strong>${set.chineseTitle ? `<span lang="zh-Hans">${esc(set.chineseTitle)}</span>` : ''}<small>${esc(yearName(set.yearLevel))} · ${set.items.length} words</small></span>
  </label>`;
}

function render() {
  view = setupView(sets, selection);
  // Until the catalogue has loaded, keep the requested sets (from the URL) instead of dropping them as unknown.
  if (sets.length) selection = view.selection;
  const chosen = new Set(selection.setIds), full = selection.setIds.length >= 2;

  $('year-filter').innerHTML = chip('All year levels', !selection.years.length, 'all') + YEAR_LEVELS.map(y => chip(yearName(y), selection.years.includes(y), y)).join('');
  $('set-picker').setAttribute('aria-busy', String(loading));
  $('set-picker').innerHTML = !sets.length ? `<p class="help">${loading ? 'Loading…' : 'No Vocabulary Sets are available yet.'}</p>`
    : !view.groups.length ? '<p class="help">No Vocabulary Sets for these year levels yet.</p>'
    : view.groups.map((g, i) => `<div class="set-group" role="group" aria-labelledby="set-group-${i}"><p class="set-group-title" id="set-group-${i}">${esc(g.label)}</p>
      <div class="set-cards">${g.sets.map(s => setCard(s, chosen.has(s.id), full && !chosen.has(s.id))).join('')}</div></div>`).join('');

  $('chosen-sets').innerHTML = view.chosenSets.length ? view.chosenSets.map(s => `<span class="chosen-chip">${s.cover ? `<img src="${esc(s.cover)}" alt="">` : ''}<span>${esc(s.title)}${s.chineseTitle ? ` <span lang="zh-Hans">${esc(s.chineseTitle)}</span>` : ''}</span>
      <button type="button" class="chip-remove" data-remove="${esc(s.id)}" aria-label="Remove ${esc(s.title)}">✕</button></span>`).join('')
    : '<p class="help">No sets chosen yet.</p>';
  $('word-count').textContent = view.chosenSets.length ? `${view.words} ${view.words === 1 ? 'word' : 'words'} to practise${view.duplicates ? ` (${view.duplicates} repeated ${view.duplicates === 1 ? 'word' : 'words'} counted once)` : ''}. They will be read in a random order.` : '';
  $('exclusions').innerHTML = view.exclusionLines.map(line => `<p>${esc(line)}</p>`).join('');
  $('browse').disabled = !view.ready;

  $('modes').innerHTML = '<legend class="sr-only">Dictation mode</legend>' + view.modes.map(m => `
    <label class="mode-card${m.selected ? ' chosen' : ''}"><input type="radio" name="mode" value="${m.modeId}" ${m.selected ? 'checked' : ''}>
      <span class="mode-number" aria-hidden="true">${m.number}</span>
      <span><strong><span class="hear">Hear ${esc(m.hear)}</span> <span aria-hidden="true">→</span><span class="sr-only">, then</span> <span class="write">write ${esc(m.write)}</span></strong>
      ${view.chosenSets.length ? `<small>${m.usable} ${m.usable === 1 ? 'word' : 'words'}</small>` : ''}</span></label>`).join('');
  $('write-time').innerHTML = '<legend class="field-label">Writing time after each word</legend>' + WRITE_SECONDS.map(s => `
    <label class="time-option"><input type="radio" name="write" value="${s}" ${s === selection.writeSeconds ? 'checked' : ''}><span>${s} seconds</span></label>`).join('');

  $('config-status').textContent = view.message;
  $('time-note').hidden = !view.timeNote; $('time-note').textContent = view.timeNote;
  $('start').disabled = loading || !view.ready;
  if (sets.length) history.replaceState(null, '', `?${selectionToParams(selection)}`);
}

function refuse(message) {
  $('set-refused').textContent = message; $('set-refused').hidden = !message;
}

async function refreshCatalogue() {
  if (loading) return;
  loading = true; $('reload').disabled = true; $('start').disabled = true;
  $('load-status').textContent = 'Loading published vocabulary…';
  render();
  try {
    let timer;
    const raw = await Promise.race([getSets(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 15000); })]).finally(() => clearTimeout(timer));
    sets = dictationCatalogue(raw).sets;
    $('load-status').textContent = sets.length ? `${sets.length} Vocabulary Sets available.` : 'No Vocabulary Sets are available yet.';
  } catch {
    $('load-status').textContent = 'Vocabulary could not be loaded. Check your connection and tap Reload vocabulary.';
  } finally {
    loading = false; $('reload').disabled = false;
    selection = normaliseSelection(sets, selection);
    render();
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

// ---------- Start (Phase B interim) ----------
function start() {
  if (!view?.start) return;
  const m = MODES[view.start.modeId];
  $('preview-summary').textContent = `${view.words} words from ${view.chosenSets.map(s => s.title).join(' and ')} · ${m.label} · ${view.start.writeSeconds} seconds to write each word.`;
  $('setup').hidden = true; $('phase-preview').hidden = false;
  window.scrollTo(0, 0); $('preview-title').focus({ preventScroll: true });
}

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
$('modes').addEventListener('change', e => { if (e.target.name === 'mode') { selection = { ...selection, modeId: e.target.value }; render(); } });
$('write-time').addEventListener('change', e => { if (e.target.name === 'write') { selection = { ...selection, writeSeconds: Number(e.target.value) }; render(); } });
$('reload').addEventListener('click', refreshCatalogue);
$('browse').addEventListener('click', openBrowse);
$('browse-back').addEventListener('click', closeBrowse);
$('browse-done').addEventListener('click', closeBrowse);
$('browse-list').addEventListener('click', e => { const button = e.target.closest('[data-listen]'); if (button) listen(button.dataset.listen); });
$('start').addEventListener('click', start);
$('preview-back').addEventListener('click', () => { $('phase-preview').hidden = true; $('setup').hidden = false; $('start').focus({ preventScroll: true }); });
window.addEventListener('pagehide', () => player.cancel());
document.addEventListener('visibilitychange', () => { if (document.hidden) { player.cancel(); markPlaying(null); } else tickBreak(); });
window.addEventListener('storage', e => { if (e.key === DICTATION_BREAK_KEY) tickBreak(); });

render();
refreshCatalogue();
