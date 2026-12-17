# Listening Masters Production release

**Production Deployed — Pending Production Owner Acceptance**

Owner accepted the Staging release on 17 December 2026 and authorised branches, PRs, final reviews, squash merges, deployment, verification and documentation for the reviewed scope. See OWNER-ACCEPTANCE.md for all eight physical-device PASS results. No additional scope was introduced.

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


Final cross-repository live browser verification: 78/78 layout/navigation/route checks pass across desktop, iPad landscape, iPad portrait and phone. Both live games start correctly; corrected targeted setup/playback run passes 4/4 checks with no console problems. AI Voice speech-start/speech-end events were observed for both games (Bingo approximately 737 ms; Great Wall approximately 385 ms), followed by normal replay-ready status. This verifies the browser playback lifecycle, not physical audible output. Final audible acceptance remains with the Owner.

The first gameplay probe retained checkbox references after Bingo re-rendered its selection list, so its set-selection action did not take effect. Re-querying the live inputs after each render selected Numbers correctly (11 words, 3×3 Bingo enabled), and the targeted test passed. No application code or data was changed to resolve this harness issue. The original diagnostic log is retained for transparency.

## Remaining acceptance and limits

Final Production Owner smoke test is pending. The Owner's Staging physical-device/audio acceptance is recorded separately from automated browser checks. Automated playback telemetry cannot prove audible output on a physical device. No signed-in teacher writes or Production data mutations were exercised.

Owner live-site checklist:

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

Final release status must remain **Production Deployed — Pending Production Owner Acceptance** until the Owner completes the live-site smoke test. Existing Staging channel expires naturally on 31 December.
