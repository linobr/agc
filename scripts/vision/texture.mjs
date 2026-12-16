// Offline worker and CLI. Only a separate --install invocation fetches weights.
import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { open, mkdir, unlink, lstat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtimePath, runtimeReady, visionHome } from './ready.mjs';
import { enhanceGLB, matchesImage, maxSource } from './texture-glb.mjs';

// ONNX Model Zoo, Apache-2.0. ESPCN architecture by W. Shi et al.
// See docs/texture.md for the model card, licence and original sources.
const url = 'https://huggingface.co/onnxmodelzoo/super-resolution-10/resolve/395472c4b6b92f788357237983d83fd913cfe7e3/super-resolution-10.onnx';
const checksum = '85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e';
const modelSize = 240078;
const pixels = 8192 * 8192;
const tile = 224, halo = 8, core = tile-2*halo, out = tile*3;

const modelPath = () => join(visionHome(),'super-resolution-10.onnx');

// Fast capability check only. Verify the exact model bytes in the worker
// before loading any native libraries.
export function textureReady() {
  try {
    if (!runtimeReady()) return false;
    const file = lstatSync(modelPath());
    return file.isFile() && file.size === modelSize;
  } catch { return false; }
}

async function readBounded(file, limit) {
  const input = await open(file, 'r');
  try {
    const stat = await input.stat();
    if (!stat.isFile() || !stat.size || stat.size > limit) throw Error('File is empty, too large or not a regular file.');
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await input.read(data, offset, data.length-offset, offset);
      if (!bytesRead) throw Error('Incomplete file.');
      offset += bytesRead;
    }
    return data;
  } finally { await input.close(); }
}

async function save(file, data) {
  const dest = await open(file, 'wx', 0o600);
  try {
    try { await dest.writeFile(data); } finally { await dest.close(); }
  } catch (error) {
    await unlink(file).catch(() => {});
    throw error;
  }
}

function check(data) {
  if (data.length !== modelSize || createHash('sha256').update(data).digest('hex') !== checksum)
    throw Error('Unexpected ESPCN weight file. Check its SHA-256 before reinstalling.');
  return data;
}

