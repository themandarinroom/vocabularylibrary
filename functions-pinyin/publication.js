// Pinyin publication (Phase D3): publish a chart from a teacher's private cloud drafts, keep an immutable history,
// and restore an earlier publication. Design: website docs/proposals/pinyin-phase-d/PHASE-D1-ARCHITECTURE.md §6.
//
//   pinyinAudioVersions/{versionId}        immutable record of every uploaded take (written by the recorder)
//   pinyinDrafts/{uid}/slots/{slotId}      each teacher's private current draft (written by the recorder)
//   pinyinPublished/{chartId}              the ONE document students read (written only here, in a transaction)
//   pinyinPublications/{chartId}--r{n}     immutable history, teachers only (created only here)
//   Storage pinyin/{chartId}/{slotId}/{versionId}.webm   immutable WebM/Opus objects, never deleted here
//
// Publishing never copies audio: a published entry points at the same immutable object as the draft it came from.
// At first publication an object gets public immutable caching and a NEW download token (the upload token is
// removed by stripUploadToken, and is never reused). A token, once published, is never rotated or removed, so every
// revision in the history keeps working for a rollback. Nothing in this module deletes data.
//
// All Firebase access is injected (db, bucket, FieldValue), so the same code runs under unit-test fakes, the local
// emulators and Firebase. Errors are thrown as fail(code, message): index.js maps them to HttpsError.

const charts = require('./charts.json').charts;

const VERSION_ID = /^v\d{13}-[0-9a-f]{8}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const WEBM_MIME = /^audio\/webm(;codecs=opus)?$/;
const MAX_BYTES = 1024 * 1024;
const MIN_DURATION_MS = 300;
const MAX_DURATION_MS = 11500;
const PUBLIC_CACHE = 'public, max-age=31536000, immutable';
const DRAFT_CACHE = 'private, no-store';
const PUBLISHED_MARK = 'pinyinPublished';
const TOKEN_KEY = 'firebaseStorageDownloadTokens';

class PublicationError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}
const fail = (code, message, details) => { throw new PublicationError(code, message, details); };

const audioPath = (chartId, slotId, versionId) => `pinyin/${chartId}/${slotId}/${versionId}.webm`;
const historyId = (chartId, revision) => `${chartId}--r${revision}`;
const tokensOf = metadata => String(metadata?.metadata?.[TOKEN_KEY] || '').split(',').map(token => token.trim()).filter(Boolean);
// The token this module wrote is the LAST one: Cloud Storage replaces the value, but the local Storage emulator only
// appends tokens (it never removes or replaces one), so the last entry is right in both.
const lastToken = metadata => tokensOf(metadata).slice(-1)[0] || '';
const tokenFromUrl = url => { try { return new URL(url).searchParams.get('token') || ''; } catch { return ''; } };

// The first bytes of a WebM/Opus file: EBML magic, DocType "webm" and the Opus codec ID (same checks as the recorder).
function inspectWebmOpus(bytes) {
  const buffer = Buffer.from(bytes);
  const ebml = buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  const head = buffer.subarray(0, 64).toString('latin1');
  const body = buffer.subarray(0, 4096).toString('latin1');
  return {container: ebml && head.includes('webm') ? 'webm' : '', codec: body.includes('A_OPUS') || body.includes('OpusHead') ? 'opus' : ''};
}

function validAudioRecord(record) {
  return typeof record?.mimeType === 'string' && WEBM_MIME.test(record.mimeType) && record.container === 'webm' && record.codec === 'opus'
    && Number.isInteger(record.sizeBytes) && record.sizeBytes > 0 && record.sizeBytes <= MAX_BYTES
    && Number.isInteger(record.durationMs) && record.durationMs >= MIN_DURATION_MS && record.durationMs <= MAX_DURATION_MS;
}

function exactKeys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid-argument', 'Unexpected request.');
  const keys = Object.keys(value);
  if (keys.length !== allowed.length || !allowed.every(key => Object.hasOwn(value, key))) fail('invalid-argument', 'Unexpected or missing request fields.');
}
function chartFor(chartId) {
  if (typeof chartId !== 'string' || !Object.hasOwn(charts, chartId)) fail('invalid-argument', 'Unknown Pinyin chart.');
  return charts[chartId];
}
function revisionArg(value, min) {
  if (!Number.isInteger(value) || value < min || value > 1e6) fail('invalid-argument', 'Invalid revision.');
  return value;
}
function requestIdArg(value) {
  if (typeof value !== 'string' || !REQUEST_ID.test(value)) fail('invalid-argument', 'Invalid request ID.');
  return value;
}

