// In-memory stand-ins for Firestore (Admin) and a Cloud Storage bucket, enough for publication.js.
const crypto = require('node:crypto');

function fakeDb() {
  const docs = new Map();
  const hooks = {beforeCommit: null, failCommit: null};
  let queue = Promise.resolve();
  const snap = path => ({exists: docs.has(path), id: path.split('/').pop(), data: () => structuredClone(docs.get(path))});
  const doc = path => ({path, get: async () => snap(path)});
  const resolve = value => (value === 'SERVER_TIME' ? new Date('2026-12-06T00:00:00Z').toISOString() : value);
  const materialise = value => JSON.parse(JSON.stringify(value, (key, item) => resolve(item)));
  // Transactions run one at a time (like Firestore's serialisable commits for the same documents).
  function runTransaction(fn) {
    const run = queue.then(async () => {
      const writes = [];
      const tx = {
        get: async ref => snap(ref.path),
        create: (ref, data) => writes.push({op: 'create', path: ref.path, data}),
        set: (ref, data) => writes.push({op: 'set', path: ref.path, data})
      };
      const out = await fn(tx);
      if (hooks.beforeCommit) await hooks.beforeCommit();
      if (hooks.failCommit) { const error = hooks.failCommit; hooks.failCommit = null; throw error; }
      for (const write of writes) if (write.op === 'create' && docs.has(write.path)) throw Object.assign(new Error('ALREADY_EXISTS'), {code: 6});
      for (const write of writes) docs.set(write.path, materialise(write.data));
      return out;
    });
    queue = run.catch(() => {});
    return run;
  }
  return {docs, hooks, doc, runTransaction, put: (path, data) => docs.set(path, structuredClone(data)), read: path => (docs.has(path) ? structuredClone(docs.get(path)) : undefined)};
}

function fakeBucket(name = 'demo-pinyin.appspot.com') {
  const objects = new Map();
  const hooks = {afterSetMetadata: null};
  const notFound = () => Object.assign(new Error('No such object'), {code: 404});
  const file = path => ({
    async getMetadata() { if (!objects.has(path)) throw notFound(); return [structuredClone(objects.get(path).metadata)]; },
    async setMetadata(update, options = {}) {
      const object = objects.get(path);
      if (!object) throw notFound();
      if (options.ifMetagenerationMatch !== undefined && String(options.ifMetagenerationMatch) !== String(object.metadata.metageneration)) throw Object.assign(new Error('Precondition Failed'), {code: 412});
      const {metadata: custom, ...top} = update;
      Object.assign(object.metadata, top);
      if (custom) for (const [key, value] of Object.entries(custom)) { if (value === null) delete object.metadata.metadata[key]; else object.metadata.metadata[key] = value; }
      object.metadata.metageneration = String(Number(object.metadata.metageneration) + 1);
      if (hooks.afterSetMetadata) await hooks.afterSetMetadata(path);
      return [structuredClone(object.metadata)];
    },
    async download({start = 0, end} = {}) { if (!objects.has(path)) throw notFound(); const bytes = objects.get(path).bytes; return [bytes.subarray(start, end === undefined ? bytes.length : end + 1)]; }
  });
  function upload(path, bytes, {contentType = 'audio/webm;codecs=opus', custom = {}} = {}) {
    objects.set(path, {bytes, metadata: {name: path, bucket: name, contentType, size: String(bytes.length), md5Hash: crypto.createHash('md5').update(bytes).digest('base64'),
      metageneration: '1', cacheControl: 'private, no-store', metadata: {firebaseStorageDownloadTokens: crypto.randomUUID(), ...custom}}});
  }
  return {name, objects, hooks, file, upload};
}

// A synthetic WebM/Opus take: EBML magic + DocType webm + the Opus codec ID, padded to a realistic size.
function webmBytes(seed = 0, size = 4000) {
  const head = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(`\x42\x82\x84webm\x42\x87\x81\x04 A_OPUS OpusHead seed${seed}`, 'latin1')]);
  return Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length), seed % 251)]);
}
const mp4Bytes = (size = 4000) => Buffer.concat([Buffer.from('\x00\x00\x00\x20ftypM4A ', 'latin1'), Buffer.alloc(size)]);

module.exports = {fakeDb, fakeBucket, webmBytes, mp4Bytes};
