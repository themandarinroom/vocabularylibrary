// Unit tests for the Pinyin publication Functions, with in-memory Firestore and Storage fakes and synthetic
// WebM/Opus bytes. The emulator suite (test/emulator.e2e.js) repeats the key paths against real emulators.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {createPinyinPublication, inspectWebmOpus, audioPath, charts, constants} = require('../publication');
const {fakeDb, fakeBucket, webmBytes, mp4Bytes} = require('./fakes');

const SLOTS = charts.initials.slots;
const A = {uid: 'teacherA', token: {email_verified: true}};
const B = {uid: 'teacherB', token: {email_verified: true}};

function setup() {
  const db = fakeDb();
  const bucket = fakeBucket();
  db.put('authorizedTeachers/teacherA', {active: true});
  db.put('authorizedTeachers/teacherB', {active: true});
  db.put('authorizedTeachers/inactive', {active: false});
  let n = 0;
  const service = createPinyinPublication({db, bucket, FieldValue: {serverTimestamp: () => 'SERVER_TIME'}, randomUUID: () => `published-token-${++n}`});
  let clock = 1764900000000;
  // Records a take the way the recorder does: object (with an upload token) + version + draft pointer.
  function record(auth, slotId, {bytes, contentType, durationMs = 1500} = {}) {
    const versionId = `v${clock++}-${crypto.randomBytes(4).toString('hex')}`;
    const data = bytes || webmBytes(clock);
    const path = audioPath('initials', slotId, versionId);
    bucket.upload(path, data, {contentType, custom: {ownerUid: auth.uid, slotId, versionId, container: 'webm', codec: 'opus'}});
    const common = {schemaVersion: 1, chartId: 'initials', slotId, storagePath: path, mimeType: contentType || 'audio/webm;codecs=opus', container: 'webm', codec: 'opus', sizeBytes: data.length, durationMs};
    db.put(`pinyinAudioVersions/${versionId}`, {...common, versionId, ownerUid: auth.uid, createdAt: 't'});
    db.put(`pinyinDrafts/${auth.uid}/slots/${slotId}`, {...common, versionId, contentVersion: 'initials-v1', ownerUid: auth.uid, updatedAt: 't'});
    return versionId;
  }
  const recordAll = auth => Object.fromEntries(SLOTS.map(slotId => [slotId, record(auth, slotId)]));
  const rid = () => `req-${crypto.randomBytes(6).toString('hex')}`;
  const publish = (auth, slots, expectedRevision = 0, requestId = rid()) => service.publish(auth, {chartId: 'initials', expectedRevision, slots, requestId});
  const restore = (auth, fromRevision, expectedRevision, requestId = rid()) => service.restore(auth, {chartId: 'initials', fromRevision, expectedRevision, requestId});
  const manifest = () => db.read('pinyinPublished/initials');
  const history = revision => db.read(`pinyinPublications/initials--r${revision}`);
  const object = versionId => [...bucket.objects.values()].find(item => item.metadata.metadata.versionId === versionId)?.metadata;
  return {db, bucket, service, record, recordAll, publish, restore, manifest, history, object, rid};
}
const rejects = (promise, code, pattern) => assert.rejects(promise, error => { assert.equal(error.code, code, error.message); if (pattern) assert.match(error.message, pattern); return true; });

test('the chart copy has the 46 accepted slot IDs, unique and well formed', () => {
  assert.equal(SLOTS.length, 46);
  assert.equal(new Set(SLOTS).size, 46);
  for (const slotId of SLOTS) assert.match(slotId, /^initials--[a-z]{1,2}--(initial|example)$/);
  assert.equal(SLOTS[0], 'initials--b--initial');
  assert.equal(SLOTS[45], 'initials--w--example');
  assert.equal(charts.initials.contentVersion, 'initials-v1');
});

test('byte check recognises WebM/Opus and rejects MP4', () => {
  assert.deepEqual(inspectWebmOpus(webmBytes(1)), {container: 'webm', codec: 'opus'});
  assert.deepEqual(inspectWebmOpus(mp4Bytes()), {container: '', codec: ''});
});

