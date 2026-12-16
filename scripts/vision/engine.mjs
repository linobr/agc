import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assets, isReady, modulePath, runtimePath, verified, visionHome } from './ready.mjs';

const size = 800;
const options = {
  local_files_only: true, device: 'cpu', dtype: 'q8',
  session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
};
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

// Only in-memory PNGs are allowed. Never pass a caller-supplied URL, path
// or model name to the library.
export function validateInput({ images, query }) {
  if (typeof query !== 'string' || query.length > 80 || /[\u0000-\u001f<>]/u.test(query) ||
      !Array.isArray(images) || !images.length || images.length > 4)
    throw Error('Expected up to four views and a short object name.');
  for (const data of images) {
    if (!(data instanceof Uint8Array) || data.byteLength < 45 || data.byteLength > 3 * 1024 * 1024)
      throw Error('Invalid image size.');
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (!b.subarray(0,16).equals(png) || b.readUInt32BE(16) !== size || b.readUInt32BE(20) !== size ||
        b[24] !== 8 || ![2,6].includes(b[25])) throw Error('Invalid PNG view.');
  }
}

function region(box, label) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      typeof label !== 'string' || label.length > 80 || /[<>\u0000-\u001f]/u.test(label) || !label.trim()) return null;
  const bounds = box.map(n => Math.max(0, Math.min(size - 1, Math.round(n))));
  const [l,t,r,b] = bounds;
  // Reject degenerate boxes and the "whole frame is one object" failure case.
  if (r-l < 12 || b-t < 12 || (r-l)*(b-t) > size*size*.91) return null;
  return { box:bounds, label:label.trim().toLowerCase() };
}

function area([l,t,r,b]) {
  return (r-l)*(b-t);
}

// Suppress nearly identical suggestions, keeping the best crop. Do not
// suppress different instances located elsewhere in the same view.
function overlaps(a, b) {
  const [l,t,r,d] = a.box, [x,y,u,v] = b.box;
  const common = Math.max(0, Math.min(u,r)-Math.max(l,x))*Math.max(0, Math.min(v,d)-Math.max(t,y));
  return common/(area(a.box)+area(b.box)-common) > .55 ||
    (a.label === b.label && common/Math.min(area(a.box),area(b.box)) > .86);
}

function hasDetail(image) {
  const { data, channels } = image;
  // Florence can caption an empty rendering. Reject it before inference.
  let min = 255, max = 0;
  for (let i=0; i<data.length; i+=channels*13) {
    const value = (data[i]+data[i+1]+data[i+2])/3;
    min = Math.min(min,value);
    max = Math.max(max,value);
    if (max-min >= 12) return true;
  }
  return false;
}

export async function discover(model, processor, image) {
  const task = '<OD>';
  const regions = [];
  async function propose(tile, x, y) {
    if (!hasDetail(tile)) return;
    const inputs = await processor(tile, task);
    const ids = await model.generate({ ...inputs, max_new_tokens:128, num_beams:1, do_sample:false });
    const text = processor.batch_decode(ids, { skip_special_tokens:false })[0];
    const output = processor.post_process_generation(text, task, tile.size)[task];
    for (const [i, box] of output.bboxes.entries()) {
      const hit = region(box.map((v,j) => v + (j % 2 ? y : x)), output.labels[i]);
      if (hit && area(hit.box) < tile.width*tile.height*.91) regions.push(hit);
    }
  }
  await propose(image, 0, 0);
  // Sparse scans often make the smaller objects disappear. Look more
  // closely in four overlapping crops without supplying a category list.
  if (regions.length < 3) {
    for (const x of [0, 320]) for (const y of [0, 320]) {
      await propose(await image.clone().crop([x,y,x+479,y+479]), x, y);
    }
  }
  return regions.slice(0, 16);
}

export async function search(detector, image, query) {
  const boxes = await detector(image, [query + '.'], { threshold:.08, top_k:12 });
  return boxes.map(({ box }) => region([box.xmin,box.ymin,box.xmax,box.ymax], query)).filter(Boolean);
}

// The fallback descriptions are competing answers for CLIP, never a list
// of the objects AGC allows. Only a user query or a proposed label can win.
const alternatives = ['unidentifiable object', 'background', 'flat surface', 'unrelated clutter',
  'furniture', 'electronic equipment', 'scenery', 'wall', 'floor', 'plants', 'office supplies'];

export async function review(image, candidates, classify, view) {
  const labels = [...new Set([...candidates.map(c => c.label), ...alternatives])];
  const matches = [];
  for (const candidate of candidates) {
    const { label, box } = candidate;
    const [l,t,r,b] = box;
    const margin = Math.round(.12*Math.max(r-l,b-t));
    const crop = await image.clone().crop([Math.max(0,l-margin), Math.max(0,t-margin),
      Math.min(size-1,r+margin), Math.min(size-1,b+margin)]);
    if (!hasDetail(crop)) continue;
    const [winner, runner] = await classify(crop, labels, { hypothesis_template:'a photo of a {}.' });
    // Relative matching score for ranking only, not calibrated confidence.
    if (winner?.label !== label || !Number.isFinite(winner.score) || !Number.isFinite(runner?.score) || winner.score < .52 ||
        winner.score > 1 || winner.score - runner.score < .15) continue;
    matches.push({ view, label, score:winner.score, box:box.map(v => v/size) });
  }
  const unique = [];
  for (const hit of matches.sort((a,b) => b.score - a.score)) {
    if (!unique.some(other => overlaps(hit, other))) unique.push(hit);
  }
  return unique;
}

export async function detect({ images, query }) {
  validateInput({images,query});
  const target = query.trim().toLowerCase().replace(/[.]+$/u, '').trim();
  if (!target && query.trim()) throw Error('Enter a name or leave it empty.');
  if (!isReady()) throw Error('Vision setup required.');
  for (const file of assets([target ? 'dino' : 'florence', 'clip'])) {
    if (!await verified(file)) throw Error('Model integrity check failed. Run setup again.');
  }
  const { pipeline, AutoProcessor, Florence2ForConditionalGeneration, RawImage, env } =
    await import(pathToFileURL(modulePath(runtimePath())).href);
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = false;
  env.localModelPath = join(visionHome(), 'models') + '/';
  const detector = target ? await pipeline('zero-shot-object-detection', 'dino', options)
    : await Florence2ForConditionalGeneration.from_pretrained('florence', options);
  let classify;
  try {
    const processor = target ? null : await AutoProcessor.from_pretrained('florence', { local_files_only:true });
    classify = await pipeline('zero-shot-image-classification', 'clip', options);
    const results = [];
    for (const [view, data] of images.entries()) {
      const image = await RawImage.fromBlob(new Blob([data], { type:'image/png' }));
      if (!hasDetail(image)) continue;
      const candidates = target ? await search(detector, image, target) : await discover(detector, processor, image);
      results.push(...await review(image, candidates, classify, view));
    }
    return results;
  } finally {
    await classify?.dispose();
    await detector.dispose();
  }
}
