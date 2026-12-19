// Dictation v0.1 — Phase F: make, preview and save the Learning Summary. Same behaviour and wording as Tarsia Puzzle's
// completion panel: iPad share sheet → press-and-hold picture → download link; desktop → download.
// Privacy: the name and class live only in this page's memory and in the PNG made on this device. They are never
// stored, put in the session or sent anywhere. Making and saving the summary is not limited by the 15 minutes.
import { DEFAULT_FORMAT, FORMATS } from '../learning-record-export/card.mjs';
import { canvasToPngBlob, recordFileName, saveLearningRecord, prefersShareSheet } from '../learning-record-export/export.mjs';
import { buildSummary, summaryLine } from './model/summary.mjs?v=dictation-f2';
import { drawSummaryCard } from './summary-card.mjs?v=dictation-f2';

const $ = id => document.getElementById(id);
// Messages never claim the file was saved: neither a download starting nor the share sheet closing proves it.
const MESSAGES = Object.freeze({ making: 'Making your Learning Summary…', ready: 'Your Learning Summary is ready.', downloaded: 'Download started. Check your Downloads folder.',
  share: 'Choose Save Image or Save to Files, if available.', waiting: 'Your Learning Summary is ready to save.', failed: 'Your Learning Summary could not be made on this device. Please try again.' });
let emblemLoading = null;
const loadEmblem = () => emblemLoading ||= new Promise(resolve => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => { emblemLoading = null; resolve(null); }; i.src = '../../assets/brand/emblem-header.png'; });

/** @returns {{ show():void, close():void }} one panel for one finished session; close() forgets the name and class. */
export function createSummaryPanel({ session, items, sets, onNew, onHide }) {
  const ac = new AbortController(), on = { signal: ac.signal }, panel = $('summary-panel');
  let blob = null, previewUrl = null, fallbackUrl = null, timer = null, closed = false, token = 0;
  const summary = () => buildSummary({ session, items, sets, student: { firstName: $('sp-name').value, className: $('sp-class').value } });
  const setStatus = (text, kind = '') => { $('sp-status').textContent = text; $('sp-status').dataset.kind = kind; };
  const format = () => FORMATS[document.querySelector('input[name="sp-size"]:checked')?.value] || DEFAULT_FORMAT;
  const reset = () => { $('sp-name').value = ''; $('sp-class').value = ''; for (const r of document.querySelectorAll('input[name="sp-size"]')) r.checked = r.value === DEFAULT_FORMAT.id; $('sp-fallback').hidden = $('sp-retry').hidden = true; $('sp-preview').closest('figure').hidden = true; $('sp-save').disabled = true; };

  async function render() {
    const mine = ++token, data = summary(), size = format();
    $('sp-retry').hidden = true;
    try {
      const emblem = await loadEmblem();
      if (mine !== token || closed) return; // a newer name, class or size replaced this one
      const canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height;
      drawSummaryCard(canvas.getContext('2d'), data, { emblem, format: size });
      const next = await canvasToPngBlob(canvas);
      canvas.width = canvas.height = 0; // give the memory back at once (older iPads)
      if (mine !== token || closed) return;
      blob = next;
    } catch { if (mine === token && !closed) { setStatus(MESSAGES.failed, 'error'); $('sp-retry').hidden = false; } return; }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    $('sp-preview').src = previewUrl; $('sp-preview').closest('figure').hidden = false;
    $('sp-save').disabled = false; $('sp-save').dataset.filename = recordFileName(data);
    setStatus(MESSAGES.ready, 'ok');
  }
  function showFallback() {
    if (fallbackUrl) URL.revokeObjectURL(fallbackUrl);
    fallbackUrl = URL.createObjectURL(blob);
    $('sp-fallback-img').src = fallbackUrl; $('sp-download').href = fallbackUrl; $('sp-download').download = $('sp-save').dataset.filename;
    $('sp-fallback').hidden = false; $('sp-fallback').scrollIntoView({ block: 'nearest' });
  }
  async function save() {
    if (!blob) return;
    const mobile = prefersShareSheet();
    if (mobile) setStatus(MESSAGES.share, 'ok'); // shown while the share sheet is open
    // Called straight from the tap, with the PNG already made, so iPad Safari keeps the share permission.
    const result = await saveLearningRecord(blob, $('sp-save').dataset.filename, { mobile });
    if (closed) return;
    if (result === 'downloaded') setStatus(MESSAGES.downloaded, 'ok');
    else if (result === 'shared') setStatus(MESSAGES.share, 'ok');
    else { setStatus(MESSAGES.waiting, 'ok'); if (result !== 'cancelled') showFallback(); }
  }
  const changed = () => { clearTimeout(timer); $('sp-save').disabled = true; $('sp-fallback').hidden = true; timer = setTimeout(render, 250); };
  // Modal for keyboard users too: everything behind the panel is inert while it is open.
  const backdrop = value => { for (const el of document.body.children) if (el !== panel && el.tagName !== 'SCRIPT') el.inert = value; };
  function show() { backdrop(true); panel.hidden = false; panel.firstElementChild.scrollTop = 0; $('sp-title').focus({ preventScroll: true }); }
  function hide() { panel.hidden = true; backdrop(false); onHide?.(); }
  function close() {
    closed = true; ac.abort(); clearTimeout(timer); panel.hidden = true; backdrop(false);
    for (const url of [previewUrl, fallbackUrl]) if (url) URL.revokeObjectURL(url);
    $('sp-preview').removeAttribute('src'); $('sp-fallback-img').removeAttribute('src'); blob = null;
    reset(); // nothing about the student is kept
  }
  for (const id of ['sp-name', 'sp-class']) $(id).addEventListener('input', changed, on);
  for (const r of document.querySelectorAll('input[name="sp-size"]')) r.addEventListener('change', changed, on);
  $('sp-save').addEventListener('click', save, on);
  $('sp-retry').addEventListener('click', () => { setStatus(MESSAGES.making); render(); }, on);
  $('sp-back').addEventListener('click', hide, on);
  $('sp-new').addEventListener('click', () => onNew(), on);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); }, on);

  reset(); $('sp-line').textContent = summaryLine(summary());
  setStatus(MESSAGES.making); render();
  return { show, close };
}
