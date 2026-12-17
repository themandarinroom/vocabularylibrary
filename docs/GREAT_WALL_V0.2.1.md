# Build the Great Wall v0.2.1 — release record

**Release status: v0.2.1 — Staging, pending Owner acceptance.**

Not in Production. Not Production Accepted. No push, Pull Request, merge, release tag or Production deployment has been made. Each of those needs the Owner's explicit approval (`AGENTS.md` §2, §5 and §6).

## Summary

v0.2.1 is a round of classroom improvements to Build the Great Wall v0.2:

1. **Original / English answer display toggle.**
   - The default is the original display: pictures, or Chinese characters for questions that cannot use pictures (unchanged question-level rule).
   - The toggle switches all answer choices to their stored English meanings and back.
2. **Game progress preserved when switching.**
   - Same cards, order, question and stones; no audio and no new question.
   - Not counted by the Listening Break guard, and locked during a break.
3. **Simplified toggle:** borderless, regular weight, dark green, labels English / Pictures / Chinese / Original. The accessible name keeps the action ("Show English").
4. **No instruction text** under the Listen button.
5. **No written wrong-answer feedback.**
6. **Wrong answer cards unchanged and selectable.**
   - Never faded, dashed, recoloured or disabled, so the answer cannot be found by elimination.
   - No stone, same question.
   - The existing brief shake remains.
7. **Responsive layout and card sizing.**
   - Card sizes are identical in both displays.
   - Picture and scene sizes are identical to Production v0.2 on iPad landscape and portrait, laptop and phone.
   - On iPad and laptop the whole panel stays on one screen.

Also included:
- A duplicate-meaning safeguard: `listening-core/rounds.mjs` `buildQuestion` takes an optional `meaningKey` (default off), so two choices never share an English meaning when the pool allows.
- Chinese-character cards keep one size in both displays.

## Baseline and source

