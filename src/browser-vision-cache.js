import { models } from '../scripts/vision/assets.mjs';

// Only these pinned URLs can be requested during an explicit installation.
// Cache keys include the digest. A new revision cannot reuse stale weights.
export const cacheName = 'agc-browser-vision-v1';
export const localPath = '/agc/.vision-models/';
export const files = Object.entries(models).flatMap(([name,model]) =>
  Object.entries(model.files).map(([file,[size,digest]]) => ({
    size, digest, name,
    path:localPath + name + '/' + file,
    key:localPath + digest + '/' + name + '/' + file,
    url:'https://huggingface.co/' + model.repo + '/resolve/' + model.revision + '/' + file,
  })));

// Both tasks use CLIP to verify candidates. Keep the shared keys (including
// the revision digest) from earlier full installations.
export function filesFor(purpose) {
  if (purpose !== 'named' && purpose !== 'discover') throw Error('Choose name search or discovery.');
  const detector = purpose === 'named' ? 'dino' : 'florence';
  return files.filter(file => file.name === detector || file.name === 'clip');
}

export async function cacheStatus() {
  const stored = await caches.has(cacheName);
  const keys = stored ? new Set((await (await caches.open(cacheName)).keys()).map(r => r.url)) : new Set();
  function plan(purpose) {
    let missingBytes = 0, totalBytes = 0;
    for (const file of filesFor(purpose)) {
      totalBytes += file.size;
      if (!keys.has(new URL(file.key,location.origin).href)) missingBytes += file.size;
    }
    // Presence is only an estimate. The isolated worker checks every byte
    // before either reusing a saved file or passing it to the runtime.
    return { ready: !missingBytes, missingBytes, totalBytes };
  }
  return { stored, named: plan('named'), discover: plan('discover') };
}

export async function complete(purpose = 'named') {
  if (purpose !== 'named' && purpose !== 'discover') return false;
  return (await cacheStatus())[purpose].ready;
}
