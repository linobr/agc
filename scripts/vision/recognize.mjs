const size = 800;
const png = [137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82];

// Only in-memory PNGs are allowed. Never pass a caller-supplied URL, path
// or model name to the library.
export function validateInput({ images, query }) {
  if (typeof query !== 'string' || query.length > 80 || /[\u0000-\u001f<>]/u.test(query) ||
      !Array.isArray(images) || !images.length || images.length > 4)
    throw Error('Expected up to four views and a short object name.');
  for (const data of images) {
    if (!(data instanceof Uint8Array) || data.byteLength < 45 || data.byteLength > 3 * 1024 * 1024)
      throw Error('Invalid image size.');
    const b = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (!png.every((n,i) => data[i] === n) || b.getUint32(16) !== size || b.getUint32(20) !== size ||
        data[24] !== 8 || ![2,6].includes(data[25])) throw Error('Invalid PNG view.');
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

function tileRegion(box, label, tile, x, y) {
  if (!Array.isArray(box) || !box.every(Number.isFinite)) return;
  const hit = region(box.map((v,j) => j % 2
    ? y + Math.max(0, Math.min(v, tile.height-1))
    : x + Math.max(0, Math.min(v, tile.width-1))), label);
  if (!hit || area(hit.box) >= tile.width*tile.height*.91) return;
  const [l,t,r,b] = hit.box;
  if ((x > 0 && l <= x+1) || (y > 0 && t <= y+1) ||
      (x+tile.width < size && r >= x+tile.width-2) || (y+tile.height < size && b >= y+tile.height-2))
    hit.clipped = true;
  return hit;
}

async function propose(model, processor, tile, x, y, maxTokens = 128) {
  if (!hasDetail(tile)) return [];
  const task = '<OD>';
  const inputs = await processor(tile, task);
  const ids = await model.generate({ ...inputs, max_new_tokens:maxTokens, num_beams:1, do_sample:false });
  const text = processor.batch_decode(ids, { skip_special_tokens:false })[0];
  const output = processor.post_process_generation(text, task, tile.size)[task];
  const regions = [];
  for (const [i, box] of (output?.bboxes ?? []).entries()) {
    const hit = tileRegion(box, output.labels?.[i], tile, x, y);
    if (hit) regions.push(hit);
  }
  return regions;
}

export async function discover(model, processor, image) {
  const regions = await propose(model, processor, image, 0, 0);
  // Sparse scans often make the smaller objects disappear. Look more
  // closely in four overlapping crops without supplying a category list.
  if (regions.length < 3) {
    for (const x of [0, 320]) for (const y of [0, 320]) {
      regions.push(...await propose(model, processor, await image.clone().crop([x,y,x+479,y+479]), x, y));
    }
  }
  return regions.slice(0, 16);
}

export async function search(detector, image, query, x=0, y=0) {
  const boxes = await detector(image, [query + '.'], { threshold:.08, top_k:12 });
  return boxes.map(({ box }) => tileRegion([box.xmin,box.ymin,box.xmax,box.ymax],query,image,x,y))
    .filter(hit => hit && !hit.clipped);
}

// The fallback descriptions are competing answers for CLIP, never a list
// of the objects AGC allows. Only a user query or a proposed label can win.
const alternatives = ['unidentifiable object', 'background', 'flat surface', 'unrelated clutter',
  'furniture', 'electronic equipment', 'scenery', 'wall', 'floor', 'plants', 'office supplies'];

// At an artificial tile edge, a partial object can look convincingly like
// something else. Keep its label as a competitor for CLIP, but suppress the
// cut-off proposal if another view of this region contradicts it.
function disputedFragment(candidate, candidates) {
  if (!candidate.clipped || candidates.some(c => !c.clipped && c.label === candidate.label && overlaps(c,candidate))) return false;
  const [l,t,r,b] = candidate.box;
  return candidates.some(c => {
    if (c.label === candidate.label) return false;
    const [x,y,u,v] = c.box;
    const shared = Math.max(0, Math.min(u,r)-Math.max(l,x))*Math.max(0, Math.min(v,b)-Math.max(t,y));
    return shared > .45*Math.min(area(c.box),area(candidate.box));
  });
}

function cropBounds([l,t,r,b], square) {
  const span = Math.max(r-l,b-t);
  if (square) {
    // CLIP centre-crops rectangular inputs. Keep both ends of an elongated
    // object in view, even when the box touches the edge of the scan.
    const side = Math.min(size, Math.round(1.28*span));
    const x = Math.max(0, Math.min(size-side, Math.round((l+r-side)/2)));
    const y = Math.max(0, Math.min(size-side, Math.round((t+b-side)/2)));
    return [x,y,x+side-1,y+side-1];
  }
  const margin = Math.round(.12*span);
  return [Math.max(0,l-margin), Math.max(0,t-margin), Math.min(size-1,r+margin), Math.min(size-1,b+margin)];
}

function uniqueHits(matches) {
  const unique = [];
  for (const hit of matches.sort((a,b) => b.score - a.score)) {
    if (!unique.some(other => overlaps(hit, other))) unique.push(hit);
  }
  return unique;
}

export async function review(image, candidates, classify, view, { retry, square, deadline, competing = [] } = {}) {
  const labels = [...new Set([...candidates.map(c => c.label), ...competing, ...alternatives])];
  const matches = [];
  for (const candidate of candidates) {
    if (deadline && performance.now() >= deadline) break;
    if (disputedFragment(candidate,candidates)) continue;
    const { label, box } = candidate;
    const crop = await image.clone().crop(cropBounds(box,square));
    if (!hasDetail(crop)) continue;
    const [winner, runner] = await classify(crop, labels, { hypothesis_template:'a photo of a {}.' });
    if (winner?.label !== label || !Number.isFinite(winner.score) || !Number.isFinite(runner?.score) ||
        winner.score > 1 || runner.score < 0 || runner.score > winner.score) continue;
    // Relative matching score for ranking only, not calibrated confidence.
    if (winner.score < (square ? .60 : .52) || winner.score - runner.score < (square ? .20 : .15)) {
      // Re-check framing only when both models independently favored this
      // label. A competing answer must never be promoted by repeated crops.
      const [l,t,r,b] = box;
      if (retry && winner.score >= .25 && winner.score > runner.score &&
          Math.max(r-l,b-t) >= 1.25*Math.min(r-l,b-t)) retry.push(candidate);
      continue;
    }
    matches.push({ view, label, score:winner.score, box:box.map(v => v/size) });
  }
  return uniqueHits(matches);
}

// If an entire scan came back empty, try a different framing, not a lower
// threshold. Four corner crops can each cut off the same object in the middle.
// Review at most 2 elongated + 2 new regions per view. Do cheap crop reviews
// first on every device and stop scheduling extra model calls after 12 s.
async function retryDiscovery(views, detector, processor, classify) {
  const deadline = performance.now() + 12000;
  for (const state of views) {
    const { image, view, candidates, retry } = state;
    state.hits = await review(image, retry.slice(0,2), classify, view,
      { square:true, deadline, competing:candidates.map(c => c.label) });
  }
  for (const { image, view, candidates, hits } of views) {
    if (performance.now() >= deadline) break;
    if (hits.length) continue;
    const tile = await image.clone().crop([88,88,711,711]);
    const extra = await propose(detector, processor, tile, 88, 88, 64);
    const fresh = extra.filter(hit => !candidates.some(c => c.label === hit.label && overlaps(hit,c)));
    hits.push(...await review(image, fresh.slice(0,2), classify, view,
      { deadline, competing:[...candidates, ...extra].map(c => c.label) }));
  }
  return views.flatMap(state => state.hits);
}

// Small items can disappear in a full room view. After a completely empty
// named search, inspect at most four crops. For one view, scan overlapping
// quadrants. For several views, check the centre of each. Always recheck
// against the original image, without promoting a previously rejected box.
async function retrySearch(views, detector, query, classify) {
  const deadline = performance.now() + 8000;
  const tiles = views.length === 1 ? [[0,0],[320,0],[0,320],[320,320]] : [[160,160]];
  const results = [];
  for (const { image, view, candidates } of views) {
    for (const [x,y] of tiles) {
      if (performance.now() >= deadline) return results;
      const tile = await image.clone().crop([x,y,x+479,y+479]);
      if (!hasDetail(tile) || performance.now() >= deadline) continue;
      const fresh = [];
      for (const hit of await search(detector, tile, query, x, y)) {
        // An incorrect box covering an entire table must not suppress a
        // much smaller item found inside it.
        if (candidates.some(c => area(c.box) < 4*area(hit.box) && overlaps(hit,c))) continue;
        candidates.push(hit);
        fresh.push(hit);
        if (fresh.length === 2) break;
      }
      results.push(...await review(image,fresh,classify,view,{square:true,deadline}));
    }
  }
  return results;
}

export function normalizeQuery(query) {
  const target = query.trim().toLowerCase().replace(/[.]+$/u, '').trim();
  if (!target && query.trim()) throw Error('Enter a name or leave it empty.');
  return target;
}

// The caller owns the model sessions, model sources and cancellation. Node
// and browser workers run the same byte validation, discovery and scoring.
export async function recognize({ images, query, detector, processor, classify, RawImage, onProgress }) {
  validateInput({ images, query });
  const target = normalizeQuery(query);
  const results = [], views = [];
  for (const [view, data] of images.entries()) {
    onProgress?.({ view, total:images.length });
    const image = await RawImage.fromBlob(new Blob([data], { type:'image/png' }));
    if (!hasDetail(image)) continue;
    const candidates = target ? await search(detector, image, target) : await discover(detector, processor, image);
    const retry = [];
    results.push(...await review(image, candidates, classify, view, { retry }));
    if (!results.length) views.push({ view, image, candidates, retry });
    else views.length = 0;
  }
  if (!views.length) return results;
  return target ? retrySearch(views, detector, target, classify) : retryDiscovery(views, detector, processor, classify);
}