- **Production baseline:** `main` = `efe92dc` (#18), GitHub Pages built. Great Wall on Production is v0.2 with the Listening Break (`4f78de6`, #8) and the Listening Masters header text (`513e6ac`, #16).
- **Branch:** `claude/great-wall-answer-display` (local worktree; the push guard is unchanged).
- **Final v0.2.1 code commit:** **`1fec707`**. This record is committed on top of it, as documentation only.

## Implementation history

| Commit | Change | Verification status |
|---|---|---|
| `228ea13` | Pictures / English toggle, duplicate-meaning safeguard, responsive sizing | Superseded by Owner decisions D-1 to D-4 |
| `30939a7` | D-1 to D-4: original-display default (pictures or Chinese), labels, card-size rebalancing | Superseded by `82a60e4` |
| `82a60e4` | Chinese-character cards keep one size in both displays | **MacBook Chrome: Owner PASS**; D-1 to D-3 accepted; D-4 accepted in principle; fixed card dimensions accepted |
| `8ad0f0d` | Borderless text toggle, labels without "Show", weight 400 | Staging-tested by Claude; Owner verification superseded by v0.2.1 final |
| `1fec707` | **v0.2.1 final:** no instruction text; no wrong-answer message or marking; Production picture and scene sizes restored; version metadata, README changelog | **Owner verification pending** |

## Files changed versus `efe92dc`

**Code**
- `tools/great-wall/app.mjs`, `index.html`, `styles.css` and `README.md`
- `tools/great-wall/answer-display.mjs` (new)
- `tools/great-wall/game.mjs` (passes `meaningKey` through)
- `tools/listening-core/rounds.mjs` (optional `meaningKey`, default off; used only by Great Wall)

**Tests**
- `tests/great-wall-answer-display.test.mjs` (new)
- Stylesheet cache key `gw-0.2.4` updated in `tests/great-wall-listen-guard.test.mjs` and `tests/listening-games-header.test.mjs`

**Documentation:** this file.

**Not changed:**
- `tools/bingo-board/`, `js/`
- `listening-core/shared`, `audio-player.mjs`, `vocabulary.mjs`, `library.mjs`
- the scene artwork, reward videos, wall rules and scoring
- Firebase configuration, rules and data

**Version metadata**
- Header badge "v0.2.1 · Solo"
- Footer "Great Wall v0.2.1 · Dec 2026"
- `README.md` title and changelog
- Stylesheet cache key `gw-0.2.4`

## Staging deployment

- **Channel:** `great-wall-answer-display` on `the-mandarin-room-staging`, https://the-mandarin-room-staging--great-wall-answer-display-dhv5kjfb.web.app/ (expires 31 Dec 2026). The `live` Staging channel is untouched.
- **Payload:** `git archive 1fec707` of the following, 36 files:
  - `tools/great-wall`
  - `tools/listening-core`
  - `tools/bingo-board/listen-guard.mjs`
  - the brand CSS and emblem
- **Deployed with:** `firebase hosting:channel:deploy great-wall-answer-display --expires 14d --project the-mandarin-room-staging`, through the established staging guard. The guard was re-tested and refuses `the-mandarin-room`.
- **Verified on 17 Dec 2026:**
  - 36/36 served files are byte-identical to the payload.
  - All five reward videos answer `206 video/mp4`.

## Regression results (`1fec707`)

**Unit tests:** `node --test tests/*.test.mjs` → **261/261 pass**.

**Browser harness:** headless Chrome; real game code and videos; synthetic vocabulary, audio and pictures. **26/26 pass**, covering:
- default display
- English and restore
- same card elements and positions
- **a wrong answer leaves every card's look, position and availability unchanged**, in the picture, English and Chinese displays, including a second tap on the same card
- correct and incorrect answers in both displays
- the mode carrying over and Build Again
- refresh returns to setup with nothing saved
- picture-less and mixed sets
- the duplicate-meaning safeguard
- full games
- the Listening Break
- no audio side effects
- the reward video
- layout at 8 viewports: iPad 7/9 landscape 1080×734 and portrait 810×1004, desktop, laptop and two phone sizes
- no console errors

**Real-vocabulary before/after:** Production v0.2 against Staging v0.2.1, same question:

| Viewport | Picture card | Rendered picture | Scene | Panel fits on one screen |
|---|---|---|---|---|
| iPad landscape 1080×734 | 184×170 = Production | 143×148 = Production | 411 = Production | yes (728 ≤ 734) |
| iPad portrait 810×1004 | 171×161 = Production | 134×139 = Production | 446 = Production | yes (999 ≤ 1004) |

## Acceptance

| Item | Status |
|---|---|
| Owner decisions D-1 (refresh), D-2 (original/English, question-level rule), D-3 (display preference) | **Accepted** |
| D-4 card sizes; fixed card dimensions across displays | **Accepted in principle.** v0.2.1 now matches Production picture sizes; final visual acceptance after the iPad tests |
| MacBook Chrome, build `82a60e4` | **PASS** (Owner) |
| MacBook Chrome, final v0.2.1 build `1fec707` | **Pending** Owner verification |
| Physical iPad 7 (landscape and portrait) | **Pending** — devices currently unavailable |
| Physical iPad 9 (landscape and portrait) | **Pending** — devices currently unavailable |
| Production release | **Not authorised.** Not started |

## Physical iPad checklist (iPad 7 and iPad 9, landscape and portrait)

1. A pictures set starts with pictures. There is no instruction text under Listen. The toggle under the cards reads **English**.
2. **English** shows every meaning, centred, with nothing cut off. **Pictures** restores the same pictures in the same places.
3. Prep Numbers and Year 3 Age start in Chinese characters. **English** shows the meanings, and **Chinese** restores the characters. The cards do not change size.
4. A wrong tap: no message, the card looks the same after its brief shake, and all cards can still be tapped. No stone is earned and the question stays.
5. A correct tap: the existing "Correct!" feedback appears, a stone is earned, and the display mode stays on the next question.
6. Switching never starts or stops sound and never changes the question or stones (check at 3/10).
7. Five quick Listen taps → Listening Break. The toggle does nothing during it. Afterwards, the same question and display return.
8. Rotate: pictures look as large as in v0.2, and "Change words or level" is reachable without scrolling.
9. Finish a game → mystery box → 15 s video → **Build Again** keeps the display. Change words → Start returns to the original display.

## On approval (not yet authorised)

- Push the branch to the explicit URL, open a Pull Request against `main` and squash-merge (`AGENTS.md` §6).
- Wait for the Pages build, verify the live files byte for byte and smoke-test.
- Add the `AGENTS.md` §7 row; the previous good commit is `efe92dc`.
- Mark this record Production Accepted only after the Owner's explicit authorisation.