async function install(file) {
  try {
    check(await readBounded(file,modelSize));
    console.log('The verified ESPCN model is already installed.');
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const response = await fetch(url, { signal:AbortSignal.timeout(60000), credentials:'omit' });
  if (!response.ok || !response.body || !response.url.startsWith('https://'))
    throw Error('Could not download the model from Hugging Face.');
  const data = Buffer.alloc(modelSize);
  let offset = 0;
  for await (const part of response.body) {
    if (offset + part.length > modelSize) throw Error('Invalid model length.');
    data.set(part, offset);
    offset += part.length;
  }
  await mkdir(visionHome(), { recursive:true, mode:0o700 });
  await save(file,check(data.subarray(0,offset)));
  console.log('Installed ONNX Model Zoo super-resolution-10 (Apache-2.0).');
}

function luma(data,i) {
  return .299*data[i] + .587*data[i+1] + .114*data[i+2];
}

// The model operates on 224x224 Y tiles. Discard the halo so the convolution
// never sees an artificial edge between neighbouring tiles.
async function processTiles(ort, session, rgb, colour, width, height, scale) {
  const tensor = new ort.Tensor('float32', new Float32Array(tile*tile), [1,1,tile,tile]);
  // Large maps are processed in place. Cache one source band, carrying the
  // untouched halo forward before overwriting any pixels in the next band.
  const band = new Float32Array(width*tile);
  const channels = scale === 1 ? 4 : 3;
  for (let top=0; top<height; top+=core) {
    if (top) band.copyWithin(0,core*width);
    for (let y=top ? 2*halo : 0; y<tile; y++) {
      const row = Math.max(0,Math.min(height-1,top+y-halo))*width;
      for (let x=0; x<width; x++) band[y*width+x] = luma(rgb,channels*(row+x))/255;
    }
    for (let left=0; left<width; left+=core) {
      for (let y=0; y<tile; y++) {
        for (let x=0; x<tile; x++) {
          const col = Math.max(0,Math.min(width-1,left+x-halo));
          tensor.data[y*tile+x] = band[y*width+col];
        }
      }
      const { output } = await session.run({input:tensor});
      const values = output.data;
      if (values.length !== out*out) throw Error('Unexpected super-resolution dimensions.');
      // Sample the 3x luma prediction at the chosen pixel centres. Apply a
      // bounded luma residual to the cubic colour image, leaving alpha alone.
      for (let y=0;y<scale*Math.min(core,height-top);y++) {
        const sy = 3*halo + (y+.5)*3/scale-.5, iy = Math.floor(sy), fy = sy-iy;
        for (let x=0;x<scale*Math.min(core,width-left);x++) {
          const sx = 3*halo + (x+.5)*3/scale-.5, ix = Math.floor(sx), fx = sx-ix;
          const k = iy*out+ix;
          const y0 = values[k]*(1-fx) + values[k+1]*fx;
          const y1 = values[k+out]*(1-fx) + values[k+out+1]*fx;
          const Y = 255*(y0*(1-fy)+y1*fy);
          if (!Number.isFinite(Y)) throw Error('Invalid brightness output.');
          const i = ((scale*top+y)*scale*width+scale*left+x)*4;
          const delta = Math.round(Math.max(-24, Math.min(24, .75*(Y-luma(colour,i)))));
          for (let c=0;c<3;c++) colour[i+c] = Math.max(0,Math.min(255,colour[i+c]+delta));
        }
      }
      output.dispose();
    }
  }
  tensor.dispose();
}

async function withEnhancer(work, verbose = false) {
  if (!runtimeReady()) throw Error('Run node scripts/vision/setup.mjs first.');
  const weights = await readBounded(modelPath(),modelSize).catch(() => {
    throw Error('Run node scripts/vision/texture.mjs --install first.');
  });
  check(weights);
  const require = createRequire(join(runtimePath(),'package.json'));
  const ort = require('onnxruntime-node'), sharp = require('sharp');
  sharp.cache(false);
  sharp.concurrency(2);
  const session = await ort.InferenceSession.create(weights, {
    executionProviders:['cpu'], intraOpNumThreads:4, interOpNumThreads:1, logSeverityLevel:3,
  });
  let scale = 2;
  const dimensions = new Map();
  const decode = data => sharp(data,{limitInputPixels:pixels, failOn:'error'});
  async function preflight(images) {
    let total = 0;
    for (const {data,format} of images) {
      const meta = await decode(data).metadata();
      const {width,height} = meta;
      total += width*height;
      if (meta.format !== format || meta.depth !== 'uchar' || meta.pages > 1 ||
          width > 8192 || height > 8192 || total > pixels || meta.orientation > 1)
        throw Error('Use single-frame 8-bit images up to 8192 per side and 64 Mi pixels in total.');
      if (width > 4096 || height > 4096 || total > pixels/4) scale = 1;
      dimensions.set(data,{width,height});
    }
  }
  async function upscale(bytes,format) {
    const {width,height} = dimensions.get(bytes);
    const w = width*scale, h = height*scale;
    const image = decode(bytes).toColourspace('srgb');
    const rgba = image.clone().ensureAlpha();
    if (scale === 2) rgba.resize(w,h,{kernel:'cubic',fit:'fill'});
    const colour = await rgba.raw().toBuffer();
    const rgb = scale === 1 ? colour : await image.removeAlpha().raw().toBuffer();
    if (rgb.length !== (scale === 1 ? 4 : 3)*width*height || colour.length !== 4*w*h)
      throw Error('Unexpected decoded texture layout.');
    if (verbose) console.log('Enhancing base colour', width+'×'+height,'→',w+'×'+h);
    await processTiles(ort,session,rgb,colour,width,height,scale);
    const result = sharp(colour,{raw:{width:w,height:h,channels:4}});
    return format === 'jpeg' ? result.removeAlpha().jpeg({quality:95,chromaSubsampling:'4:4:4'}).toBuffer()
      : result.png().toBuffer();
  }
  try { return await work(upscale,preflight); }
  finally { await session.release(); }
}

// The isolated worker accepts exactly one embedded image. It never receives
// the GLB or logs anything to stdout, which may carry the encoded response.
export async function enhanceImage(bytes, format) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 32 * 1024 * 1024 || !matchesImage(bytes,format))
    throw Error('Expected one JPEG or PNG image up to 32 MiB.');
  return withEnhancer(async (upscale,preflight) => {
    await preflight([{data:bytes,format}]);
    return upscale(bytes,format);
  });
}

async function main(args) {
  if (args.length === 1 && args[0] === '--install') return install(modelPath());
  if (args.length !== 2 || !args.every(f => /\.glb$/i.test(f) && !f.includes('://')))
    throw Error('Use --install or provide input.glb and a new output.glb path.');
  // Avoid expensive inference for a known collision. Exclusive creation in
  // save() also protects files created in the meantime.
  const existing = await lstat(args[1]).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing) throw Error('Choose a new output file.');
  const input = await readBounded(args[0],maxSource);
  const output = await withEnhancer((upscale,preflight) => enhanceGLB(input,upscale,preflight),true);
  await save(args[1],output);
  console.log('Saved a separate GLB. Keep the original for existing projects.');
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error('Texture enhancement failed.', error.code === 'EEXIST' ? 'Choose a new output file.' : error.message);
    process.exitCode = 1;
  });
}
