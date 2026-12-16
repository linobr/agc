import { cacheName, complete, filesFor, localPath } from './browser-vision-cache.js';
import { normalizeQuery, recognize, validateInput } from '../scripts/vision/recognize.mjs';

const runtime = new URL(import.meta.env.BASE_URL + 'browser-vision/',self.location.origin).href;
const progress = message => self.postMessage({progress:message});
const mb = bytes => Math.round(bytes/1e6);
const corrupt = 'A model is missing or damaged. Run browser setup again.';

// Stream into an exact-size buffer. A dishonest Content-Length, an
// oversized redirect response or a corrupt cache entry cannot reach ORT.
async function verified(response,file,onRead) {
  if (!response?.ok || !response.body) throw Error(corrupt);
  const reader = response.body.getReader();
  const data = new Uint8Array(file.size);
  let written = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    if (written + value.byteLength > data.length) {
      await reader.cancel();
      throw Error(corrupt);
    }
    data.set(value,written);
    written += value.byteLength;
    onRead?.(written);
  }
  if (written !== file.size) throw Error(corrupt);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  if (Array.from(hash,v => v.toString(16).padStart(2,'0')).join('') !== file.digest) throw Error(corrupt);
  return new Response(data,{headers:{'Content-Length':String(file.size),
    'Content-Type':file.path.endsWith('.onnx') ? 'application/octet-stream' : 'application/json'}});
}

async function install(purpose,maxBytes) {
  const files = filesFor(purpose);
  const cache = await caches.open(cacheName);
  const missing = [];
  let checked = 0;
  for (const file of files) {
    const previous = await cache.match(file.key);
    if (!previous) { missing.push(file); continue; }
    progress('Checking saved models · ' + mb(checked) + ' MB verified');
    try {
      await verified(previous,file);
      checked += file.size;
    } catch {
      // The user authorised an estimate excluding cached weights. Don't
      // quietly add a potentially large replacement file to that download.
      await cache.delete(file.key);
      throw Error(corrupt);
    }
  }
  const total = missing.reduce((sum,file) => sum + file.size,0);
  // A separate tab may have cleared the cache after the size was shown.
  if (maxBytes !== undefined && total > maxBytes) throw Error(corrupt);
  let received = 0, last = -1;
  for (const file of missing) {
    const report = bytes => {
      const count = mb(received+bytes);
      if (last !== count) {
        last = count;
        progress('Downloading browser models · ' + count + ' / ' + mb(total) + ' MB');
      }
    };
    report(0);
    const response = await fetch(file.url,{
      credentials:'omit', referrerPolicy:'no-referrer', mode:'cors', cache:'no-store',
      signal:AbortSignal.timeout(900000),
    });
    if (!['https://huggingface.co','https://us.aws.cdn.hf.co'].includes(new URL(response.url).origin))
      throw Error('Unexpected model download location.');
    await cache.put(file.key,await verified(response,file,report));
    received += file.size;
  }
  if (!await complete(purpose)) throw Error('Browser storage was cleared. Allow space and retry setup.');
  return true;
}

async function detect({images,query}) {
  validateInput({images,query});
  const target = normalizeQuery(query);
  const purpose = target ? 'named' : 'discover';
  if (!await complete(purpose)) throw Error(corrupt);
  const byPath = new Map(filesFor(purpose).map(file => [file.path,file]));
  const cache = await caches.open(cacheName);
  progress('Loading browser recognition…');
  const { env, pipeline, RawImage, AutoProcessor, Florence2ForConditionalGeneration } =
    await import(/* @vite-ignore */ runtime + 'transformers.min.js');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = env.useBrowserCache = env.useWasmCache = false;
  env.localModelPath = localPath;
  Object.assign(env.backends.onnx.wasm,{numThreads:1,proxy:false,wasmPaths:runtime});
  // Even optional config probes are strictly cache-only. No model URL,
  // image bytes or user text is sent during recognition.
  env.fetch = async path => {
    const url = new URL(path,self.location.origin);
    const file = byPath.get(url.pathname);
    if (!file || url.origin !== self.location.origin) return new Response(null,{status:404});
    try { return await verified(await cache.match(file.key),file); }
    catch {
      await cache.delete(file.key);
      throw Error(corrupt);
    }
  };
  const options = {local_files_only:true,device:'wasm',dtype:'q8'};
  progress(target ? 'Checking the object detector…' : 'Checking the scene model…');
  const detector = target ? await pipeline('zero-shot-object-detection','dino',options)
    : await Florence2ForConditionalGeneration.from_pretrained('florence',options);
  let classify;
  try {
    const processor = target ? null : await AutoProcessor.from_pretrained('florence',{local_files_only:true});
    progress('Checking the image matching model…');
    classify = await pipeline('zero-shot-image-classification','clip',options);
    return await recognize({images,query,detector,processor,classify,RawImage,
      onProgress:({view,total}) => progress('Checking view ' + (view+1) + ' of ' + total + '…')});
  } finally {
    await classify?.dispose();
    await detector.dispose();
  }
}

self.onmessage = async ({data}) => {
  const setup = data.task === 'install';
  try {
    self.postMessage({result:setup ? await install(data.purpose,data.maxBytes) : await detect(data)});
  } catch (error) {
    const purpose = data.query?.trim() ? 'named' : 'discover';
    const reason = !setup && !await complete(purpose).catch(() => false) ? corrupt
      : error.name === 'QuotaExceededError' ? 'Allow more browser storage or try AGC Local.'
      : setup ? 'Browser setup failed. Check your connection and available storage, then retry.'
      : 'Browser recognition failed. Close other tabs or try AGC Local.';
    self.postMessage({error:reason});
  }
};
