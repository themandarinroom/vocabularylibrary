// Dictation v0.1: refresh recovery. The session lives in this tab's sessionStorage only (Owner D-11, recommended):
// a reload or an iPad tab restore keeps it; a new tab, another student on a shared iPad, or closing the tab does not.
// The stored deadline is absolute, so restoring can never extend the session.
import { SESSION_VERSION } from './session.mjs';
import { MODES, validWriteSeconds } from './modes.mjs';

export const SESSION_KEY = 'tmr-dictation-session-v1';
export const KEEP_AFTER_DEADLINE_MS = 2 * 60 * 60 * 1000; // results stay available for the summary for 2 hours

export function safeSessionStorage(win = globalThis) {
  try {
    const s = win.sessionStorage;
    return { get: k => s.getItem(k), set: (k, v) => { try { s.setItem(k, v); } catch {} }, remove: k => { try { s.removeItem(k); } catch {} } };
  } catch { return { get: () => null, set: () => {}, remove: () => {} }; }
}

export function saveSession(session, storage) { storage.set(SESSION_KEY, JSON.stringify(session)); }
export function clearSession(storage) { storage.remove(SESSION_KEY); }

/** Returns a valid stored session or null (and removes anything invalid or too old). */
export function loadSession(storage, { now, knownSetIds }) {
  let session;
  try { session = JSON.parse(storage.get(SESSION_KEY) || 'null'); } catch { session = null; }
  const valid = session && session.v === SESSION_VERSION && MODES[session.config?.modeId]
    && Array.isArray(session.order) && session.order.length && session.items && session.clock
    && Number.isFinite(session.clock.startedAt) && Number.isFinite(session.clock.deadlineAt)
    && session.clock.deadlineAt - session.clock.startedAt <= 15 * 60 * 1000 + 1 // never accept a longer session
    && now < session.clock.deadlineAt + KEEP_AFTER_DEADLINE_MS
    && session.order.every(key => session.items[key])
    && (!knownSetIds || session.config.setIds.every(id => knownSetIds.has(id)));
  if (!valid) { if (session !== null) clearSession(storage); return null; }
  // A session saved with a writing time that is no longer offered (e.g. 5 s, before 17 Dec) continues with the
  // default; nothing else changes, and the deadline is never touched.
  const writeSeconds = validWriteSeconds(session.config.writeSeconds);
  if (writeSeconds !== session.config.writeSeconds) { session = { ...session, config: { ...session.config, writeSeconds } }; saveSession(session, storage); }
  return session;
}