test('first publication: all 46 drafts → r1; public manifest has no private fields; history keeps the owner', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  const uploadTokens = Object.fromEntries(Object.values(slots).map(v => [v, t.object(v).metadata.firebaseStorageDownloadTokens]));
  const out = await t.publish(A, slots);
  assert.deepEqual([out.revision, out.action, out.changedSlots.length], [1, 'publish', 46]);
  const m = t.manifest();
  assert.equal(m.revision, 1);
  assert.equal(Object.keys(m.recordings).length, 46);
  assert.deepEqual(Object.keys(m.recordings), SLOTS, 'manifest keeps registry order');
  for (const [slotId, entry] of Object.entries(m.recordings)) {
    assert.deepEqual(Object.keys(entry).sort(), ['durationMs', 'mimeType', 'sizeBytes', 'url', 'versionId']);
    assert.equal(entry.versionId, slots[slotId]);
    const meta = t.object(entry.versionId);
    const token = new URL(entry.url).searchParams.get('token');
    assert.equal(meta.metadata.firebaseStorageDownloadTokens, token, 'URL token is the object token');
    assert.notEqual(token, uploadTokens[entry.versionId], 'the upload token is never the published token');
    assert.equal(meta.cacheControl, constants.PUBLIC_CACHE);
    assert.equal(meta.metadata.pinyinPublished, 'true');
  }
  assert.ok(!JSON.stringify(m).includes('teacherA'), 'no teacher uid in the public manifest');
  assert.ok(!JSON.stringify(m).includes('pinyinDrafts'), 'no draft reference in the public manifest');
  const h = t.history(1);
  assert.equal(h.publishedBy, 'teacherA');
  assert.equal(h.previousRevision, null);
  assert.equal(h.recordings['initials--b--initial'].ownerUid, 'teacherA');
  assert.ok(h.recordings['initials--b--initial'].md5Hash);
});

test('incomplete first publication is rejected and changes nothing', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  delete slots['initials--w--example'];
  await rejects(t.publish(A, slots), 'failed-precondition', /1 of 46 recordings are missing/);
  assert.equal(t.manifest(), undefined);
  assert.equal(t.object(Object.values(slots)[0]).metadata.pinyinPublished, undefined, 'no token was issued');
});

test('unauthorised callers cannot publish or restore', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await rejects(t.publish(null, slots), 'unauthenticated');
  await rejects(t.publish({uid: 'teacherA', token: {email_verified: false}}, slots), 'permission-denied');
  await rejects(t.publish({uid: 'stranger', token: {email_verified: true}}, slots), 'permission-denied');
  await rejects(t.publish({uid: 'inactive', token: {email_verified: true}}, slots), 'permission-denied');
  await rejects(t.restore({uid: 'stranger', token: {email_verified: true}}, 1, 2), 'permission-denied');
  assert.equal(t.manifest(), undefined);
});

test('invalid requests are rejected', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await rejects(t.publish(A, {...slots, 'initials--zz--initial': 'v1764900000000-00000000'}), 'invalid-argument', /Unknown recording slot/);
  await rejects(t.publish(A, {'initials--b--initial': 'not-a-version'}), 'invalid-argument');
  await rejects(t.publish(A, {}), 'invalid-argument');
  await rejects(t.service.publish(A, {chartId: 'finals', expectedRevision: 0, slots, requestId: t.rid()}), 'invalid-argument', /Unknown Pinyin chart/);
  await rejects(t.service.publish(A, {chartId: 'initials', expectedRevision: 0, slots, requestId: t.rid(), extra: 1}), 'invalid-argument');
  await rejects(t.service.publish(A, {chartId: 'initials', expectedRevision: -1, slots, requestId: t.rid()}), 'invalid-argument');
});

