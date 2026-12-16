// Pinyin D3 end-to-end check against the LOCAL emulators only (demo project; Auth, Firestore, Storage, Functions),
// with the proposed Pinyin rules. Synthetic WebM/Opus recordings; nothing touches Firebase.
//   run from the website repository (it owns the emulator config and the rules):
//   firebase emulators:exec --project demo-pinyin --config docs/proposals/pinyin-phase-d/firebase.d3-emulator.json \
//     "node ../vocabularylibrary-pinyin-fns/functions-pinyin/test/emulator.e2e.js <out.json>"
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {getStorage} = require('firebase-admin/storage');
const {getAuth} = require('firebase-admin/auth');
const {charts} = require('../publication');
const {auditPinyin} = require('../audit-orphans');
const {webmBytes, mp4Bytes} = require('./fakes');

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-pinyin';
if (!PROJECT.startsWith('demo-')) throw new Error('Emulator-only test: the project must be a demo- project.');
for (const key of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) if (!process.env[key]) throw new Error(`${key} is not set: run under firebase emulators:exec.`);
const BUCKET = `${PROJECT}.appspot.com`;
initializeApp({projectId: PROJECT, storageBucket: BUCKET});
const db = getFirestore();
const bucket = getStorage().bucket();
const SLOTS = charts.initials.slots;
const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/australia-southeast1`;
const STORAGE = `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`;
const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const results = [];
const notes = [];
const note = (name, detail) => { notes.push({name, detail}); console.log(`• NOTE ${name} ${JSON.stringify(detail)}`); };
const check = (name, ok, detail) => { results.push({name, ok: Boolean(ok), detail}); console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function teacherToken(email, {authorised = true, verified = true} = {}) {
  const user = await getAuth().createUser({email, password: 'emulator-only-password', emailVerified: verified});
  if (authorised) await db.doc(`authorizedTeachers/${user.uid}`).set({active: true});
  const response = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email, password: 'emulator-only-password', returnSecureToken: true})});
  const body = await response.json();
  return {uid: user.uid, idToken: body.idToken};
}

async function call(name, idToken, data) {
  const response = await fetch(`${FUNCTIONS}/${name}`, {method: 'POST', headers: {'Content-Type': 'application/json', ...(idToken ? {Authorization: `Bearer ${idToken}`} : {})}, body: JSON.stringify({data})});
  const body = await response.json();
  return body.error ? {error: body.error.status, message: body.error.message} : {result: body.result};
}

let clock = 1764900000000;
// A take saved the way the recorder saves it (object with an upload token + version + draft pointer).
async function record(teacher, slotId, {bytes, contentType = 'audio/webm;codecs=opus'} = {}) {
  const versionId = `v${clock++}-${crypto.randomBytes(4).toString('hex')}`;
  const data = bytes || webmBytes(clock);
  const path = `pinyin/initials/${slotId}/${versionId}.webm`;
  const uploadToken = crypto.randomUUID();
  await bucket.file(path).save(data, {resumable: false, metadata: {contentType, cacheControl: 'private, no-store', metadata: {ownerUid: teacher.uid, slotId, versionId, container: 'webm', codec: 'opus', firebaseStorageDownloadTokens: uploadToken}}});
  const common = {schemaVersion: 1, chartId: 'initials', slotId, storagePath: path, mimeType: contentType, container: 'webm', codec: 'opus', sizeBytes: data.length, durationMs: 1500};
  await db.doc(`pinyinAudioVersions/${versionId}`).set({...common, versionId, ownerUid: teacher.uid, createdAt: new Date()});
  await db.doc(`pinyinDrafts/${teacher.uid}/slots/${slotId}`).set({...common, versionId, contentVersion: 'initials-v1', ownerUid: teacher.uid, updatedAt: new Date()});
  return {versionId, path, uploadToken};
}
const draftsOf = async uid => Object.fromEntries((await db.collection(`pinyinDrafts/${uid}/slots`).get()).docs.map(doc => [doc.id, doc.data().versionId]));
const manifest = async () => (await db.doc('pinyinPublished/initials').get()).data();
const tokenUrl = (path, token) => `${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
const rid = () => `e2e-${crypto.randomBytes(6).toString('hex')}`;

(async () => {
  const A = await teacherToken('teacher.a@example.test');
  const B = await teacherToken('teacher.b@example.test');
  const stranger = await teacherToken('student@example.test', {authorised: false});

  // 1. Record all 46 (one with an upload token that the trigger must strip).
  const first = {};
  for (const slotId of SLOTS) first[slotId] = await record(A, slotId);
  await sleep(4000);   // let the Storage trigger run
  const sample = first['initials--b--initial'];
  const [sampleMeta] = await bucket.file(sample.path).getMetadata();
  check('the Storage trigger ran on the new draft object and updated its metadata', Number(sampleMeta.metageneration) >= 2, {metageneration: sampleMeta.metageneration});
  const leaked = await fetch(tokenUrl(sample.path, sample.uploadToken));
  // The Storage EMULATOR never removes a download token (verified separately: it only appends), so token removal can
  // only be confirmed on Staging (D3.4 checklist). Recorded as a note, not as a pass.
  note('emulator limitation: upload-token URL after stripping', {status: leaked.status, tokensStillListed: sampleMeta.metadata?.firebaseStorageDownloadTokens ? 'yes' : 'no'});
  const anonDraft = await fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(sample.path)}?alt=media`);
  check('anonymous read of a draft object is denied by the rules', anonDraft.status === 403, anonDraft.status);

  // 2. Unauthorised and incomplete publications.
  const allA = await draftsOf(A.uid);
  check('unauthenticated publish rejected', (await call('publishPinyinChart', null, {chartId: 'initials', expectedRevision: 0, slots: allA, requestId: rid()})).error === 'UNAUTHENTICATED');
  check('non-teacher publish rejected', (await call('publishPinyinChart', stranger.idToken, {chartId: 'initials', expectedRevision: 0, slots: allA, requestId: rid()})).error === 'PERMISSION_DENIED');
  const partial = {...allA}; delete partial['initials--w--example'];
  const incomplete = await call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 0, slots: partial, requestId: rid()});
  check('incomplete first publication rejected (45 of 46)', incomplete.error === 'FAILED_PRECONDITION' && /1 of 46/.test(incomplete.message), incomplete);
  check('teacher B cannot publish teacher A’s drafts', (await call('publishPinyinChart', B.idToken, {chartId: 'initials', expectedRevision: 0, slots: allA, requestId: rid()})).error === 'ABORTED');
  check('still nothing published', !(await manifest()));

  // 3. Complete publication; repeated click with the same request ID.
  const request = rid();
  const [p1, p1again] = await Promise.all([call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 0, slots: allA, requestId: request}), call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 0, slots: allA, requestId: request})]);
  check('complete 46-slot publication → r1', p1.result?.revision === 1 && p1again.result?.revision === 1, {p1, p1again});
  const r1 = await manifest();
  check('manifest has 46 entries and no owner or storage path', Object.keys(r1.recordings).length === 46 && !JSON.stringify(r1).includes(A.uid) && !JSON.stringify(r1).includes('storagePath'));
  check('double click published once (no r2)', !(await db.doc('pinyinPublications/initials--r2').get()).exists);
  const anonManifest = await fetch(`${FIRESTORE}/pinyinPublished/initials`);
  check('anonymous (student) can get the published manifest', anonManifest.status === 200, anonManifest.status);
  const anonHistory = await fetch(`${FIRESTORE}/pinyinPublications/initials--r1`);
  check('anonymous cannot read publication history', anonHistory.status === 403, anonHistory.status);
  const teacherHistory = await fetch(`${FIRESTORE}/pinyinPublications/initials--r1`, {headers: {Authorization: `Bearer ${B.idToken}`}});
  check('teachers can read publication history', teacherHistory.status === 200, teacherHistory.status);
  const audio = await fetch(r1.recordings['initials--b--initial'].url.replace('https://firebasestorage.googleapis.com', STORAGE));
  const audioBytes = Buffer.from(await audio.arrayBuffer());
  check('published audio downloads anonymously through its URL and is the recorded WebM', audio.status === 200 && audioBytes.subarray(0, 4).toString('hex') === '1a45dfa3', audio.status);
  const [pubMeta] = await bucket.file(sample.path).getMetadata();
  check('published object: public immutable cache, published marker', pubMeta.cacheControl === 'public, max-age=31536000, immutable' && pubMeta.metadata?.pinyinPublished === 'true', pubMeta);
  const clientWrite = await fetch(`${FIRESTORE}/pinyinPublished/initials?updateMask.fieldPaths=revision`, {method: 'PATCH', headers: {Authorization: `Bearer ${A.idToken}`, 'Content-Type': 'application/json'}, body: JSON.stringify({fields: {revision: {integerValue: '99'}}})});
  check('a teacher cannot write the manifest directly (rules)', clientWrite.status === 403, clientWrite.status);
  const overwrite = await fetch(`${STORAGE}/v0/b/${BUCKET}/o?name=${encodeURIComponent(sample.path)}`, {method: 'POST', headers: {Authorization: `Bearer ${A.idToken}`, 'Content-Type': 'audio/webm'}, body: webmBytes(999)});
  check('published audio cannot be overwritten by a client (rules)', overwrite.status === 403, overwrite.status);

  // 4. Replace one recording; students keep r1 until the switch.
  const replacement = await record(A, 'initials--zh--example');
  check('a new draft does not change the published chart', (await manifest()).recordings['initials--zh--example'].versionId === first['initials--zh--example'].versionId);
  const p2 = await call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 1, slots: {'initials--zh--example': replacement.versionId}, requestId: rid()});
  const r2 = await manifest();
  check('single replacement → r2 with exactly one changed slot', p2.result?.revision === 2 && JSON.stringify(p2.result.changedSlots) === '["initials--zh--example"]', p2);
  check('the other 45 entries are unchanged (same URLs)', SLOTS.filter(s => s !== 'initials--zh--example').every(s => JSON.stringify(r2.recordings[s]) === JSON.stringify(r1.recordings[s])));
  const oldUrl = r1.recordings['initials--zh--example'].url.replace('https://firebasestorage.googleapis.com', STORAGE);
  check('the replaced r1 recording still downloads (kept for rollback)', (await fetch(oldUrl)).status === 200);

  // 5. Concurrency and stale reviews.
  const da = await record(A, 'initials--d--initial');
  const tb = await record(B, 'initials--t--initial');
  const race = await Promise.all([call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 2, slots: {'initials--d--initial': da.versionId}, requestId: rid()}), call('publishPinyinChart', B.idToken, {chartId: 'initials', expectedRevision: 2, slots: {'initials--t--initial': tb.versionId}, requestId: rid()})]);
  check('concurrent publications: one succeeds, the other is ABORTED', race.filter(r => r.result).length === 1 && race.filter(r => r.error === 'ABORTED').length === 1, race);
  const loser = race[0].result ? tb : da;
  const [loserMeta] = await bucket.file(loser.path).getMetadata();
  check("the losing publication's token was taken back", loserMeta.metadata?.pinyinPublished !== 'true', loserMeta.metadata);
  const stale = await call('publishPinyinChart', B.idToken, {chartId: 'initials', expectedRevision: 2, slots: {'initials--t--initial': tb.versionId}, requestId: rid()});
  check('a stale review is refused', stale.error === 'ABORTED' || stale.error === 'FAILED_PRECONDITION', stale);

  // 6. Missing audio blocks publication; the active chart stays.
  const gone = await record(A, 'initials--g--initial');
  await bucket.file(gone.path).delete();   // test fixture only: simulates an object removed outside the app
  const missing = await call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 3, slots: {'initials--g--initial': gone.versionId}, requestId: rid()});
  check('missing audio object → refused, revision unchanged', missing.error === 'FAILED_PRECONDITION' && (await manifest()).revision === 3, missing);
  const fake = await record(A, 'initials--k--initial', {bytes: mp4Bytes()});
  const notWebm = await call('publishPinyinChart', A.idToken, {chartId: 'initials', expectedRevision: 3, slots: {'initials--k--initial': fake.versionId}, requestId: rid()});
  check('non-WebM bytes (labelled webm) → refused by the byte check', notWebm.error === 'FAILED_PRECONDITION', notWebm);

  // 7. Rollback.
  const beforeRestore = JSON.stringify(await draftsOf(A.uid));
  const restored = await call('restorePinyinPublication', B.idToken, {chartId: 'initials', fromRevision: 1, expectedRevision: 3, requestId: rid()});
  const r4 = await manifest();
  check('rollback to r1 → r4 (action restore), identical recordings', restored.result?.revision === 4 && r4.action === 'restore' && JSON.stringify(r4.recordings) === JSON.stringify(r1.recordings), restored);
  check('history r1–r4 all kept', (await Promise.all([1, 2, 3, 4].map(n => db.doc(`pinyinPublications/initials--r${n}`).get()))).every(s => s.exists));
  check('drafts untouched by rollback', JSON.stringify(await draftsOf(A.uid)) === beforeRestore);
  check('unauthorised rollback rejected', (await call('restorePinyinPublication', stranger.idToken, {chartId: 'initials', fromRevision: 2, expectedRevision: 4, requestId: rid()})).error === 'PERMISSION_DENIED');
  const r2zh = r2.recordings['initials--zh--example'];
  await bucket.file(`pinyin/initials/initials--zh--example/${r2zh.versionId}.webm`).delete();   // fixture: r2 audio lost
  const failedRestore = await call('restorePinyinPublication', A.idToken, {chartId: 'initials', fromRevision: 2, expectedRevision: 4, requestId: rid()});
  check('rollback to a revision with missing audio fails; r4 stays active', failedRestore.error === 'FAILED_PRECONDITION' && (await manifest()).revision === 4, failedRestore);

  // 8. Orphan audit (read-only). A superseded, never-published take is a type-2 finding.
  await record(A, 'initials--h--initial');
  await record(A, 'initials--h--initial');
  const audit = await auditPinyin({db, bucket});
  check('orphan audit is read-only and reports superseded versions and missing objects', audit.readOnly && audit.byType[2] >= 1 && audit.byType[4] >= 1, audit.byType);

  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} D3 emulator checks passed`);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({environment: 'local emulators only (demo-pinyin): auth, firestore, storage, functions; proposed rules; synthetic WebM/Opus', results, notes, audit: {counts: audit.counts, byType: audit.byType}}, null, 2));
  assert.equal(passed, results.length);
})().catch(error => { console.error(error); process.exitCode = 1; });
