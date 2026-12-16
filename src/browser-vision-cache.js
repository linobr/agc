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

export async function complete() {
  if (!await caches.has(cacheName)) return false;
  const cache = await caches.open(cacheName);
  const keys = new Set((await cache.keys()).map(request => request.url));
  return files.every(file => keys.has(new URL(file.key,location.origin).href));
}
