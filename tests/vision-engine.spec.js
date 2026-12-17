import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { assets, isReady, verified } from '../scripts/vision/ready.mjs';
import { detect, discover, review, search, validateInput } from '../scripts/vision/engine.mjs';
import { normalizeQuery, recognize } from '../scripts/vision/recognize.mjs';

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

// The same core runs in a browser Worker with Uint8Arrays and the local Node
// process with Buffers. This fixture never downloads models or opens a socket.
function visionFixture(output, score) {
  const calls = [], crops = [], progress = [];
  const processor = (tile, task) => ({ width:tile.width, task });
  processor.batch_decode = values => [values];
  processor.post_process_generation = (width, task) => ({ [task]:output(width) });
  const detector = { generate({ width, task, max_new_tokens }) {
    calls.push({ width, task, max_new_tokens });
    return width;
  } };
  const RawImage = { fromBlob(blob) {
    expect(blob.type).toBe('image/png');
    const original = image();
    original.crop = ([l,t,r,b]) => {
      crops.push([l,t,r,b]);
      return { ...image(r-l+1), height:b-t+1 };
    };
    return original;
  } };
  const bytes = new Uint8Array(80);
  bytes.set(pngHeader(), 17);
  const run = (overrides = {}) => recognize({
    images:[bytes.subarray(17,62)], query:'', detector, processor, classify:score, RawImage,
    onProgress:value => progress.push(value), ...overrides,
  });
  return { run, calls, crops, progress };
}
const empty = { bboxes:[], labels:[] };
const rank = (label, score, other = .10) => [{ label, score }, { label:'background', score:other }];

test('empty discovery retries the centre with bounded work, keeps coordinates and rejects low scores', async () => {
  const novelty = { bboxes:[[10,20,100,80], [200,210,240,250], [300,300,400,400]], labels:['Sextant','sail','mast'] };
  let reviews = 0;
  const { run, calls, progress } = visionFixture(width => width === 624 ? novelty : empty, (_,labels) => {
    expect(labels).toEqual(expect.arrayContaining(['sextant','mast','sail','background']));
    return ++reviews === 1 ? rank('sextant',.80) : rank('sail',.49);
  });
  expect(await run()).toEqual([{ view:0, label:'sextant', score:.8, box:[98/800,108/800,188/800,168/800] }]);
  expect(progress).toEqual([{view:0,total:1}]);
  expect(calls.map(c=>c.width)).toEqual([800,480,480,480,480,624]);
  expect(calls.at(-1)).toEqual({width:624,task:'<OD>',max_new_tokens:64});
  expect(reviews).toBe(2);
});

test('an elongated object keeps both ends on square review while an alternate winner stays rejected', async () => {
  const output = { bboxes:[[4,20,48,260],[100,20,120,300]], labels:['Tuning fork','Flute'] };
  const scores = [rank('tuning fork',.42),rank('background',.75),rank('tuning fork',.67)];
  const { run, calls, crops } = visionFixture(width => width === 800 ? output : empty, () => scores.shift());
  expect(await run()).toEqual([{ view:0, label:'tuning fork', score:.67, box:[4/800,20/800,48/800,260/800] }]);
  expect(scores).toHaveLength(0);
  expect(calls).toHaveLength(5);
  const [l,t,r,b] = crops.at(-1);
  expect(l).toBe(0);
  expect(t).toBe(0);
  expect(r-l).toBe(b-t);
  expect(b).toBeGreaterThan(260);
});

test('blank frames, successful discovery and literal named searches never schedule extra discovery passes', async () => {
  const output = { bboxes:[[100,100,200,200]], labels:['Snow globe'] };
  const { run, calls } = visionFixture(width => width === 800 ? output : empty, () => rank('snow globe',.82));
  expect(await run({RawImage:{fromBlob:()=>image(800,true)}})).toEqual([]);
  expect(calls).toHaveLength(0);
  expect(await run()).toHaveLength(1);
  expect(calls).toHaveLength(5);
  const named = await run({query:'  Compass...  ', detector:(_,labels) => {
    expect(labels).toEqual(['compass.']);
    return [{box:{xmin:5,ymin:10,xmax:55,ymax:300}}];
  }, classify:()=>rank('compass',.43) });
  expect(named).toEqual([]);
  expect(calls).toHaveLength(5);
  expect(()=>normalizeQuery(' ... ')).toThrow('Enter a name');
});

