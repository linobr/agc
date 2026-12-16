import { cacheName, complete, cacheStatus, filesFor } from './browser-vision-cache.js';

// Installation and inference have separate, short-lived workers. The
// installer receives no images. Cancelling also releases WASM memory.
let active;
export function browserVisionSupported() {
  try {
    return !!(globalThis.isSecureContext && globalThis.Worker && globalThis.caches && crypto.subtle &&
      globalThis.OffscreenCanvas && globalThis.createImageBitmap && WebAssembly.validate(
        // A tiny module using SIMD instructions required by ONNX Runtime.
        Uint8Array.of(0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11)));
  } catch { return false; }
}

export async function browserVisionStatus() {
  if (browserVisionSupported()) {
    try {
      const status = await cacheStatus();
      let availableBytes = null;
      try {
        const { quota, usage } = await navigator.storage.estimate();
        if (Number.isFinite(quota) && Number.isFinite(usage)) availableBytes = Math.max(0, quota - usage);
      } catch { /* Quota reporting is optional, including in private windows. */ }
      return { supported:true, availableBytes, ...status };
    } catch { /* If storage is blocked, keep the manual and local paths. */ }
  }
  return { supported:false, stored:false, availableBytes:null };
}

export async function browserVisionReady(purpose = 'named') {
  try { return browserVisionSupported() && await complete(purpose); }
  catch { return false; }
}

function run(message,signal,onProgress) {
  return new Promise((resolve,reject) => {
    signal?.throwIfAborted();
    if (!browserVisionSupported()) throw Error('Use a recent browser with secure storage or try AGC Local.');
    if (active) throw Error('Finish or cancel the current scan analysis first.');
    const worker = new Worker(new URL('./browser-vision.worker.js',import.meta.url),{type:'module'});
    function finish(error,result) {
      signal?.removeEventListener('abort',abort);
      worker.terminate();
      if (active === abort) active = null;
      if (error) reject(error);
      else resolve(result);
    }
    function abort() { finish(new DOMException('Browser recognition cancelled.','AbortError')); }
    active = abort;
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage = ({data}) => {
      if (data.progress) onProgress?.(data.progress);
      else finish(data.error && Error(data.error),data.result);
    };
    worker.onerror = worker.onmessageerror = () => finish(Error('Browser recognition stopped. Close other tabs or try AGC Local.'));
    try { worker.postMessage(message,message.images?.map(image => image.buffer) ?? []); }
    catch (error) { finish(error); }
  });
}

export async function installBrowserVision(signal,onProgress,purpose='named',maxBytes) {
  filesFor(purpose); // Reject unknown requests before even starting a worker.
  return run({task:'install',purpose,maxBytes},signal,onProgress);
}

export async function removeBrowserVision() {
  active?.();
  await caches.delete(cacheName);
}

export async function detectBrowser(views,query,signal,onProgress) {
  signal?.throwIfAborted();
  if (!Array.isArray(views) || !views.length || views.length > 4 || typeof query !== 'string' ||
      query.length > 80 || /[\u0000-\u001f<>]/u.test(query))
    throw Error('Expected up to four views and a short object name.');
  const prefix = 'data:image/png;base64,';
  const images = views.map(view => {
    const url = view?.url;
    if (typeof url !== 'string' || !url.startsWith(prefix) || url.length > prefix.length + 4*1024*1024)
      throw Error('Expected a rendered PNG view.');
    const data = atob(url.slice(prefix.length));
    const bytes = new Uint8Array(data.length);
    for (let i=0; i<bytes.length; i++) bytes[i] = data.charCodeAt(i);
    return bytes;
  });
  return run({task:'detect',images,query},signal,onProgress);
}
