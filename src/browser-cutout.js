// Browser-only Magic Touch weights. Never send image pixels, object names,
// URLs from user input, cookies or credentials along with the download.
export const cutoutPath = 'cutout/0.10.35/';
export const cutoutModel = Object.freeze({
  url: 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite',
  bytes: 6227884,
  hash: 'e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25',
});
const cacheName = 'agc-magic-touch-v1';
let memory, generation = 0;

async function readWeights(response) {
  if (!response?.ok || !response.body) return;
  const reader = response.body.getReader();
  const bytes = new Uint8Array(cutoutModel.bytes);
  let used = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    if (used + value.length > bytes.length) {
      await reader.cancel();
      return;
    }
    bytes.set(value,used);
    used += value.length;
  }
  if (used !== bytes.length) return;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = Array.from(digest, b => b.toString(16).padStart(2,'0')).join('');
  if (hash === cutoutModel.hash) return bytes;
}

export async function clearBrowserCutout() {
  generation++;
  memory = undefined;
  try { await caches.delete(cacheName); } catch { /* Private browsing may disable storage. */ }
}

export async function browserCutoutReady() {
  if (memory) return true;
  try {
    if (!await caches.has(cacheName)) return false;
    const cache = await caches.open(cacheName);
    return !!(await cache.match(cutoutModel.url));
  } catch { return false; }
}

export async function prepareBrowserCutout(signal) {
  signal?.throwIfAborted();
  if (memory) return;
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or AGC Local to verify the item model.');
  const requested = generation;
  let cache, bytes;
  try {
    cache = await caches.open(cacheName);
    bytes = await readWeights(await cache.match(cutoutModel.url));
  } catch { /* The tool can run without persistent storage. */ }
  signal?.throwIfAborted();
  if (!bytes) {
    try {
      const timeout = AbortSignal.timeout(90000);
      const response = await fetch(cutoutModel.url, {
        signal:signal ? AbortSignal.any?.([signal,timeout]) ?? signal : timeout,
        mode:'cors',referrerPolicy:'no-referrer',credentials:'omit',redirect:'error',cache:'no-store',
      });
      bytes = await readWeights(response);
    } catch {
      signal?.throwIfAborted();
      throw Error('Could not download the item model. Check your connection and try again.');
    }
    signal?.throwIfAborted();
    if (!bytes) throw Error('Item model verification failed. Retry the download.');
    if (requested === generation && cache) {
      try { await cache.put(cutoutModel.url,new Response(bytes)); }
      catch { /* Keep the verified bytes for this page only. */ }
    }
  }
  signal?.throwIfAborted();
  if (requested !== generation) throw new DOMException('Item setup cancelled.','AbortError');
  memory = bytes;
}

export async function browserCutoutWeights(signal) {
  await prepareBrowserCutout(signal);
  signal?.throwIfAborted();
  if (!memory) throw new DOMException('Item setup cancelled.','AbortError');
  // MediaPipe owns its input. Keep the original verified bytes unchanged.
  return memory.slice();
}
