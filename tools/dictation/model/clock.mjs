// Dictation v0.1: the global 15-minute session clock (pure; injected time).
// The deadline is an absolute wall-clock time fixed when the student taps Start Dictation. Nothing ever moves it:
// pausing, refreshing or switching tabs cannot extend the session (Owner brief §6).
import { SESSION_MS } from './modes.mjs';

export const WARNING_MS = 2 * 60 * 1000; // gentle visual warning when two minutes remain

export const deadlineFrom = (startedAt, limitMs = SESSION_MS) => startedAt + limitMs;

/**
 * Remaining time. Within one page load a monotonic reading (performance.now) is also used, and the smaller value wins,
 * so changing the device clock during a session cannot add time. Across a reload only the wall clock exists.
 * @param {{deadlineAt:number}} clock
 * @param {{ now:number, mono?:number, monoDeadline?:number }} at
 */
export function remainingMs(clock, { now, mono, monoDeadline }) {
  const wall = clock.deadlineAt - now;
  const local = Number.isFinite(mono) && Number.isFinite(monoDeadline) ? monoDeadline - mono : Infinity;
  return Math.max(0, Math.min(wall, local));
}

export const clockState = ms => ms <= 0 ? 'ended' : ms <= WARNING_MS ? 'warning' : 'normal';

// "14:05" — whole seconds, rounded up so the display never shows 0:00 before the end.
export function formatClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Elapsed active time for the summary: from Start to the end (never more than the limit).
export const timeSpentMs = (clock, endedAt) => Math.max(0, Math.min(endedAt, clock.deadlineAt) - clock.startedAt);
