# Build the Great Wall 听词筑长城 — v0.2.1 (Solo)

A listening game for Prep–Year 6. Hear a Chinese word, choose the answer, earn a stone and build a section of the
Great Wall. Ten stones complete the wall and open one of five mystery-box videos. No sign-in, nothing saved or uploaded.

- **Entry:** `tools/great-wall/` (optional `?set=<id>[,<id>…]&level=easy|medium|challenge`).
- **Vocabulary:** published Vocabulary Library sets, read anonymously through `../listening-core/` (a byte-identical
  copy of Bingo Solo's Production-locked data layer). Look-alike Chinese entries are asked once.
- **Sets:** students can tick one or more published sets; their words are merged and a Chinese word in more than
  one set is asked once.
- **Levels:** Easy 2, Medium 3, Challenge 4 choices; a level needs that many different words.
- **Audio:** Teacher Voice first, AI Voice as fallback (Bingo Solo's iPad-tested order and timing). The next word's
  recording is looked up in advance so it can start inside the student's tap.
- **Answers:** pictures when the target and its distractors all have their own picture; otherwise Chinese characters
  (a question never mixes the two). No Pinyin during questions. Distractors never share an English meaning with the
  target or each other when the pool allows (`meaningKey`, `answer-display.mjs`).
- **Answer display:** a text toggle below the cards switches between the original display (pictures or Chinese
  characters) and the stored English meanings: *English* ↔ *Pictures* / *Chinese* (*Original* is reserved for mixed
  choices). Presentation only — same cards, order, question, stones, audio and Listening Break. Kept for the game and
  for Build Again; a game started from the setup screen begins with the original display. Nothing is stored.
- **Wrong answers:** no message and no lasting mark — the card gives a brief shake and stays exactly as it was, and
  every card stays selectable (no answering by elimination). No stone is lost or earned.
- **Listening Break:** Bingo Solo's shared guard (`../bingo-board/listen-guard.mjs`), with its own storage key.
- **Wall:** fixed layout in `wall.mjs`; a stone can only go where every stone beneath it is already built.
- **Rewards:** `rewards.mjs` + `media/` (see `media/CREDITS.md`): five licensed 15-second clips, one per mystery box.
- **Scene:** `scene.mjs` draws the storybook landscape, bevelled sandstone blocks, watchtower and the yellow dragon
  brazier. When the wall is finished, three yellow dragon banners (`media/dragon-flag.webp`) wave on the wall and the
  beacon is lit and sends up smoke.

`../listening-core/` (`rounds.mjs`, `vocabulary.mjs`, `audio-player.mjs`, `library.mjs`) has no Great Wall rules and is
meant for future listening games (Picture Puzzle, Mandarin Maze).

Tests: `node --test tests/*.test.mjs` (from the repository root).

## Changelog

| Version | Status | Changes |
|---|---|---|
| v0.2.1 | **Staging — pending Owner acceptance** (not in Production) | Original / English answer-display toggle (borderless, regular weight; labels English / Pictures / Chinese / Original); progress, question, audio and Listening Break preserved when switching; no instruction text under Listen; no written wrong-answer feedback; wrong cards stay unchanged and selectable; duplicate-meaning safeguard; responsive card-size refinements. Record: `docs/GREAT_WALL_V0.2.1.md`. |
| v0.2 + Listening Break | Production (`4f78de6`, #8, 28 Nov 2026) | 5 Listen taps in 2 s → 30 s Listening Break (shared Bingo Solo guard, separate key). |
| v0.2 | Production (22 Nov 2026) | 15 s reward videos, left wall section, dragon banners, beacon fire and smoke, multi-set choice. |
| v0.1 | Production (22 Nov 2026) | First release (`8ab9ab5`). |