// Public entry: what students need, nothing else (no owner, no storage path, no draft reference).
const publicEntry = entry => ({versionId: entry.versionId, url: entry.url, mimeType: entry.mimeType, durationMs: entry.durationMs, sizeBytes: entry.sizeBytes});

function createPinyinPublication({db, bucket, FieldValue, randomUUID, storageOrigin = 'https://firebasestorage.googleapis.com', log = () => {}}) {
  const publishedUrl = (path, token) => `${storageOrigin}/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;

  async function teacher(auth) {
    if (!auth?.uid) fail('unauthenticated', 'Sign in with an authorised teacher account.');
    if (auth.token?.email_verified !== true) fail('permission-denied', 'This account is not authorised to publish Pinyin recordings.');
    const snap = await db.doc(`authorizedTeachers/${auth.uid}`).get();
    if (!snap.exists || snap.data()?.active !== true) fail('permission-denied', 'This account is not authorised to publish Pinyin recordings.');
    return auth.uid;
  }

  async function objectMetadata(path) {
    try { const [metadata] = await bucket.file(path).getMetadata(); return metadata; }
    catch (error) { if (error?.code === 404 || /No such object|not found/i.test(error?.message || '')) return null; throw error; }
  }

  // Same request again (a repeated click, a retry after a lost response, or the loser of a race with itself).
  const sameRequest = (manifest, requestId) => manifest?.requestId === requestId;
  const result = (manifest, extra = {}) => ({chartId: manifest.chartId, revision: manifest.revision, action: manifest.action, ...extra});

  async function publish(auth, data) {
    const uid = await teacher(auth);
    exactKeys(data, ['chartId', 'expectedRevision', 'slots', 'requestId']);
    const {chartId} = data;
    const chart = chartFor(chartId);
    const expectedRevision = revisionArg(data.expectedRevision, 0);
    const requestId = requestIdArg(data.requestId);
    const known = new Set(chart.slots);
    if (!data.slots || typeof data.slots !== 'object' || Array.isArray(data.slots)) fail('invalid-argument', 'Select the recordings to publish.');
    const selected = Object.entries(data.slots);
    for (const [slotId, versionId] of selected) {
      if (!known.has(slotId)) fail('invalid-argument', `Unknown recording slot: ${String(slotId).slice(0, 60)}.`);
      if (typeof versionId !== 'string' || !VERSION_ID.test(versionId)) fail('invalid-argument', 'Invalid recording version.');
    }
    if (!selected.length) fail('invalid-argument', 'Select the recordings to publish.');

    const manifestRef = db.doc(`pinyinPublished/${chartId}`);
    const manifestSnap = await manifestRef.get();
    const current = manifestSnap.exists ? manifestSnap.data() : null;
    const currentRevision = current?.revision || 0;
    if (current && sameRequest(current, requestId)) return result(current, {repeated: true});
    if (currentRevision !== expectedRevision) fail('aborted', 'The published chart changed since you reviewed it. Reload and review again.', {currentRevision});
    let currentHistory = {};
    if (current) {
      const historySnap = await db.doc(`pinyinPublications/${historyId(chartId, currentRevision)}`).get();
      if (!historySnap.exists) fail('internal', 'The current publication record is missing. Nothing was changed.');
      currentHistory = historySnap.data().recordings || {};
    }

    // 1. The selected versions must be the caller's OWN current drafts for those slots.
    const reads = await Promise.all(selected.map(async ([slotId, versionId]) => {
      const [draft, version] = await Promise.all([db.doc(`pinyinDrafts/${uid}/slots/${slotId}`).get(), db.doc(`pinyinAudioVersions/${versionId}`).get()]);
      return {slotId, versionId, draft: draft.exists ? draft.data() : null, version: version.exists ? version.data() : null};
    }));
    const problems = [];
    for (const {slotId, versionId, draft, version} of reads) {
      if (!draft || draft.versionId !== versionId) problems.push({slotId, reason: 'draft-changed'});
      else if (draft.contentVersion !== chart.contentVersion) problems.push({slotId, reason: 'content-version'});
      else if (!version || version.ownerUid !== uid || version.slotId !== slotId || version.chartId !== chartId || version.versionId !== versionId
        || version.storagePath !== audioPath(chartId, slotId, versionId) || !validAudioRecord(version)) problems.push({slotId, reason: 'invalid-version'});
    }
    if (problems.some(problem => problem.reason === 'draft-changed')) fail('aborted', 'A draft changed or was removed after review. Reload and review again.', {problems});
    if (problems.length) fail('failed-precondition', 'Some recordings are not valid WebM/Opus drafts of yours. Nothing was published.', {problems});

    // 2. Compose: the current publication, with the selected slots replaced. Every registry slot must be present.
    const selectedBySlot = new Map(reads.map(read => [read.slotId, read]));
    const changedSlots = [];
    const plan = chart.slots.map(slotId => {
      const pick = selectedBySlot.get(slotId);
      const existing = current?.recordings?.[slotId] ? {...current.recordings[slotId], ...(currentHistory[slotId] || {})} : null;
      if (pick && pick.versionId !== existing?.versionId) { changedSlots.push(slotId); return {slotId, kind: 'new', read: pick}; }
      if (existing) return {slotId, kind: 'carried', entry: existing};
      return {slotId, kind: 'missing'};
    });
    const missing = plan.filter(item => item.kind === 'missing').map(item => item.slotId);
    if (missing.length) fail('failed-precondition', `${missing.length} of ${chart.slots.length} recordings are missing. A publication must include every recording.`, {missing});
    if (!changedSlots.length) fail('failed-precondition', 'Nothing to publish: the selected recordings are already published.');

    // 3. Storage: every object must exist with the recorded size; new objects are checked byte by byte.
    const touched = [];
    const entries = {};
    const storageProblems = [];
    await Promise.all(plan.map(async item => {
      if (item.kind === 'carried') {
        const path = audioPath(chartId, item.slotId, item.entry.versionId);
        const metadata = await objectMetadata(path);
        if (!metadata || Number(metadata.size) !== item.entry.sizeBytes || !tokensOf(metadata).includes(tokenFromUrl(item.entry.url))) storageProblems.push({slotId: item.slotId, reason: metadata ? 'published-object-changed' : 'missing-object'});
        entries[item.slotId] = item.entry;
        return;
      }
      const {version, versionId} = item.read;
      const path = audioPath(chartId, item.slotId, versionId);
      const metadata = await objectMetadata(path);
      if (!metadata) { storageProblems.push({slotId: item.slotId, reason: 'missing-object'}); return; }
      if (!WEBM_MIME.test(metadata.contentType || '') || Number(metadata.size) !== version.sizeBytes || Number(metadata.size) > MAX_BYTES
        || metadata.metadata?.ownerUid !== uid || metadata.metadata?.versionId !== versionId) { storageProblems.push({slotId: item.slotId, reason: 'object-metadata'}); return; }
      const [head] = await bucket.file(path).download({start: 0, end: 4095});
      const format = inspectWebmOpus(head);
      if (format.container !== 'webm' || format.codec !== 'opus') { storageProblems.push({slotId: item.slotId, reason: 'not-webm-opus'}); return; }
      const token = await publishedToken(path, metadata, versionId, touched);
      entries[item.slotId] = {
        versionId, url: publishedUrl(path, token), mimeType: version.mimeType, durationMs: version.durationMs, sizeBytes: version.sizeBytes,
        storagePath: path, md5Hash: metadata.md5Hash || '', ownerUid: uid, firstPublishedRevision: expectedRevision + 1
      };
    }));

    try {
      if (storageProblems.length) fail('failed-precondition', 'Some audio files are missing or invalid. Nothing was published.', {problems: storageProblems});
      // 4. One transaction: re-check the revision and the drafts, then create the history entry and switch the manifest.
      const revision = expectedRevision + 1;
      const outcome = await db.runTransaction(async transaction => {
        const latest = await transaction.get(manifestRef);
        const drafts = await Promise.all(selected.map(([slotId]) => transaction.get(db.doc(`pinyinDrafts/${uid}/slots/${slotId}`))));
        const latestData = latest.exists ? latest.data() : null;
        if (latestData && sameRequest(latestData, requestId)) return {repeated: latestData};
        if ((latestData?.revision || 0) !== expectedRevision) fail('aborted', 'Another publication finished first. Reload and review again.', {currentRevision: latestData?.revision || 0});
        if (drafts.some((snap, index) => !snap.exists || snap.data().versionId !== selected[index][1])) fail('aborted', 'A draft changed during publication. Reload and review again.');
        const ordered = Object.fromEntries(chart.slots.map(slotId => [slotId, entries[slotId]]));
        const base = {schemaVersion: 1, chartId, contentVersion: chart.contentVersion, revision, slotCount: chart.slots.length, action: 'publish', requestId, publishedAt: FieldValue.serverTimestamp()};
        transaction.create(db.doc(`pinyinPublications/${historyId(chartId, revision)}`), {...base, previousRevision: expectedRevision || null, sourceRevision: null, publishedBy: uid, changedSlots, recordings: ordered});
        transaction.set(manifestRef, {...base, recordings: Object.fromEntries(Object.entries(ordered).map(([slotId, entry]) => [slotId, publicEntry(entry)]))});
        return {written: true};
      });
      if (outcome.repeated) return result(outcome.repeated, {repeated: true});
      log('pinyin publish', {chartId, revision, uid, changed: changedSlots.length});
      return {chartId, revision, action: 'publish', changedSlots};
    } catch (error) {
      await revertTokens(chartId, touched);
      throw error;
    }
  }

  // The object's published token: an existing one is reused (never rotated). A new one is written only if the object
  // has not changed since it was read (metageneration precondition), so two simultaneous requests for the same object
  // (a double click, two tabs) cannot overwrite each other's token: the loser re-reads and reuses the winner's token.
  async function publishedToken(path, metadata, versionId, touched, attempt = 0) {
    const existing = metadata.metadata?.[PUBLISHED_MARK] === 'true' ? lastToken(metadata) : '';
    if (existing) return existing;
    const token = randomUUID();
    try {
      await bucket.file(path).setMetadata({cacheControl: PUBLIC_CACHE, metadata: {[TOKEN_KEY]: token, [PUBLISHED_MARK]: 'true'}}, {ifMetagenerationMatch: metadata.metageneration});
    } catch (error) {
      if (error?.code !== 412 || attempt > 2) throw error;
      const latest = await objectMetadata(path);
      if (!latest) fail('failed-precondition', 'An audio file disappeared during publication. Nothing was published.');
      return publishedToken(path, latest, versionId, touched, attempt + 1);
    }
    touched.push({path, token, versionId});
    return token;
  }

  // Best effort after a failed publication: take back tokens that THIS call added, unless a publication that did
  // succeed (for example a concurrent identical request) now references the version. Leftovers are flagged by the audit.
  async function revertTokens(chartId, touched) {
    if (!touched.length) return;
    let referenced = new Set();
    try {
      const snap = await db.doc(`pinyinPublished/${chartId}`).get();
      referenced = new Set(Object.values(snap.exists ? snap.data().recordings || {} : {}).map(entry => entry.versionId));
    } catch { return; }
    await Promise.all(touched.filter(item => !referenced.has(item.versionId)).map(async item => {
      try {
        const metadata = await objectMetadata(item.path);
        if (!metadata || lastToken(metadata) !== item.token) return;
        await bucket.file(item.path).setMetadata({cacheControl: DRAFT_CACHE, metadata: {[TOKEN_KEY]: null, [PUBLISHED_MARK]: null}}, {ifMetagenerationMatch: metadata.metageneration});
      } catch (error) { log('pinyin token revert failed', {path: item.path, message: error?.message}); }
    }));
  }

  async function restore(auth, data) {
    const uid = await teacher(auth);
    exactKeys(data, ['chartId', 'fromRevision', 'expectedRevision', 'requestId']);
    const {chartId} = data;
    const chart = chartFor(chartId);
    const fromRevision = revisionArg(data.fromRevision, 1);
    const expectedRevision = revisionArg(data.expectedRevision, 1);
    const requestId = requestIdArg(data.requestId);
    const manifestRef = db.doc(`pinyinPublished/${chartId}`);
    const manifestSnap = await manifestRef.get();
    const current = manifestSnap.exists ? manifestSnap.data() : null;
    if (current && sameRequest(current, requestId)) return result(current, {repeated: true});
    if ((current?.revision || 0) !== expectedRevision) fail('aborted', 'The published chart changed since you reviewed it. Reload and review again.', {currentRevision: current?.revision || 0});
    if (fromRevision >= expectedRevision) fail('invalid-argument', 'Choose an earlier publication to restore.');
    const sourceSnap = await db.doc(`pinyinPublications/${historyId(chartId, fromRevision)}`).get();
    if (!sourceSnap.exists) fail('not-found', `Publication r${fromRevision} does not exist.`);
    const source = sourceSnap.data();
    if (source.chartId !== chartId || source.contentVersion !== chart.contentVersion) fail('failed-precondition', `Publication r${fromRevision} belongs to different content and cannot be restored.`);

    const problems = [];
    await Promise.all(chart.slots.map(async slotId => {
      const entry = source.recordings?.[slotId];
      if (!entry) { problems.push({slotId, reason: 'missing-entry'}); return; }
      const metadata = await objectMetadata(audioPath(chartId, slotId, entry.versionId));
      if (!metadata) problems.push({slotId, reason: 'missing-object'});
      else if (Number(metadata.size) !== entry.sizeBytes || (entry.md5Hash && metadata.md5Hash !== entry.md5Hash)) problems.push({slotId, reason: 'object-changed'});
      else if (!tokensOf(metadata).includes(tokenFromUrl(entry.url))) problems.push({slotId, reason: 'token-missing'});
    }));
    if (problems.length) fail('failed-precondition', `Publication r${fromRevision} cannot be restored: ${problems.length} audio file(s) are missing or changed. Nothing was changed.`, {problems});

    const revision = expectedRevision + 1;
    const outcome = await db.runTransaction(async transaction => {
      const latest = await transaction.get(manifestRef);
      const latestData = latest.exists ? latest.data() : null;
      if (latestData && sameRequest(latestData, requestId)) return {repeated: latestData};
      if ((latestData?.revision || 0) !== expectedRevision) fail('aborted', 'Another publication finished first. Reload and review again.', {currentRevision: latestData?.revision || 0});
      const recordings = Object.fromEntries(chart.slots.map(slotId => [slotId, source.recordings[slotId]]));
      const changedSlots = chart.slots.filter(slotId => latestData?.recordings?.[slotId]?.versionId !== recordings[slotId].versionId);
      const base = {schemaVersion: 1, chartId, contentVersion: chart.contentVersion, revision, slotCount: chart.slots.length, action: 'restore', requestId, publishedAt: FieldValue.serverTimestamp()};
      transaction.create(db.doc(`pinyinPublications/${historyId(chartId, revision)}`), {...base, previousRevision: expectedRevision, sourceRevision: fromRevision, publishedBy: uid, changedSlots, recordings});
      transaction.set(manifestRef, {...base, sourceRevision: fromRevision, recordings: Object.fromEntries(Object.entries(recordings).map(([slotId, entry]) => [slotId, publicEntry(entry)]))});
      return {changedSlots};
    });
    if (outcome.repeated) return result(outcome.repeated, {repeated: true});
    log('pinyin restore', {chartId, revision, fromRevision, uid});
    return {chartId, revision, action: 'restore', sourceRevision: fromRevision, changedSlots: outcome.changedSlots};
  }

  // Storage trigger (hardening, D1 decision 2): a NEW pinyin object loses the token the Web SDK gave it at upload,
  // so a draft has no working download URL at all. Re-reads the live metadata, and never touches a published object.
  async function stripUploadToken(object) {
    const name = object?.name || '';
    if (!/^pinyin\/[a-z]+\/[a-z0-9-]+\/v\d{13}-[0-9a-f]{8}\.webm$/.test(name)) return {skipped: 'not-pinyin-audio'};
    const metadata = await objectMetadata(name);
    if (!metadata) return {skipped: 'gone'};
    if (metadata.metadata?.[PUBLISHED_MARK] === 'true') return {skipped: 'published'};
    if (!tokensOf(metadata).length) return {skipped: 'no-token'};
    await bucket.file(name).setMetadata({metadata: {[TOKEN_KEY]: null}}, {ifMetagenerationMatch: metadata.metageneration});
    return {stripped: true};
  }

  return {publish, restore, stripUploadToken};
}

module.exports = {createPinyinPublication, PublicationError, inspectWebmOpus, validAudioRecord, audioPath, historyId, charts,
  constants: {VERSION_ID, REQUEST_ID, WEBM_MIME, MAX_BYTES, PUBLIC_CACHE, DRAFT_CACHE, PUBLISHED_MARK, TOKEN_KEY}};
