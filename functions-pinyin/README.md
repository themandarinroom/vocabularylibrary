# Pinyin publication Functions (codebase `pinyin`)

**Status: Phase D3, local only.** These functions are **not deployed** anywhere. Deploying them needs separate owner approval.

| Function | Type | What it does |
|---|---|---|
| `publishPinyinChart` | callable, `australia-southeast1` | Publishes a complete chart from the caller's own cloud drafts plus the current publication. It checks the teacher, the slots, draft ownership, every audio object, and the WebM/Opus bytes. One transaction writes the history entry and switches the manifest. Repeating the same request ID is safe. |
| `restorePinyinPublication` | callable | Republishes an earlier revision as a new revision, after checking that every object and token still exists. It deletes nothing. |
| `stripPinyinUploadToken` | Storage `onObjectFinalized` | Removes the download token the Web SDK adds at upload from each new `pinyin/**` draft object. Never runs on a published object. |
| `audit-orphans.js` | owner-run script, **read-only** | Lists orphaned objects, superseded versions, stray public tokens and missing objects. There is no delete option. |

## Design

The design is in the website repository, `docs/proposals/pinyin-phase-d/PHASE-D1-ARCHITECTURE.md` §6. The D3 report covers the decisions.

**Chart registry.** `charts.json` is generated from the website's content registry with `node scripts/export-pinyin-charts.mjs <path>`. The website test `tests/pinyin-publication.test.mjs` checks that the two match.

**Why a separate codebase.** The existing Functions source is split (shared standards §8). A separate Firebase codebase means:
- deploying this folder can never replace or delete the other Functions;
- deploying the other Functions can never touch these.

## Commands

```bash
npm install
npm run check
npm test                       # unit tests with in-memory fakes (21)
```

**Emulator end-to-end** (demo project only). Run it from the website repository, which holds the rules and the emulator config:

```bash
firebase emulators:exec --project demo-pinyin --config docs/proposals/pinyin-phase-d/firebase.d3-emulator.json \
  "node ../vocabularylibrary-pinyin-fns/functions-pinyin/test/emulator.e2e.js <out.json>"
```

**Future deploy.** Only with owner approval, Staging first, and only this codebase:

```bash
firebase deploy --config firebase.pinyin-functions.json --only functions:pinyin --project the-mandarin-room-staging
```

## Known emulator limitation

The local Storage emulator never removes or replaces a download token; it only appends. So token stripping and the token taken back after a failed publication cannot be proven locally. Cloud Storage deletes a custom metadata key that is set to `null`. **Check on Staging (D3.4)** that a draft's upload-token URL fails after upload.
