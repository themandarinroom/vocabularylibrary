// Dictation v0.1: the session record (pure, serialisable). Phase C covers the dictation itself and every way it ends;
// answer checking (Phase D) and review (Phase E) add their own actions to the same object.
// No student name or class is ever stored here.
import { deadlineFrom } from './clock.mjs';
import { getMode, WRITE_SECONDS } from './modes.mjs';

export const SESSION_VERSION = 1;
export const END_REASONS = Object.freeze(['mastered', 'finished-early', 'deadline']);

/**
 * @param {{ config:{setIds:string[],modeId:string,writeSeconds:number}, order:string[], seed:number, now:number, id?:string, limitMs?:number }} input
 */
export function createSession({ config, order, seed, now, id, limitMs }) {
  if (!getMode(config?.modeId)) throw new Error('A dictation session needs a known mode.');
  if (!WRITE_SECONDS.includes(config.writeSeconds)) throw new Error('A dictation session needs an offered writing time.');
  if (!Array.isArray(order) || !order.length || new Set(order).size !== order.length) throw new Error('A dictation session needs at least one word, each once.');
  const items = Object.fromEntries(order.map((key, i) => [key, { order: i + 1, dictated: false, initial: { status: 'unassessed', parts: {} }, review: [] }]));
  return Object.freeze({
    v: SESSION_VERSION, id: id || `s${now.toString(36)}${seed.toString(36)}`, createdAt: now,
    config: Object.freeze({ setIds: [...config.setIds], modeId: config.modeId, writeSeconds: config.writeSeconds }),
    order: Object.freeze([...order]), seed,
    clock: Object.freeze({ startedAt: now, deadlineAt: deadlineFrom(now, limitMs), endedAt: null, endReason: null }),
    phase: 'dictating',
    cursor: Object.freeze({ index: 0 }),
    items: Object.freeze(items)
  });
}

const ended = session => session.phase === 'ended';

export function reduce(session, action) {
  if (!session) return session;
  switch (action.type) {
    case 'cursor': // the word now being dictated (0-based index into order)
      if (ended(session) || session.phase !== 'dictating') return session;
      if (!Number.isInteger(action.index) || action.index < 0 || action.index > session.order.length) throw new Error('Bad cursor.');
      return { ...session, cursor: { index: action.index } };
    case 'dictated': { // writing time began: the student has heard the word three times
      if (ended(session)) return session;
      const item = session.items[action.key];
      if (!item || item.dictated) return session;
      return { ...session, items: { ...session.items, [action.key]: { ...item, dictated: true } } };
    }
    case 'dictationDone':
      if (ended(session) || session.phase !== 'dictating') return session;
      return { ...session, phase: 'reveal-ready', cursor: { index: session.order.length } };
    case 'finishEarly':
    case 'deadline':
    case 'mastered': {
      if (ended(session)) return session; // idempotent: the first ending wins
      const endReason = action.type === 'finishEarly' ? 'finished-early' : action.type;
      // The deadline can never be later than the clock's own deadline, whenever the page noticed it.
      const endedAt = action.type === 'deadline' ? session.clock.deadlineAt : Math.min(action.now, session.clock.deadlineAt);
      return { ...session, phase: 'ended', clock: { ...session.clock, endedAt, endReason } };
    }
    default: throw new Error(`Unknown session action: ${action.type}`);
  }
}

export const dictatedCount = session => Object.values(session.items).filter(item => item.dictated).length;
export const isExpired = (session, now) => !ended(session) && now >= session.clock.deadlineAt;
