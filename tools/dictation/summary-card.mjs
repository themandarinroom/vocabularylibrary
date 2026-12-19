// Dictation v0.1 — Phase F: draws the Learning Summary on the same grid, type and A5 / A6 formats as Tarsia Puzzle's
// learning record. The shared card says "Completed ✓" and "Matches N of N", which would be untrue here, so Dictation
// draws its own content and imports the shared parts unchanged (Owner-approved option B). No pictures, so no CORS.
import { CARD, DEFAULT_FORMAT, wrapLines } from '../learning-record-export/card.mjs';
import { summaryRows } from './model/summary.mjs?v=dictation-h2';

const { width: W, height: H, margin: M, textWidth: TW } = CARD;
const FOOTER = H - M - 40;
export const CONTENT_BOX = Object.freeze({ x: M + TW + 36, y: M + 152, w: W - (M + TW + 36) - M, h: FOOTER - 34 - (M + 152) });
const COLOURS = { 'needs-practice': '#a2481c', improved: CARD.accent, 'first-attempt': CARD.ok, 'not-assessed': CARD.muted };
const MIN_SCALE = 0.62; // smallest word text: 18.6 units = 6.3 pt on A5
const TIGHT_SCALE = 0.5; // only when the words that still need practice would not fit any other way

const font = (weight, px) => `${weight} ${px}px ${CARD.font}`;
const formatDate = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });

// A word as inline text that wraps inside its column: characters, Pinyin, English. A long Chinese sentence may break
// between characters; Pinyin and English break between words.
function wordLines(word, width, f, measure) {
  const styles = { hanzi: font(650, 33 * f), pinyin: font(500, 28 * f), english: font(500, 28 * f) }, gap = 9 * f;
  const pieces = [];
  if (measure(word.hanzi, styles.hanzi) <= width) pieces.push({ text: word.hanzi, kind: 'hanzi' });
  else [...word.hanzi].forEach((text, i) => pieces.push({ text, kind: 'hanzi', joined: i > 0 }));
  for (const text of word.pinyin.split(' ').filter(Boolean)) pieces.push({ text, kind: 'pinyin' });
  word.english.split(' ').filter(Boolean).forEach((text, i) => pieces.push({ text: i || !word.pinyin ? text : `· ${text}`, kind: 'english' }));
  const lines = [[]]; let x = 0;
  for (const piece of pieces) {
    const w = measure(piece.text, styles[piece.kind]), space = !x || piece.joined ? 0 : gap;
    if (x && x + space + w > width) { lines.push([]); x = 0; } else x += space;
    lines.at(-1).push({ ...piece, x, w, font: styles[piece.kind] }); x += w;
  }
  return lines;
}

function layoutAt(groups, limits, box, f, columns, measure) {
  const colGap = 26 * f, pad = 16 * f, colW = (box.w - pad * 2 - colGap * (columns - 1)) / columns, lineH = 40 * f, out = [];
  let y = box.y;
  for (const group of groups) {
    const keep = Math.min(limits[group.id] ?? Infinity, group.words.length), hidden = group.words.length - keep, top = y, cells = [];
    y += 44 * f;
    for (let i = 0; i < keep; i += columns) {
      const row = group.words.slice(i, Math.min(i + columns, keep)).map(word => wordLines(word, colW, f, measure));
      row.forEach((lines, c) => lines.forEach((line, l) => line.forEach(p => cells.push({ ...p, x: box.x + pad + c * (colW + colGap) + p.x, y: y + (l + 0.78) * lineH }))));
      y += Math.max(...row.map(lines => lines.length)) * lineH + 6 * f;
    }
    let more = null;
    if (hidden) { more = { text: `+ ${hidden} more ${hidden === 1 ? 'word' : 'words'}`, y: y + 0.78 * lineH }; y += lineH; }
    y += 8 * f;
    out.push({ id: group.id, title: `${group.label} (${group.words.length})`, top, bottom: y, cells, more, hidden });
    y += 14 * f;
  }
  return { groups: out, scale: f, columns, pad, bottom: out.length ? out.at(-1).bottom : box.y };
}

/**
 * Fit every word: short lists in larger type, then normal size, then smaller steps. Only if a long list still does not fit are words that were
 * correct, then not assessed, then improved replaced by "+ N more words". Words that still need practice are never left out.
 */
