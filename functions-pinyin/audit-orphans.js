// Pinyin orphan audit (Phase D3): READ-ONLY. Lists audio that nothing needs, so the owner can review it.
// It deletes nothing and has no delete option: any cleanup is a separate, reviewed, owner-approved step.
//
//   node audit-orphans.js --project <projectId> [--bucket <name>] [--json out.json]
//   (against emulators, set FIRESTORE_EMULATOR_HOST and FIREBASE_STORAGE_EMULATOR_HOST)
//
// Types (PHASE-D1-ARCHITECTURE.md §12):
//   1  object-without-version   a Storage object under pinyin/ with no pinyinAudioVersions record
//                               (an upload whose Firestore save never completed, then was abandoned)
//   2  unreferenced-version     a version that no draft, the live manifest or any history revision references
//                               (superseded takes; harmless, kept for audit)
//   3  public-unreferenced      an object with a published token/marker that no manifest or history entry references
//                               (a publication that failed after issuing a token and could not take it back)
//   4  missing-object           a version, draft, manifest or history entry whose object no longer exists (data loss)
const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {getStorage} = require('firebase-admin/storage');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') ? true : argv[++i];
  return out;
}

async function auditPinyin({db, bucket}) {
  const [files] = await bucket.getFiles({prefix: 'pinyin/'});
  const objects = new Map(files.map(file => [file.name, file.metadata]));
  const versions = new Map((await db.collection('pinyinAudioVersions').get()).docs.map(doc => [doc.id, doc.data()]));
  const draftRefs = (await db.collectionGroup('slots').get()).docs.filter(doc => doc.ref.path.startsWith('pinyinDrafts/')).map(doc => ({path: doc.ref.path, ...doc.data()}));
  const published = (await db.collection('pinyinPublished').get()).docs.map(doc => ({path: doc.ref.path, ...doc.data()}));
  const history = (await db.collection('pinyinPublications').get()).docs.map(doc => ({path: doc.ref.path, ...doc.data()}));
  const pathOf = (chartId, slotId, versionId) => `pinyin/${chartId}/${slotId}/${versionId}.webm`;
  const publishedVersions = new Set();
  const referenced = new Set();
  const findings = [];
  for (const draft of draftRefs) referenced.add(draft.versionId);
  for (const doc of [...published, ...history]) for (const [slotId, entry] of Object.entries(doc.recordings || {})) {
    referenced.add(entry.versionId); publishedVersions.add(entry.versionId);
    if (!objects.has(pathOf(doc.chartId, slotId, entry.versionId))) findings.push({type: 4, kind: 'missing-object', where: doc.path, slotId, versionId: entry.versionId});
  }
  for (const draft of draftRefs) if (!objects.has(draft.storagePath)) findings.push({type: 4, kind: 'missing-object', where: draft.path, versionId: draft.versionId});
  for (const [name, metadata] of objects) {
    const versionId = name.split('/').pop().replace(/\.webm$/, '');
    const isPublic = metadata.metadata?.pinyinPublished === 'true';
    if (!versions.has(versionId)) findings.push({type: 1, kind: 'object-without-version', name, size: Number(metadata.size), updated: metadata.updated});
    if (isPublic && !publishedVersions.has(versionId)) findings.push({type: 3, kind: 'public-unreferenced', name});
  }
  for (const [versionId, version] of versions) {
    if (!referenced.has(versionId)) findings.push({type: 2, kind: 'unreferenced-version', versionId, slotId: version.slotId, ownerUid: version.ownerUid, storagePath: version.storagePath});
    if (!objects.has(version.storagePath)) findings.push({type: 4, kind: 'missing-object', where: `pinyinAudioVersions/${versionId}`, versionId});
  }
  const counts = {objects: objects.size, versions: versions.size, drafts: draftRefs.length, manifests: published.length, historyRevisions: history.length};
  const byType = Object.fromEntries([1, 2, 3, 4].map(type => [type, findings.filter(item => item.type === type).length]));
  return {readOnly: true, counts, byType, findings};
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (args.delete) { console.error('This audit is read-only: there is no delete option.'); process.exit(2); }
  if (!args.project) { console.error('Usage: node audit-orphans.js --project <projectId> [--bucket <name>] [--json out.json]'); process.exit(2); }
  initializeApp({projectId: args.project, storageBucket: args.bucket || `${args.project}.firebasestorage.app`});
  auditPinyin({db: getFirestore(), bucket: getStorage().bucket()}).then(report => {
    if (args.json) require('node:fs').writeFileSync(args.json, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({counts: report.counts, byType: report.byType}, null, 2));
    for (const finding of report.findings) console.log(`type ${finding.type} ${finding.kind}: ${finding.name || finding.versionId} ${finding.where || ''}`);
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = {auditPinyin};
