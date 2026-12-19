// Dictation v0.1: the Owner-confirmed practice modes (17 Dec; revised 19 Dec 2026). Pure data; no DOM, audio or network.
// Hear Chinese → write Pinyin, Hanzi, English, Pinyin + English or Hanzi + English. Hear English → write Pinyin,
// Hanzi, English + Pinyin, English + Hanzi or English + Pinyin + Hanzi. English only is never offered after hearing
// English (Owner, 19 Dec).
// Do not add modes without Owner approval.
//
// prompt: the language the student hears ('zh' = the Chinese word, 'en' = its English meaning).
// parts:  what the student writes by hand; each part is self-assessed (modes with a + have two or three, all must be right).
// needs:  the item fields a word must have to be used in this mode.

const mode = m => Object.freeze({ ...m, parts: Object.freeze(m.parts), needs: Object.freeze(m.needs) });

export const MODES = Object.freeze({
  'zh-pinyin': mode({ id: 'zh-pinyin', number: 1, prompt: 'zh', parts: ['pinyin'], needs: ['pinyin'],
    hear: 'Chinese', write: 'Pinyin', label: 'Listen in Chinese · write Pinyin',
    learningIntention: 'I am learning to listen to Mandarin words and write them in Pinyin.',
    successCriteria: 'I can listen to each word and write its Pinyin, then check my own answers.' }),
  'zh-hanzi': mode({ id: 'zh-hanzi', number: 2, prompt: 'zh', parts: ['hanzi'], needs: [],
    hear: 'Chinese', write: 'Hanzi', label: 'Listen in Chinese · write Hanzi',
    learningIntention: 'I am learning to listen to Mandarin words and write them in Hanzi (Chinese characters).',
    successCriteria: 'I can listen to each word and write it in Hanzi (Chinese characters), then check my own answers.' }),
  'zh-english': mode({ id: 'zh-english', number: 3, prompt: 'zh', parts: ['english'], needs: ['english'],
    hear: 'Chinese', write: 'English', label: 'Listen in Chinese · write English',
    learningIntention: 'I am learning to listen to Mandarin words and understand their meaning.',
    successCriteria: 'I can listen to each word and write its English meaning, then check my own answers.' }),
  'zh-pinyin-english': mode({ id: 'zh-pinyin-english', number: 4, prompt: 'zh', parts: ['pinyin', 'english'], needs: ['pinyin', 'english'],
    hear: 'Chinese', write: 'Pinyin + English', label: 'Listen in Chinese · write Pinyin + English',
    learningIntention: 'I am learning to listen to Mandarin words, write them in Pinyin and understand their meaning.',
    successCriteria: 'I can listen to each word and write both its Pinyin and its English meaning, then check my own answers.' }),
  'zh-hanzi-english': mode({ id: 'zh-hanzi-english', number: 5, prompt: 'zh', parts: ['hanzi', 'english'], needs: ['english'],
    hear: 'Chinese', write: 'Hanzi + English', label: 'Listen in Chinese · write Hanzi + English',
    learningIntention: 'I am learning to listen to Mandarin words, write them in Hanzi (Chinese characters) and understand their meaning.',
    successCriteria: 'I can listen to each word and write both its Hanzi (Chinese characters) and its English meaning, then check my own answers.' }),
  'en-pinyin': mode({ id: 'en-pinyin', number: 6, prompt: 'en', parts: ['pinyin'], needs: ['english', 'pinyin'],
    hear: 'English', write: 'Pinyin', label: 'Listen in English · write Pinyin',
    learningIntention: 'I am learning to recall Mandarin words in Pinyin from their English meaning.',
    successCriteria: 'I can listen to an English word and write the Mandarin word in Pinyin, then check my own answers.' }),
  'en-hanzi': mode({ id: 'en-hanzi', number: 7, prompt: 'en', parts: ['hanzi'], needs: ['english'],
    hear: 'English', write: 'Hanzi', label: 'Listen in English · write Hanzi',
    learningIntention: 'I am learning to recall and write Mandarin words in Hanzi (Chinese characters).',
    successCriteria: 'I can listen to an English word and write the Mandarin word in Hanzi (Chinese characters), then check my own answers.' }),
  'en-english-pinyin': mode({ id: 'en-english-pinyin', number: 8, prompt: 'en', parts: ['english', 'pinyin'], needs: ['english', 'pinyin'],
    hear: 'English', write: 'English + Pinyin', label: 'Listen in English · write English + Pinyin',
    learningIntention: 'I am learning to recall Mandarin words in Pinyin from their English meaning.',
    successCriteria: 'I can listen to an English word and write both the English word and the Mandarin word in Pinyin, then check my own answers.' }),
  'en-english-hanzi': mode({ id: 'en-english-hanzi', number: 9, prompt: 'en', parts: ['english', 'hanzi'], needs: ['english'],
    hear: 'English', write: 'English + Hanzi', label: 'Listen in English · write English + Hanzi',
    learningIntention: 'I am learning to recall and write Mandarin words in Hanzi (Chinese characters) from their English meaning.',
    successCriteria: 'I can listen to an English word and write both the English word and its Hanzi (Chinese characters), then check my own answers.' }),
  'en-english-pinyin-hanzi': mode({ id: 'en-english-pinyin-hanzi', number: 10, prompt: 'en', parts: ['english', 'pinyin', 'hanzi'], needs: ['english', 'pinyin'],
    hear: 'English', write: 'English + Pinyin + Hanzi', label: 'Listen in English · write English + Pinyin + Hanzi',
    learningIntention: 'I am learning to recall Mandarin words in both Pinyin and Hanzi (Chinese characters) from their English meaning.',
    successCriteria: 'I can listen to an English word and write the English word, its Chinese translation in Pinyin and Hanzi (Chinese characters), and then check my own answers.' })
});
export const MODE_ORDER = Object.freeze(Object.keys(MODES));
export const DEFAULT_MODE = 'zh-pinyin';
// Draft wording (D-16). Owner, 19 Dec: write "Hanzi (Chinese characters)".
export const LEARNING_TEXT_STATUS = 'draft';

// Writing time after the third playback (Owner brief §5): 5, 10 (default) or 15 seconds.
// Owner, 17 Dec: 10 / 15 (default) / 20 seconds (was 5 / 10 / 15). Any other value, e.g. an old link's write=5,
// falls back to the default.
export const WRITE_SECONDS = Object.freeze([10, 15, 20]);
export const DEFAULT_WRITE_SECONDS = 15;
export const validWriteSeconds = value => WRITE_SECONDS.includes(Number(value)) ? Number(value) : DEFAULT_WRITE_SECONDS;
// Students may choose one or two published vocabulary sets (Owner brief §3).
export const MAX_SETS = 2;
// Hard upper limit of the active session (Owner brief §6). Used by Phase C; listed here for the setup estimate.
export const SESSION_MS = 15 * 60 * 1000;

export const getMode = id => MODES[id] || null;