test('an empty named search finds a small item inside a rejected table and preserves full-view coordinates',async()=>{
  const {run,crops}=visionFixture(()=>empty,()=>{throw Error('Unexpected discovery')});
  const widths=[], scores=[rank('background',.91),rank('fidget spinner',.84)];
  const hits=await run({query:'fidget spinner',detector:(tile,labels)=>{
    expect(labels).toEqual(['fidget spinner.']);
    widths.push(tile.width);
    if(tile.width===800)return [{box:{xmin:200,ymin:180,xmax:680,ymax:620}}];
    if(widths.length===2)return [{box:{xmin:430,ymin:167,xmax:479,ymax:210}}]; // cut edge
    if(widths.length===5)return [{box:{xmin:126,ymin:112,xmax:165,ymax:147}}];
    return [];
  },classify:()=>scores.shift()});
  expect(widths).toEqual([800,480,480,480,480]);
  expect(scores).toHaveLength(0);
  expect(hits).toEqual([{view:0,label:'fidget spinner',score:.84,box:[446/800,432/800,485/800,467/800]}]);
  const [l,t,r,b]=crops.at(-1);
  expect(l).toBeLessThan(446); expect(t).toBeLessThan(432);
  expect(r).toBeGreaterThan(485); expect(b).toBeGreaterThan(467);
  expect(r-l).toBe(b-t);
});

test('named close-ups never promote a previously rejected crop or run after a successful search',async()=>{
  const {run}=visionFixture(()=>empty,()=>{throw Error('Unexpected discovery')});
  const item={box:{xmin:100,ymin:100,xmax:152,ymax:152}};
  let detections=0, reviews=0;
  const detector=()=> ++detections<=2 ? [item] : [];
  const hits=await run({query:'badge',detector,classify:()=> ++reviews===1?rank('background',.9):rank('badge',.9)});
  expect(hits).toEqual([]);
  expect(reviews).toBe(1);
  detections=0;
  expect(await run({query:'badge',detector,classify:()=>rank('badge',.9)})).toHaveLength(1);
  expect(detections).toBe(1);
});

test('four room views get at most four extra detection passes with strict review and distinct view IDs',async()=>{
  const {run}=visionFixture(()=>empty,()=>{throw Error('Unexpected discovery')});
  const widths=[];
  let reviews=0;
  const hits=await run({query:'badge',images:Array.from({length:4},pngHeader),detector:tile=>{
    widths.push(tile.width);
    return tile.width===800?[]:[60,180,300].map(x=>({box:{xmin:x,ymin:80,xmax:x+40,ymax:120}}));
  },classify:()=>rank('badge',++reviews===6?.9:.59)});
  expect(widths).toEqual([800,800,800,800,480,480,480,480]);
  expect(reviews).toBe(8);
  expect(hits).toEqual([{view:2,label:'badge',score:.9,box:[340/800,240/800,380/800,280/800]}]);
});

test('square crops cannot smuggle a borderline, malformed or competing score through review', async () => {
  const proposal = { bboxes:[[290,100,370,330]], labels:['Thermometer'] };
  for (const result of [rank('thermometer',.59),rank('thermometer',NaN),rank('thermometer',.74,-.1),
    rank('thermometer',.65,.59),rank('background',.86)]) {
    const scores = [rank('thermometer',.48),result];
    const {run} = visionFixture(width=>width === 800 ? proposal : empty,()=>scores.shift());
    expect(await run()).toEqual([]);
  }
});

test('a conflicting, cropped fragment cannot win from a high score alone, but an independent full box can', async () => {
  const clipped = { label:'flagon', box:[320,200,430,270], clipped:true };
  const other = { label:'lantern', box:[290,200,400,270] };
  const intact = { label:'flagon', box:[290,200,430,270] };
  const classify = (_,labels) => {
    expect(labels).toContain('flagon');
    return rank('flagon',.92);
  };
  expect(await review(image(),[clipped,other],classify,0)).toEqual([]);
  expect(await review(image(),[clipped,other,intact],classify,0)).toHaveLength(1);
  expect(await review(image(),[clipped],classify,0)).toHaveLength(1);
});

test('extra crop checks stop at the time budget before a further inference call', async () => {
  const result = await review(image(), [{label:'funnel',box:[25,30,140,160]}], () => {
    throw Error('No work may start after the deadline');
  }, 0, {deadline:-1});
  expect(result).toEqual([]);
});
