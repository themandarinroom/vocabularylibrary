# Listening Masters Production release

**Production Accepted**

Owner accepted the Staging release on 17 December 2026 and authorised branches, PRs, final reviews, squash merges, deployment, verification and documentation for the reviewed scope. See the Staging acceptance and final Production acceptance records below for the two sets of eight PASS results. No additional scope was introduced.

## Source and deployment

| Repository | PR | Feature SHA | Production source SHA | Deployment |
|---|---|---|---|---|
| Website | https://github.com/themandarinroom/website-integration-staging/pull/11 | e30964bc29cd7015b59d07bafdb697d53b2d7d1d | 9d60aad716c3f8b4c7c59af5a9ee580828632f41 | Firebase Hosting version 2a842207fdf5f6c7; release 1797498595806000 |
| Vocabulary Library | https://github.com/themandarinroom/vocabularylibrary/pull/16 | da26d844a6a4ae68d995d28557dc9cbbcda09956 | 513e6ac59c7b74ce5301279ee1c3341110d72a7e | GitHub Pages build 1474465514; Actions run 50017804878 |

Website tag: `production/2026-12-17-2a842207fdf5f6c7` on the merged website source SHA. Website deployed first, then the Vocabulary Library header-only PR was squash-merged to publish Pages. Both final PR diffs and exact heads were reviewed; no conflicts or target-branch drift. Pinyin Phase E website PR #10 stays separate; no new Hanzi, Vocabulary or Dictation changes were incorporated.

## Gates and preserved scope

Before pushes/merges, refreshed remotes and verified 92/92 live website files on each canonical domain and 162/162 Vocabulary Library static files against their current baselines. Baseline website source: 019a448, Hosting e105315a975ff760; website target tip fc961b7 was documentation-only beyond it. Vocabulary Library baseline c413602.

Final candidate and exact merged source tests: website 249/249; Vocabulary Library 244/244. Syntax, static payload allowlist, Production rewrite guard and diff checks passed. The merged website build is byte-identical to the accepted release candidate. Clean canonical dependency archives used for the merged website build/tests.

Only website app.mjs and index.html cache key differ in the deployed website payload; the Vocabulary Library runtime diff consists of two HTML link-text substitutions. Legacy URL, identifiers, covers, card layouts, game engines, audio code, vocabulary, Firebase settings/rules, IAM and Functions unchanged. No Dictation card.

GitHub Pages run `50017804878` completed successfully; build `1474465514` reports `built` for `513e6ac`. All 162 public static application files matched the merged source after deployment.

## Live verification

- Website: 92/92 files match on each canonical domain (184 total comparisons).
- Initial website smoke: 19/19 route and navigation checks pass, including Home, Vocabulary, Topics, Pinyin, Hanzi, About, both activity routes and unauthenticated teacher entry pages.
- One browser-generated `/favicon.ico` 404 occurs on teacher entry pages. Reproduced against the previous Production payload; all three teacher entry HTML files are unchanged. This is a pre-existing issue, outside scope; no application exceptions or new application console errors.


Final cross-repository live browser verification: 78/78 layout/navigation/route checks pass across desktop, iPad landscape, iPad portrait and phone. Both live games start correctly; corrected targeted setup/playback run passes 4/4 checks with no console problems. AI Voice speech-start/speech-end events were observed for both games (Bingo approximately 737 ms; Great Wall approximately 385 ms), followed by normal replay-ready status. This verifies the browser playback lifecycle, not physical audible output. Physical-device acceptance remains distinct from this telemetry; the Owner subsequently completed final Production acceptance on 17 December 2026 (AEDT).

The first gameplay probe retained checkbox references after Bingo re-rendered its selection list, so its set-selection action did not take effect. Re-querying the live inputs after each render selected Numbers correctly (11 words, 3×3 Bingo enabled), and the targeted test passed. No application code or data was changed to resolve this harness issue. The original diagnostic log is retained for transparency.

## Historical smoke checklist and verification limits

The final Production Owner smoke test is complete: 8/8 PASS on 17 December 2026 (AEDT). The Owner's Staging and Production physical-device/audio acceptance is recorded separately from automated browser checks. Automated playback telemetry cannot prove audible output on a physical device. No signed-in teacher writes or Production data mutations were exercised.

Original live-site smoke checklist (completed; final eight-check results are recorded below):

1. Activities displays Listening Masters.
2. Legacy `/#/activities/listening-games` opens the correct title and approved subtitle; exactly Bingo and Build the Great Wall, no Dictation.
3. Bingo header, setup, Play, Listen and return navigation work, with audible playback.
4. Build the Great Wall header, setup, Start, Listen and return navigation work, with audible playback.
5. iPad landscape and portrait layouts remain correct.
6. Home, Vocabulary, Topics, Pinyin and Hanzi remain usable.

