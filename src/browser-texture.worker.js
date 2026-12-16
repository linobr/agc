import { checksum, modelSize, processTiles, url } from '../scripts/vision/texture-pixels.mjs';
import { matchesImage } from '../scripts/vision/texture-glb.mjs';

const runtime = new URL('/agc/browser-vision/',self.location.origin).href;
let ort, session;

async function download(cache) {
  // Only fixed public files are requested. No file bytes, metadata, tokens or
  // prompt text are used to form the URLs, headers or bodies of these GETs.
  const response = await fetch(url, { credentials:'omit', referrerPolicy:'no-referrer', cache, signal:AbortSignal.timeout(90000) });
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const weights = new Uint8Array(modelSize);
  let size = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    if (size+value.length>modelSize) {
      await reader.cancel();
      if (cache==='reload') throw Error('Unexpected texture model size.');
      return null;
    }
    weights.set(value,size);
    size+=value.length;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',weights));
  if (size!==modelSize || [...digest].map(i=>i.toString(16).padStart(2,'0')).join('')!==checksum) return null;
  return weights;
}

async function load() {
  // A damaged HTTP cache entry must not poison every future export.
  // Bypass it once and independently verify the replacement before use.
  const weights = await download('force-cache') ?? await download('reload');
  if (!weights) throw Error('Could not verify the texture model. No image was processed.');
  ort = await import(/* @vite-ignore */ runtime+'ort.webgpu.min.mjs');
  ort.env.wasm.wasmPaths = runtime;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  session = await ort.InferenceSession.create(weights,{executionProviders:['wasm']});
}

async function processImage(bytes,format,dimensions) {
  if (!matchesImage(bytes,format)) throw Error('Unsupported texture.');
  const bitmap = await createImageBitmap(new Blob([bytes],{type:'image/'+format}),{imageOrientation:'none'});
  const {width,height}=bitmap;
  if (width!==dimensions.width || height!==dimensions.height) {
    bitmap.close();
    throw Error('Check the orientation of the original image.');
  }
  const {scale}=dimensions;
  const w=scale*width, h=scale*height;
  const canvas=new OffscreenCanvas(w,h);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  try {
    if (!ctx) throw Error('Texture too large for this browser. Use AGC Local.');
    let source;
    if (scale===2) {
      ctx.drawImage(bitmap,0,0);
      source=ctx.getImageData(0,0,width,height).data;
      ctx.clearRect(0,0,width,height);
    }
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,0,0,w,h);
    bitmap.close();
    const pixels=ctx.getImageData(0,0,w,h);
    if (!session) await load();
    await processTiles(ort,session,source||pixels.data,pixels.data,width,height,scale,
      ratio=>self.postMessage({percent:Math.round(ratio*100)}),4);
    ctx.putImageData(pixels,0,0);
    const blob=await canvas.convertToBlob({type:'image/'+format,quality:.95});
    if (blob.type!=='image/'+format) throw Error('Your browser cannot save this image format.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
    canvas.width=canvas.height=1;
  }
}

self.onmessage=async ({data})=>{
  try {
    const result=await processImage(data.bytes,data.format,data.dimensions);
    self.postMessage({result},[result.buffer]);
  } catch(error) {
    const safe = /^(Texture |Check |Your browser|Unsupported texture|Could not verify|Unexpected texture)/.test(error.message);
    self.postMessage({error:safe?error.message:'Browser processing failed. Try a smaller texture or use AGC Local.'});
  }
};
