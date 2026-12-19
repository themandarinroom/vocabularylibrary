# Dictation 听写 — v0.1 (Solo)

A listening and handwriting activity for Prep–Year 6 in Listening Masters. The student hears each word three times,
writes it on paper or a whiteboard, checks their own answers, practises the words that were not right yet and can save
a Learning Summary picture. No sign-in, nothing uploaded.

- **Entry:** `tools/dictation/` (optional `?set=<id>[,<id>]&mode=<mode>&write=10|15|20&years=<n>[,<n>…]`).
- **Vocabulary:** one or two published Vocabulary Library sets, read anonymously through `../listening-core/`.
- **Practice Mode:** hear Chinese or English, write Pinyin (without tone marks), Hanzi, English or a combination: ten
  modes in `model/modes.mjs`. Hear English never offers English alone.
- **Dictation:** normal, slow (0.5×), normal, then 10, 15 (default) or 20 seconds to write. `model/sequencer.mjs`.
- **Session clock:** 15 minutes from "I'm ready", as an absolute deadline. Pausing, refreshing or switching tabs never
  extends it. Finishing early still lets the student check the words already heard. `model/clock.mjs`.
- **Checking:** answers appear only after the dictation. The student ticks each part; unheard words with no tick are
  "not assessed", never wrong.
- **Practice:** listen and choose, listen and write, check; later rounds contain only the words still not right. No
  points, and wrong choices are not reported.
- **Learning Summary:** A5 or A6 PNG made on the device, with no time limit. It uses `../learning-record-export/` and
  `../learning-record/` unchanged. The optional first name and class stay in page memory and the picture.
- **Audio:** Teacher Voice first, AI Voice as fallback; English is AI Voice only. All speech goes through the gate in
  `audio/voices.mjs`: cancelling speech that has not started silences Chrome on Mac until it is restarted.
- **Listening Break:** Bingo Solo's shared guard (`../bingo-board/listen-guard.mjs`), with its own storage key. Only the
  student's own Listen taps count, not automatic playback.
- **Stored on the device:** the session in this tab's `sessionStorage` (kept for two hours after its deadline) and the
  Listening Break time. No name or class.
- **Diagnostics:** `?diag=1` shows an on-page event log; it is not stored or sent.

Tests: `node --test tests/dictation-*.test.mjs`. When a versioned module changes, change `?v=dictation-…` everywhere in
this folder together; `voices.mjs` must have one address, or there are two speech gates.
