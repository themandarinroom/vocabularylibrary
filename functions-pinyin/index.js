// Pinyin publication Functions (codebase "pinyin"). Deploy ONLY this codebase, and only with owner approval:
//   firebase deploy --config firebase.pinyin-functions.json --only functions:pinyin --project <project>
// It never replaces the other Functions (they belong to the default codebase, whose source is split; shared
// standards §8). Region australia-southeast1, next to the buckets.
const {onCall, HttpsError} = require('firebase-functions/v2/https');
const {onObjectFinalized} = require('firebase-functions/v2/storage');
const logger = require('firebase-functions/logger');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore, FieldValue} = require('firebase-admin/firestore');
const {getStorage} = require('firebase-admin/storage');
const {randomUUID} = require('node:crypto');
const {createPinyinPublication, PublicationError} = require('./publication');

initializeApp();
const REGION = 'australia-southeast1';
const emulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
let service;
const pinyin = () => service || (service = createPinyinPublication({
  db: getFirestore(), bucket: getStorage().bucket(), FieldValue, randomUUID,
  storageOrigin: emulatorHost ? `http://${emulatorHost.replace(/^https?:\/\//, '')}` : 'https://firebasestorage.googleapis.com',
  log: (message, fields) => logger.info(message, fields)
}));

function callable(handler) {
  return onCall({region: REGION, maxInstances: 2, timeoutSeconds: 60, memory: '256MiB'}, async request => {
    try { return await handler(request.auth, request.data); }
    catch (error) {
      if (error instanceof PublicationError) throw new HttpsError(error.code, error.message, error.details);
      logger.error('pinyin publication error', {message: error?.message});
      throw new HttpsError('internal', 'Publication failed. Nothing was changed for students.');
    }
  });
}

exports.publishPinyinChart = callable((auth, data) => pinyin().publish(auth, data));
exports.restorePinyinPublication = callable((auth, data) => pinyin().restore(auth, data));
exports.stripPinyinUploadToken = onObjectFinalized({region: REGION, maxInstances: 5, memory: '256MiB'}, async event => {
  const outcome = await pinyin().stripUploadToken(event.data);
  if (outcome.stripped) logger.info('pinyin upload token removed', {name: event.data.name});
});