test("a teacher cannot publish another teacher's drafts", async () => {
  const t = setup();
  const slotsA = t.recordAll(A);
  await rejects(t.publish(B, slotsA), 'aborted', /draft changed or was removed/);
  // B's own draft pointer forged to A's version (the rules forbid this; the Function checks it too).
  t.recordAll(B);
  const forged = t.db.read('pinyinDrafts/teacherB/slots/initials--b--initial');
  t.db.put('pinyinDrafts/teacherB/slots/initials--b--initial', {...forged, versionId: slotsA['initials--b--initial']});
  const slotsB = Object.fromEntries(SLOTS.map(slotId => [slotId, t.db.read(`pinyinDrafts/teacherB/slots/${slotId}`).versionId]));
  await rejects(t.publish(B, slotsB), 'failed-precondition', /not valid WebM\/Opus drafts of yours/);
  assert.equal(t.manifest(), undefined);
});

test('missing or invalid audio objects block publication and issued tokens are taken back', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  t.bucket.objects.delete(audioPath('initials', 'initials--m--example', slots['initials--m--example']));
  await rejects(t.publish(A, slots), 'failed-precondition', /missing or invalid/);
  assert.equal(t.manifest(), undefined);
  const b = t.object(slots['initials--b--initial']);
  assert.equal(b.metadata.pinyinPublished, undefined);
  assert.equal(b.metadata.firebaseStorageDownloadTokens, undefined, 'the published token was removed again');
  assert.equal(b.cacheControl, constants.DRAFT_CACHE);

  const t2 = setup();
  const slots2 = t2.recordAll(A);
  t2.record(A, 'initials--p--initial', {bytes: mp4Bytes(), contentType: 'audio/webm;codecs=opus'});   // lies about its type
  const fresh = Object.fromEntries(SLOTS.map(slotId => [slotId, t2.db.read(`pinyinDrafts/teacherA/slots/${slotId}`).versionId]));
  await rejects(t2.publish(A, fresh), 'failed-precondition', /missing or invalid/);
  assert.equal(t2.manifest(), undefined);
  assert.ok(slots2);

  const t3 = setup();
  t3.recordAll(A);
  const vid = t3.record(A, 'initials--f--initial', {contentType: 'audio/mp4'});
  const slots3 = Object.fromEntries(SLOTS.map(slotId => [slotId, t3.db.read(`pinyinDrafts/teacherA/slots/${slotId}`).versionId]));
  assert.equal(slots3['initials--f--initial'], vid);
  await rejects(t3.publish(A, slots3), 'failed-precondition', /not valid WebM\/Opus/);
});

test('replacing one recording: r2 changes one slot, the other 45 and r1 stay intact; drafts are untouched', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await t.publish(A, slots);
  const r1 = t.manifest();
  const newVersion = t.record(A, 'initials--zh--example');
  const draftsBefore = JSON.stringify([...t.db.docs].filter(([path]) => path.startsWith('pinyinDrafts/')));
  assert.equal(t.manifest().recordings['initials--zh--example'].versionId, slots['initials--zh--example'], 'students still hear the old recording before publishing');
  const out = await t.publish(A, {'initials--zh--example': newVersion}, 1);
  assert.deepEqual([out.revision, out.changedSlots], [2, ['initials--zh--example']]);
  const r2 = t.manifest();
  for (const slotId of SLOTS) {
    if (slotId === 'initials--zh--example') assert.equal(r2.recordings[slotId].versionId, newVersion);
    else assert.deepEqual(r2.recordings[slotId], r1.recordings[slotId], `${slotId} carried unchanged (same URL)`);
  }
  assert.equal(t.history(1).revision, 1, 'r1 history kept');
  assert.equal(t.history(2).previousRevision, 1);
  const old = t.object(slots['initials--zh--example']);
  assert.equal(old.metadata.firebaseStorageDownloadTokens, new URL(r1.recordings['initials--zh--example'].url).searchParams.get('token'), 'the replaced recording keeps its published token (rollback works)');
  assert.equal(JSON.stringify([...t.db.docs].filter(([path]) => path.startsWith('pinyinDrafts/'))), draftsBefore, 'publishing never changes drafts');
});

test('a second teacher can replace a slot with their own draft; ownership is recorded per slot', async () => {
  const t = setup();
  await t.publish(A, t.recordAll(A));
  const bVersion = t.record(B, 'initials--x--initial');
  const out = await t.publish(B, {'initials--x--initial': bVersion}, 1);
  assert.equal(out.revision, 2);
  const h = t.history(2);
  assert.equal(h.publishedBy, 'teacherB');
  assert.equal(h.recordings['initials--x--initial'].ownerUid, 'teacherB');
  assert.equal(h.recordings['initials--b--initial'].ownerUid, 'teacherA');
});