Staging Preview remains unchanged and expires naturally on 31 December 2026. No retention automation or infrastructure change.

## Rollback

Prior website Hosting release e105315a975ff760 / source 019a448. Any rollback follows the established approval and Hosting procedure; no rollback was needed. Vocabulary Library previous good commit c413602; revert only the two header substitutions through an approved PR. Never force-push/reset shared branches.

## Evidence

`outputs/listening-masters-release/` holds baseline/post-release byte comparisons, full regression logs, reviewed PR diffs, clean build, deploy result, Hosting release metadata, Pages build/run IDs and browser logs/screenshots. Earlier Staging evidence remains in `outputs/listening-masters-rename/`.

## Owner acceptance record

### Staging acceptance and authority

17 December 2026 — Owner Accepted — Approved for Production Release.

Owner reports all eight physical-device checks PASS:

1. Activities page displays Listening Masters.
2. Listening Masters title and subtitle are correct.
3. Bingo header displays Listening Masters.
4. Bingo Solo navigation and audio playback work correctly.
5. Build the Great Wall header displays Listening Masters.
6. Build the Great Wall navigation and audio playback work correctly.
7. Return navigation works correctly.
8. iPad landscape and portrait layouts work correctly.

The Owner explicitly authorised pushing approved branches, creating/reviewing/merging both PRs, deploying Production, verifying live and updating release documentation without further approval if scope remains unchanged and release gates pass. No Dictation or unrelated engine/audio/data/security/backend changes are authorised.

Historical release gate: the release remained pending Owner acceptance until the final live-site smoke test was completed on 17 December 2026 (AEDT). Final status is **Production Accepted**. Existing Staging channel expires naturally on 31 December.

## Final Production Owner acceptance

**Production Accepted — 17 December 2026 (AEDT).** The Owner completed the final live Production smoke test and authorised documentation-only closeout. All eight checks passed:

| Check | Result |
|---|---|
| Activities | PASS |
| Bingo | PASS |
| Build the Great Wall | PASS |
| Navigation | PASS |
| iPad Landscape | PASS |
| iPad Portrait | PASS |
| Home & Vocabulary | PASS |
| Topics, Pinyin & Hanzi | PASS |

Staging Owner acceptance: 8/8 PASS. Production Owner acceptance: 8/8 PASS. Historical regression and hosted evidence remains unchanged: website 249/249 tests; Vocabulary Library 244/244 tests; website 92/92 files on each canonical domain; Vocabulary Library 162/162 files.

## Completed milestone and Dictation v0.1 handover

**CLOSED — PRODUCTION ACCEPTED.** Listening Masters rename is a completed development milestone. Historical accepted functional baselines (not necessarily current remote heads):

- Website: `9d60aad716c3f8b4c7c59af5a9ee580828632f41` — PR #11; original release-documentation PR #12 (`b6fb3969fa547520510d8ed2395a0cc68b19d86f`). Hosting remains version `2a842207fdf5f6c7`, release `1797498595806000`; no new manual deployment for closeout.
- Vocabulary Library: `513e6ac59c7b74ce5301279ee1c3341110d72a7e` — PR #16; original release-documentation PR #17 (`c0599593d188a3b183373028018a7679cc47a35f`). The documentation-only Pages run `50018667145` / build `1474477553` succeeded without application changes.

Remote-head snapshot fetched at the start of closeout on 17 December 2026: website `origin/production` = `b6fb3969fa547520510d8ed2395a0cc68b19d86f`; Vocabulary Library `origin/main` = `c0599593d188a3b183373028018a7679cc47a35f`. Those are later documentation revisions, separately identified from the historical functional baselines. This closeout adds further documentation commits; final remote-head and automation metadata is retained in `outputs/listening-masters-closeout/REPORT.md` and the closeout PRs.

Dictation team: fetch and inspect the latest accepted remote heads before implementation; do not blindly check out these historical release commits. Parent section is **Activities / Listening Masters**. Preserve `/#/activities/listening-games`, reuse the current activity-card design, and preserve Bingo, Build the Great Wall and their audio functionality. Add the Dictation card only through the separately approved Dictation development workflow. No Dictation implementation or card is included in this closeout. Concurrent Pinyin, Hanzi and Dictation work remains independent.

## Closeout scope and known issue

Documentation only. Preserve application code, game/audio behaviour, vocabulary, Firebase rules/IAM/Functions and Hosting configuration. No manual Production deployment, history rewrite, branch/worktree deletion or unrelated revert. Verify the existing Pages automation after the documentation merge and confirm its application payload is unchanged. Allow the existing Staging Preview to expire naturally on **31 December 2026**; do not renew or delete it.

The pre-existing teacher-page `/favicon.ico` 404 is a **known, non-blocking issue**. It predates this release and is not fixed by this closeout. No functional release issue remains open.
