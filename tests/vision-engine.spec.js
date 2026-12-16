import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { assets, isReady, verified } from '../scripts/vision/ready.mjs';
import { detect, discover, review, search, validateInput } from '../scripts/vision/engine.mjs';

function pngHeader() {
  const bytes = Buffer.alloc(45);
  Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(bytes);
  bytes.writeUInt32BE(800,16);
  bytes.writeUInt32BE(800,20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

test('vision accepts bounded render buffers only, never URLs, filenames or invalid dimensions', () => {
  const valid = pngHeader(), bad = pngHeader();
  bad.writeUInt32BE(10240,16);
  expect(() => validateInput({ images:[valid], query:'' })).not.toThrow();
  for (const images of [[], Array(5).fill(valid), [bad], ['file:///example.png'], [17],
    ['https://example.org/img'], [new Uint8Array(4 * 1024 * 1024)]]) {
    expect(() => validateInput({ images, query:'wheel' })).toThrow();
  }
  for (const query of [null, 'x'.repeat(81), '<OD>', 'two\nlines']) {
    expect(() => validateInput({ images:[valid], query })).toThrow();
  }
});

test('optional runtime is inert on a fresh install and verifies model contents, including equal-size corruption', async ({}, info) => {
  const previous = process.env.AGC_VISION_HOME;
  const fetch = globalThis.fetch;
  let requests = 0;
  try {
    process.env.AGC_VISION_HOME = info.outputPath('absent');
    globalThis.fetch = async () => { requests++; throw Error('Unexpected network request'); };
    expect(isReady()).toBe(false);
    await expect(detect({ images:[pngHeader()], query:'clock' })).rejects.toThrow(/setup required/);
    expect(requests).toBe(0);
    const manifest = assets();
    expect(manifest.every(entry => entry.size > 0 && /^[a-f0-9]{64}$/.test(entry.digest) &&
      /^https:\/\/huggingface\.co\/[\w-]+\/[\w-]+\/resolve\/[0-9a-f]{40}\//.test(entry.url))).toBe(true);
    const path = info.outputPath('model');
    const file = { path, size:4, digest:createHash('sha256').update('safe').digest('hex') };
    expect(await verified(file)).toBe(false);
    await writeFile(path, 'safe');
    expect(await verified(file)).toBe(true);
    await writeFile(path, 'oops');
    expect(await verified(file)).toBe(false);
  } finally {
    if (previous === undefined) delete process.env.AGC_VISION_HOME;
    else process.env.AGC_VISION_HOME = previous;
    globalThis.fetch = fetch;
  }
});

// Model-independent fixtures keep CI offline, including machines without native AI binaries.
function image(width = 800, blank = false) {
  return { width, height:width, channels:3, data:Uint8Array.from({length:600}, (_,i) => blank ? 100 : i%255),
    clone() { return this; }, crop([l,t,r]) { return image(r-l+1,blank); } };
}

test('discovery takes arbitrary region labels from the model and offsets tiled boxes back to the original view', async () => {
  const queries = [];
  const processor = (tile, task) => { queries.push(task); return { width:tile.width }; };
  processor.batch_decode = id => [id];
  processor.post_process_generation = (id, task) => ({ [task]: id === 2 ?
    { labels:['Weather Vane', 'tiny', 'invalid'], bboxes:[[23,40,70,109],[0,1,2,3],[0,5,NaN,90]] } :
    { labels:['wall'], bboxes:[[0,0,799,799]] } });
  let step = 0;
  const model = { generate:() => ++step };
  expect(await discover(model, processor, image())).toEqual([{label:'weather vane', box:[23,40,70,109]}]);
  expect(queries).toEqual(Array(5).fill('<OD>'));
  step = -2;
  expect(await discover(model, processor, image())).toEqual([{label:'weather vane', box:[343,40,390,109]}]);
  expect(await discover(model, processor, image(800,true))).toEqual([]);
  expect(step).toBe(3);
});

test('CLIP rejects a confident wrong box, keeps separate instances and ranks the best nested crop first', async () => {
  const query = 'antique weather vane';
  const detector = async (_, labels) => {
    expect(labels).toEqual([query + '.']);
    return [
      [0,0,230,250], [390,390,760,740], [440,450,500,540], [30,505,120,630],
      [190,280,290,340], [NaN,0,300,300], [-1,-1,800,900],
    ].map(([xmin,ymin,xmax,ymax]) => ({ label:'irrelevant', box:{xmin,ymin,xmax,ymax} }));
  };
  const candidates = await search(detector, image(), query);
  expect(candidates.length).toBe(5);
  const scores = [.01,.63,.93,.79,.55];
  const classify = async (_, labels) => {
    expect(labels).toContain(query);
    const score = scores.shift();
    return [{ label:query,score }, { label:'background',score:1-score }].sort((a,b)=>b.score-a.score);
  };
  const hits = await review(image(), candidates, classify, 2);
  expect(hits).toEqual([
    {view:2,label:query,score:.93,box:[440/800,450/800,500/800,540/800]},
    {view:2,label:query,score:.79,box:[30/800,505/800,120/800,630/800]},
  ]);
  expect(await review(image(800,true), candidates, classify, 0)).toEqual([]);
});