test('nothing to publish when the selected versions are already live', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await t.publish(A, slots);
  await rejects(t.publish(A, slots, 1), 'failed-precondition', /already published/);
});

test('a stale review (expected revision) is refused', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await t.publish(A, slots);
  const v = t.record(A, 'initials--b--initial');
  await rejects(t.publish(A, {'initials--b--initial': v}, 0), 'aborted', /changed since you reviewed/);
  assert.equal(t.manifest().revision, 1);
});

test('repeated Publish clicks with the same request ID publish once', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  const [first, second] = await Promise.all([t.publish(A, slots, 0, 'click-once-1234'), t.publish(A, slots, 0, 'click-once-1234')]);
  assert.equal(first.revision, 1);
  assert.equal(second.revision, 1);
  assert.ok(first.repeated || second.repeated);
  const third = await t.publish(A, slots, 0, 'click-once-1234');
  assert.deepEqual([third.revision, third.repeated], [1, true]);
  assert.equal(t.history(2), undefined);
  // Every published object still has its token: the repeated request did not revert anything.
  for (const entry of Object.values(t.manifest().recordings)) assert.equal(t.object(entry.versionId).metadata.firebaseStorageDownloadTokens, new URL(entry.url).searchParams.get('token'));
});

test('concurrent publications: exactly one wins; the other is told to reload', async () => {
  const t = setup();
  await t.publish(A, t.recordAll(A));
  const va = t.record(A, 'initials--d--initial');
  const vb = t.record(B, 'initials--t--initial');
  const results = await Promise.allSettled([t.publish(A, {'initials--d--initial': va}, 1), t.publish(B, {'initials--t--initial': vb}, 1)]);
  const ok = results.filter(r => r.status === 'fulfilled');
  const lost = results.filter(r => r.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.equal(lost.length, 1);
  assert.equal(lost[0].reason.code, 'aborted');
  assert.equal(t.manifest().revision, 2);
  const loserVersion = ok[0].value.changedSlots[0] === 'initials--d--initial' ? vb : va;
  assert.equal(t.object(loserVersion).metadata.pinyinPublished, undefined, "the loser's token was taken back");
});

test('a draft changed during publication aborts it; the active chart is unchanged', async () => {
  const t = setup();
  await t.publish(A, t.recordAll(A));
  const v = t.record(A, 'initials--g--initial');
  t.db.hooks.beforeCommit = null;
  t.bucket.hooks.afterSetMetadata = async () => { t.bucket.hooks.afterSetMetadata = null; t.record(A, 'initials--g--initial'); };
  await rejects(t.publish(A, {'initials--g--initial': v}, 1), 'aborted', /draft changed during publication/);
  assert.equal(t.manifest().revision, 1);
  assert.equal(t.object(v).metadata.pinyinPublished, undefined);
});

test('an interrupted publication (commit fails) leaves r1 active; retrying the same request succeeds', async () => {
  const t = setup();
  await t.publish(A, t.recordAll(A));
  const v = t.record(A, 'initials--k--example');
  t.db.hooks.failCommit = Object.assign(new Error('UNAVAILABLE: network'), {code: 14});
  await assert.rejects(t.publish(A, {'initials--k--example': v}, 1, 'retry-me-123'), /network/);
  assert.equal(t.manifest().revision, 1);
  assert.equal(t.history(2), undefined);
  const out = await t.publish(A, {'initials--k--example': v}, 1, 'retry-me-123');
  assert.equal(out.revision, 2);
  assert.equal(t.manifest().recordings['initials--k--example'].versionId, v);
});

test('rollback restores an earlier publication as a new revision; history and drafts are preserved', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await t.publish(A, slots);
  const r1 = t.manifest();
  await t.publish(A, {'initials--b--initial': t.record(A, 'initials--b--initial')}, 1);
  const drafts = JSON.stringify([...t.db.docs].filter(([path]) => path.startsWith('pinyinDrafts/')));
  const out = await t.restore(B, 1, 2);
  assert.deepEqual([out.revision, out.action, out.sourceRevision, out.changedSlots], [3, 'restore', 1, ['initials--b--initial']]);
  const r3 = t.manifest();
  assert.deepEqual(r3.recordings, r1.recordings, 'the restored chart is exactly r1');
  assert.equal(r3.sourceRevision, 1);
  assert.equal(t.history(2).revision, 2, 'the newer publication is kept');
  assert.equal(t.history(3).publishedBy, 'teacherB');
  assert.equal(JSON.stringify([...t.db.docs].filter(([path]) => path.startsWith('pinyinDrafts/'))), drafts);
});

