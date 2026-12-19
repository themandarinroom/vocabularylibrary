// Dictation v0.1 — Phase F: what a Learning Summary says (pure; no DOM, canvas, storage or network).
// It reports the student's own checking, so it never claims completion or mastery and never hides unassessed words.
import { displayPinyin, displayHanzi, displayEnglish } from '../../vocabulary-games-core/vocabulary.mjs';
import { formatDuration } from '../../learning-record/record.mjs';
import { getMode } from './modes.mjs';
import { timeSpentMs } from './clock.mjs';
import { finalState } from './session.mjs?v=dictation-h1';

export const SUMMARY_STATEMENT = 'This summary records the student’s own self-assessment of handwritten answers during a timed Dictation session.'; // D-17 draft
export const SELF_ASSESSMENT_NOTE = 'Self-assessment: the student checked their own handwritten answers.';

// The four states (Owner brief §9), in printing order: what to work on comes first.
export const SUMMARY_GROUPS = Object.freeze([
  Object.freeze({ id: 'needs-practice', label: 'Still needs practice' }),
  Object.freeze({ id: 'improved', label: 'Improved through review' }),
  Object.freeze({ id: 'first-attempt', label: 'Correct on first attempt' }),
  Object.freeze({ id: 'not-assessed', label: 'Not assessed' })
]);

// The notes for the words marked * and ** in a learning intention, in the order they are marked (Owner, 19 Dec).
const TERMS = Object.freeze({ Pinyin: 'Romanised pronunciation', Hanzi: 'Chinese characters' });
export const learningNotes = text => [...text.matchAll(/(Pinyin|Hanzi)(\*+)/g)].map(m => m[2] + TERMS[m[1]]);

// A round counts once every word in it has been checked.
export function roundsCompleted(session) {
  const review = session.review;
  if (!review) return 0;
  const done = review.queue.every(key => session.items[key].review.some(r => r.round === review.round));
  return done ? review.round : review.round - 1;
}

const clean = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const localDate = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * @param {{ session:object, items:Map<string,object>, sets:{id,title}[], student?:{firstName?,className?} }} input
 *   The name and class are only passed through to the picture. They are never put in the session or stored.
 */
export function buildSummary({ session, items, sets, student = {} }) {
  if (session?.phase !== 'ended') throw new Error('A Learning Summary needs a finished session.');
  const mode = getMode(session.config.modeId), groups = SUMMARY_GROUPS.map(g => ({ ...g, words: [] }));
  for (const key of session.order) {
    const entry = items.get(key), state = finalState(session.items[key]);
    groups.find(g => g.id === state).words.push({ hanzi: displayHanzi(entry.chinese), pinyin: displayPinyin(entry.pinyin), english: displayEnglish(entry.english) });
  }
  const size = id => groups.find(g => g.id === id).words.length;
  const selected = session.order.length, assessed = selected - size('not-assessed'), rounds = roundsCompleted(session);
  const firstName = clean(student.firstName, 40), className = clean(student.className, 20);
  return {
    brand: 'The Mandarin Room',
    activity: { id: 'dictation', name: 'Dictation', category: 'Listening Masters' },
    completedAt: localDate(session.clock.endedAt),
    student: { ...(firstName && { firstName }), ...(className && { className }) },
    vocabularySets: session.config.setIds.map(id => ({ id, title: sets.find(s => s.id === id)?.title || '' })),
    mode: mode.label,
    timeSpent: formatDuration(timeSpentMs(session.clock, session.clock.endedAt)),
    counts: { selected, assessed, firstAttempt: size('first-attempt'), improved: size('improved'), needsPractice: size('needs-practice'), notAssessed: size('not-assessed') },
    rounds,
    learningIntention: mode.learningIntention, successCriteria: mode.successCriteria, notes: learningNotes(mode.learningIntention),
    statement: SUMMARY_STATEMENT, note: SELF_ASSESSMENT_NOTE,
    groups: groups.filter(g => g.words.length)
  };
}

const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
// The details column of the card: [label, value].
export function summaryRows(summary, date) {
  const { counts } = summary;
  return [['Name', summary.student.firstName || '—'], ['Class', summary.student.className || '—'], ['Date', date],
    ['Vocabulary', summary.vocabularySets.map(s => s.title).join(', ')], ['Mode', summary.mode], ['Time spent', summary.timeSpent],
    ['Words', `${counts.assessed} of ${counts.selected} assessed`],
    ['First try', counts.assessed ? `${counts.firstAttempt} of ${counts.assessed} correct` : 'Not assessed'],
    ['Review', summary.rounds ? `${n(summary.rounds, 'round')} completed` : 'No rounds completed']];
}
// One sentence for the page, before the picture.
export function summaryLine({ counts }) {
  if (!counts.assessed) return `You have not checked any answers yet. Your summary lists ${counts.selected === 1 ? 'the word' : `all ${counts.selected} words`} as not assessed.`;
  return [`${counts.firstAttempt} correct on first attempt`, counts.improved && `${counts.improved} improved through review`,
    counts.needsPractice && `${counts.needsPractice} still ${counts.needsPractice === 1 ? 'needs' : 'need'} practice`, counts.notAssessed && `${counts.notAssessed} not assessed`].filter(Boolean).join(' · ') + '.';
}
