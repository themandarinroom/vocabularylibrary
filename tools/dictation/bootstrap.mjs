// Catch config/module failures before setup starts; retry performs a fresh page load.
// Same pattern as Bingo Solo, Build the Great Wall and Tarsia Puzzle. Dictation uses Listening Core's
// Production-locked runtime (one Firebase app for vocabulary and Teacher Voice).
export async function bootGame({ loadConfig = () => import('../listening-core/shared/solo-runtime-config.mjs'),
  loadApp = () => import('./app.mjs?v=dictation-c2'), document: doc = globalThis.document,
  reload = () => globalThis.location.reload(), schedule = setTimeout, unschedule = clearTimeout } = {}) {
  const status = doc.getElementById('boot-status'), retry = doc.getElementById('boot-retry');
  let timer;
  try {
    await Promise.race([
      (async () => { const config = await loadConfig(); config.assertSoloRuntime(); await loadApp(); })(),
      new Promise((_, reject) => { timer = schedule(() => reject(new Error('Startup timed out.')), 15000); })
    ]);
    status.hidden = true; retry.hidden = true;
    return true;
  } catch {
    status.hidden = false;
    status.textContent = 'Dictation could not start. Check your connection and reload the page. Nothing has been saved or uploaded.';
    retry.hidden = false; retry.onclick = reload;
    return false;
  } finally { unschedule(timer); }
}
if (typeof document !== 'undefined') bootGame();