test('rollback is refused when the target is missing, current, or its audio is gone; nothing changes', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  await t.publish(A, slots);
  await t.publish(A, {'initials--b--initial': t.record(A, 'initials--b--initial')}, 1);
  await rejects(t.restore(A, 5, 2), 'invalid-argument');
  await rejects(t.restore(A, 2, 2), 'invalid-argument');
  await rejects(t.restore(A, 1, 1), 'aborted');
  t.db.docs.delete('pinyinPublications/initials--r1');
  await rejects(t.restore(A, 1, 2), 'not-found');

  const u = setup();
  const s = u.recordAll(A);
  await u.publish(A, s);
  await u.publish(A, {'initials--b--initial': u.record(A, 'initials--b--initial')}, 1);
  u.bucket.objects.delete(audioPath('initials', 'initials--b--initial', s['initials--b--initial']));
  await rejects(u.restore(A, 1, 2), 'failed-precondition', /cannot be restored: 1 audio/);
  const token = audioPath('initials', 'initials--c--initial', s['initials--c--initial']);
  u.bucket.objects.get(token).metadata.metadata.firebaseStorageDownloadTokens = 'other';
  await rejects(u.restore(A, 1, 2), 'failed-precondition', /2 audio/);
  assert.equal(u.manifest().revision, 2);
  assert.equal(u.history(3), undefined);
});

test('rollback repeated with the same request ID restores once', async () => {
  const t = setup();
  await t.publish(A, t.recordAll(A));
  await t.publish(A, {'initials--b--initial': t.record(A, 'initials--b--initial')}, 1);
  const first = await t.restore(A, 1, 2, 'restore-once-1');
  const again = await t.restore(A, 1, 2, 'restore-once-1');
  assert.deepEqual([first.revision, again.revision, again.repeated], [3, 3, true]);
  assert.equal(t.history(4), undefined);
});

test('upload-token hardening strips draft tokens but never a published token', async () => {
  const t = setup();
  const v = t.record(A, 'initials--b--initial');
  const path = audioPath('initials', 'initials--b--initial', v);
  assert.ok(t.object(v).metadata.firebaseStorageDownloadTokens);
  assert.deepEqual(await t.service.stripUploadToken({name: path}), {stripped: true});
  assert.equal(t.object(v).metadata.firebaseStorageDownloadTokens, undefined);
  assert.deepEqual(await t.service.stripUploadToken({name: path}), {skipped: 'no-token'});
  assert.deepEqual(await t.service.stripUploadToken({name: 'vocabulary/set/item/teacher-voice-1'}), {skipped: 'not-pinyin-audio'});
  const slots = t.recordAll(A);
  await t.publish(A, slots);
  const published = audioPath('initials', 'initials--p--initial', slots['initials--p--initial']);
  assert.deepEqual(await t.service.stripUploadToken({name: published}), {skipped: 'published'});
  assert.ok(t.object(slots['initials--p--initial']).metadata.firebaseStorageDownloadTokens);
});

test('a publication after token stripping issues a fresh token', async () => {
  const t = setup();
  const slots = t.recordAll(A);
  for (const [slotId, v] of Object.entries(slots)) await t.service.stripUploadToken({name: audioPath('initials', slotId, v)});
  await t.publish(A, slots);
  for (const entry of Object.values(t.manifest().recordings)) assert.match(new URL(entry.url).searchParams.get('token'), /^published-token-/);
});