export function layoutGroups(groups, box, measure) {
  const bottom = box.y + box.h, fits = l => l.bottom <= bottom;
  for (const f of [1.3, 1.15, 1, 0.92, 0.85, 0.78, 0.7, MIN_SCALE]) for (const columns of [2, 3]) {
    const layout = layoutAt(groups, {}, box, f, columns, measure);
    if (fits(layout)) return layout;
  }
  const limits = {};
  for (const f of [MIN_SCALE, TIGHT_SCALE]) for (const id of ['first-attempt', 'not-assessed', 'improved']) {
    const total = groups.find(g => g.id === id)?.words.length || 0;
    for (let keep = limits[id] ?? total; keep >= 0 && total; keep--) {
      limits[id] = keep;
      const layout = layoutAt(groups, limits, box, f, 3, measure);
      if (fits(layout)) return layout;
    }
  }
  return layoutAt(groups, limits, box, TIGHT_SCALE, 3, measure);
}

export function drawSummaryCard(ctx, summary, { emblem, format = DEFAULT_FORMAT } = {}) {
  const k = format.width / W;
  const measure = (text, style) => { ctx.font = style; return ctx.measureText(text).width; };
  const write = (text, x, y, style, colour) => { ctx.font = style; ctx.fillStyle = colour; ctx.fillText(text, x, y); };
  ctx.save(); ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = CARD.rule; ctx.lineWidth = 4; ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';

  // Header: as on the Tarsia record, but with a neutral title and no tick.
  let x = M; const y = M + 40;
  if (emblem) { ctx.drawImage(emblem, M, M - 6, 92, 88); x = M + 112; }
  write(summary.brand, x, y + 10, font(700, 56), CARD.ink);
  write(`${summary.activity.category} · ${summary.activity.name}`, x, y + 56, font(500, 32), CARD.muted);
  ctx.textAlign = 'right'; write('Learning Summary', W - M, y + 10, font(700, 38), CARD.accent); ctx.textAlign = 'left';
  ctx.strokeStyle = CARD.rule; ctx.beginPath(); ctx.moveTo(M, M + 130); ctx.lineTo(W - M, M + 130); ctx.stroke();

  // Details column: measured first, then shrunk in small steps so nothing reaches the footer.
  const rows = summaryRows(summary, formatDate(summary.completedAt));
  const column = (f, draw) => {
    let cy = M + 200;
    for (const [label, value] of rows) {
      if (draw) write(label, M, cy, font(500, 30 * f), CARD.muted);
      for (const line of wrapLines(value, TW - 180, t => measure(t, font(650, 31 * f)))) { if (draw) write(line, M + 180, cy, font(650, 31 * f), CARD.ink); cy += 42 * f; }
      cy += 10 * f;
    }
    cy += 18 * f;
    for (const [title, body] of [['Learning intention', summary.learningIntention], ['Success criteria', summary.successCriteria]]) {
      if (draw) write(title, M, cy, font(750, 29 * f), CARD.accent);
      cy += 42 * f;
      for (const line of wrapLines(body, TW, t => measure(t, font(500, 30 * f)))) { if (draw) write(line, M, cy, font(500, 30 * f), CARD.ink); cy += 40 * f; }
      cy += 22 * f;
    }
    return cy - 62 * f; // the last line's baseline
  };
  const raise = summary.notes.length ? 34 : 0, small = font(500, 20); // the notes take the last line; the statement moves up
  const steps = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7], fit = steps.find(f => column(f, false) <= FOOTER - 44 - raise) || steps.at(-1);
  const detailsBottom = column(fit, true);
  wrapLines(summary.statement, TW, t => measure(t, font(500, 23))).slice(0, 3).forEach((line, i) => write(line, M, FOOTER - raise + i * 30, font(500, 23), CARD.muted));
  summary.notes.reduce((x, note) => { write(note, x, FOOTER + 62, small, CARD.muted); return x + measure(note, small) + 28; }, M);

  // The words, in four labelled groups (the label carries the meaning; colour only supports it).
  const box = CONTENT_BOX, layout = layoutGroups(summary.groups, box, measure), f = layout.scale;
  for (const group of layout.groups) {
    const colour = COLOURS[group.id];
    ctx.fillStyle = colour; ctx.fillRect(box.x, group.top, 6, group.bottom - group.top);
    ctx.strokeStyle = CARD.rule; ctx.lineWidth = 2; ctx.strokeRect(box.x, group.top, box.w, group.bottom - group.top);
    write(group.title, box.x + layout.pad, group.top + 32 * f, font(750, 28 * f), colour);
    for (const cell of group.cells) write(cell.text, cell.x, cell.y, cell.font, cell.kind === 'hanzi' ? CARD.ink : cell.kind === 'pinyin' ? CARD.accent : CARD.muted);
    if (group.more) write(group.more.text, box.x + layout.pad, group.more.y, font(650, 27 * f), CARD.muted);
  }
  write(summary.note, box.x, FOOTER + 30, font(650, 25), CARD.ink);
  ctx.restore();
  return { fit, detailsBottom, scale: f, columns: layout.columns, bottom: layout.bottom, hidden: layout.groups.reduce((sum, g) => sum + g.hidden, 0) };
}
