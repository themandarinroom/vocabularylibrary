// Dictation v0.1: the session record (pure, serialisable): the dictation itself, every way it ends (Phase C) and the
// student's own answer checking (Phase D). Review (Phase E) adds its own actions to the same object.
// phase: dictating → reveal-ready → checking → review-offer → ended (the deadline can end any of them).
// No student name or class is ever stored here.
import { deadlineFrom } from './clock.mjs';
import { getMode, WRITE_SECONDS } from './modes.mjs';

export const SESSION_VERSION = 1;
// mastered: every word correct. checked: every checked word correct, but some words were never assessed.
export const END_REASONS = Object.freeze(['mastered', 'checked', 'finished-early', 'deadline']);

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
const partsOf = session => getMode(session.config.modeId).parts;
const allTicked = (session, item) => partsOf(session).every(part => item.initial.parts[part] === true);
const mapItems = (session, fn) => Object.fromEntries(Object.entries(session.items).map(([key, item]) => [key, fn(item)]));
const withInitial = (item, status, parts) => ({ ...item, initial: { status, parts } });

// Ticks become results only here (Owner D-6). A word the student heard in full and left unticked needs practice. A word
// skipped with Next is judged only if the student ticked something; otherwise it stays not assessed, never wrong.
function confirmed(session) {
  return mapItems(session, item => {
    const { parts } = item.initial;
    if (!item.dictated && !Object.values(parts).some(Boolean)) return item;
    return withInitial(item, allTicked(session, item) ? 'correct' : 'incorrect', Object.fromEntries(partsOf(session).map(part => [part, parts[part] === true])));
  });
}
// The session ended before "I've checked my answers": fully ticked words count, everything else stays not assessed.
const unconfirmed = session => mapItems(session, item => allTicked(session, item) ? withInitial(item, 'correct', item.initial.parts) : item);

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
    case 'stopDictation': // Finish early while dictating: the words already heard are still checked, inside the same 15 minutes
      if (session.phase !== 'dictating' || !answerKeys(session).length) return session;
      return { ...session, phase: 'reveal-ready', stoppedEarly: true };
    case 'showAnswers':
      return session.phase === 'reveal-ready' ? { ...session, phase: 'checking' } : session;
    case 'tick': { // provisional until confirmChecks
      const item = session.items[action.key];
      if (session.phase !== 'checking' || !item || !partsOf(session).includes(action.part)) return session;
      const parts = { ...item.initial.parts }; if (action.on) parts[action.part] = true; else delete parts[action.part];
      return { ...session, items: { ...session.items, [action.key]: withInitial(item, 'unassessed', parts) } };
    }
    case 'confirmChecks': {
      if (session.phase !== 'checking') return session;
      const next = { ...session, items: confirmed(session), phase: 'review-offer' }, count = initialCounts(next);
      if (count.incorrect) return next;
      // Nothing to review: the session is complete and its clock stops.
      return { ...next, phase: 'ended', clock: { ...session.clock, endedAt: Math.min(action.now, session.clock.deadlineAt), endReason: count.unassessed ? 'checked' : 'mastered' } };
    }
    case 'changeTicks': // a button tapped too soon: back to the ticks, before any review has started
      if (session.phase !== 'review-offer') return session;
      return { ...session, phase: 'checking', items: mapItems(session, item => withInitial(item, 'unassessed', Object.fromEntries(Object.entries(item.initial.parts).filter(([, on]) => on)))) };
    case 'finishEarly':
    case 'deadline':
    case 'mastered': {
      if (ended(session)) return session; // idempotent: the first ending wins
      const endReason = action.type === 'finishEarly' ? 'finished-early' : action.type;
      // The deadline can never be later than the clock's own deadline, whenever the page noticed it.
      const endedAt = action.type === 'deadline' ? session.clock.deadlineAt : Math.min(action.now, session.clock.deadlineAt);
      const items = session.phase === 'checking' ? unconfirmed(session) : session.items;
      return { ...session, items, phase: 'ended', clock: { ...session.clock, endedAt, endReason } };
    }
    default: throw new Error(`Unknown session action: ${action.type}`);
  }
}

// The words whose answers may be shown: all of them, or after finishing early only those heard in full or passed with Next.
export const answerKeys = session => session.phase === 'dictating' || session.stoppedEarly
  ? session.order.filter((key, i) => session.items[key].dictated || i < session.cursor.index) : [...session.order];
export function initialCounts(session) {
  const count = { correct: 0, incorrect: 0, unassessed: 0 };
  for (const item of Object.values(session.items)) count[item.initial.status]++;
  return count;
}
// The words to practise, in dictation order.
export const incorrectKeys = session => session.order.filter(key => session.items[key].initial.status === 'incorrect');
export const dictatedCount = session => Object.values(session.items).filter(item => item.dictated).length;
export const isExpired = (session, now) => !ended(session) && now >= session.clock.deadlineAt;
