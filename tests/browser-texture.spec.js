import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PlaneGeometry } from 'three';
import { advanced } from './fixture.js';
import { cutoutGLB } from '../src/scan-cutout-mesh.js';
import { textureDimensions } from '../src/browser-texture.js';
import { modelSize, processTiles, url } from '../scripts/vision/texture-pixels.mjs';
import { visionHome } from '../scripts/vision/ready.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

test('texture preflight respects image boundaries and rejects 16-bit, animated and oversized maps',()=>{
  const padded = Buffer.concat([Buffer.alloc(9),png,Buffer.alloc(3)]);
  expect(textureDimensions(padded.subarray(9,-3),'png')).toEqual({width:1,height:1,scale:2});
  for (const [offset, value] of [[16,8193],[20,0],[37,0x6163544c]]) {
    const invalid = Buffer.from(png);
    invalid.writeUInt32BE(value,offset);
    expect(()=>textureDimensions(invalid,'png')).toThrow();
  }
  const deep = Buffer.from(png);
  deep[24]=16;
  expect(()=>textureDimensions(deep,'png')).toThrow();
  expect(()=>textureDimensions(png,'jpeg')).toThrow();
});

test('mirrored and rotated EXIF textures fail even when their decoded dimensions do not change',()=>{
  // One primary-directory orientation entry, in both TIFF byte orders.
  for (const little of [true,false]) {
    const exif=Buffer.from(little ? '49492a0008000000010012010300010000000100000000000000'
      : '4d4d002a00000008000101120003000000010001000000000000','hex');
    // Only the metadata parser is exercised. No image decoder is invoked.
    const jpeg=()=>Buffer.concat([Buffer.from('ffd8ffe10022457869660000','hex'),exif,
      Buffer.from('ffc0000b080020004001011100ffda0008','hex')]);
    const tagged=()=>Buffer.concat([png.subarray(0,33),Buffer.from('0000001a65584966','hex'),
      exif,Buffer.alloc(4),png.subarray(33)]);
    expect(textureDimensions(jpeg(),'jpeg')).toMatchObject({width:64,height:32});
    expect(textureDimensions(tagged(),'png')).toMatchObject({width:1,height:1});
    for (const orientation of [2,3,4,5,6,7,8]) {
      exif[little?18:19]=orientation;
      expect(()=>textureDimensions(jpeg(),'jpeg')).toThrow(/orientation/);
      expect(()=>textureDimensions(tagged(),'png')).toThrow(/orientation/);
    }
    exif.fill(0xff,4,8); // Directory would escape the metadata segment.
    expect(()=>textureDimensions(jpeg(),'jpeg')).toThrow(/orientation/);
  }
});

test('touch guard bounds the output canvas before allocation while retaining an 8192 by 2048 atlas',()=>{
  function dimensions(width,height,touch=true) {
    const header=Buffer.from(png);
    header.writeUInt32BE(width,16);
    header.writeUInt32BE(height,20);
    return textureDimensions(header,'png',touch);
  }
  expect(dimensions(8192,2048)).toEqual({width:8192,height:2048,scale:1});
  expect(dimensions(2048,2048).scale).toBe(2);
  expect(()=>dimensions(8192,2049)).toThrow(/AGC Local or a desktop/);
  expect(()=>dimensions(2048,2049)).toThrow(/AGC Local or a desktop/);
  expect(dimensions(4096,4096,false).scale).toBe(2);
  expect(dimensions(8192,8192,false).scale).toBe(1);
});

// The second row of tiles must see original pixels in its halo even when
// the output and input use the same RGBA buffer on a large native-size map.
test('native texture tiles preserve transparency and read the original halo across both seams',async()=>{
  const width=217, height=213;
  const pixels=Uint8ClampedArray.from({length:width*height*4},(_,i)=>(i*17+Math.floor(i/4))%256);
  const original=pixels.slice();
  const ort={Tensor:class {
    constructor(type,data) { this.data=data; }
    dispose() {}
  }};
  const session={async run({input}) {
    // A prediction depending on pixels above and left of each tile's core.
    const data=new Float32Array(672*672);
    for (let y=0;y<208;y++) for(let x=0;x<208;x++)
      data[(3*(y+8)+1)*672+3*(x+8)+1]=input.data[(y+3)*224+x+3];
    return {output:{data,dispose(){}}};
  }};
  const reference=original.slice(), progress=[];
  await processTiles(ort,session,original,reference,width,height,1);
  await processTiles(ort,session,pixels,pixels,width,height,1,p=>progress.push(p));
  expect(progress).toEqual([208/height,1]);
  expect(pixels.some((v,i)=>v!==original[i])).toBe(true);
  expect(pixels.every((v,i)=>v===reference[i] && (i%4!==3 || v===original[i]))).toBe(true);
});

async function openEditor(page,baseURL,respond) {
  const log={model:[],other:[],downloads:[],runtime:[]};
  page.on('download',d=>log.downloads.push(d.suggestedFilename()));
  // Include requests issued by dedicated workers. Never use real remote hosts.
  await page.context().route('**/*',route=>{
    const request=route.request(), target=request.url();
    if (target===url) {
      log.model.push({method:request.method(),body:request.postData(),referrer:request.headers().referer});
      return respond(route,log.model.length);
    }
    if (new URL(target).origin!==new URL(baseURL).origin || request.method()!=='GET') {
      log.other.push(target);
      return route.abort();
    }
    if (target.endsWith('/api/vision/texture')) return route.fulfill({json:{available:false}});
    if (target.includes('/browser-vision/')) log.runtime.push(target);
    return route.continue();
  });
  const geometry=new PlaneGeometry(2,2).rotateX(-Math.PI/2);
  geometry.computeBoundingBox();
  const bytes=Buffer.from(await cutoutGLB(geometry,new Blob([png])).arrayBuffer());
  geometry.dispose();
  await page.goto('./');
  await page.setInputFiles('#fileInput',{name:'generated-item.glb',mimeType:'model/gltf-binary',buffer:bytes});
  await advanced(page,'scanPanel');
  await page.click('#enhanceOptionsButton');
  await page.click('#textureSave');
  await expect(page.locator('#textureInBrowser')).toBeVisible();
  expect(log.model).toEqual([]);
  return log;
}

const modelReply = body=>({headers:{'Access-Control-Allow-Origin':'*'},body});

test('tampered model never starts the texture runtime or exports a partly enhanced GLB',async({page,baseURL})=>{
  const log=await openEditor(page,baseURL,(route,n)=>route.fulfill(modelReply(Buffer.alloc(modelSize+Number(n>2)))));
  for (const reason of [/Could not verify/,/Unexpected texture model size/]) {
    await page.click('#textureInBrowser');
    await expect(page.locator('#textureStatus')).toHaveText(reason);
    await expect(page.locator('#textureSave')).toHaveText('Save AI texture copy');
    if (log.model.length===2) await page.click('#textureSave');
  }
  expect(log.model).toEqual(Array(4).fill({method:'GET',body:null,referrer:undefined}));
  expect(log.other).toEqual([]);
  expect(log.downloads).toEqual([]);
  expect(log.runtime).toEqual([]);
});

test('cancelling while fetching weights stops the worker and a new attempt remains usable',async({page,baseURL})=>{
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  const log=await openEditor(page,baseURL,async (route,n)=>{
    if (n===1) await wait;
    await route.fulfill(modelReply(Buffer.alloc(modelSize)));
  });
  try {
    await page.click('#textureInBrowser');
    await expect.poll(()=>log.model.length).toBe(1);
    await expect(page.locator('#textureSave')).toHaveText('Cancel texture copy');
    await page.click('#textureSave');
    await expect(page.locator('#textureStatus')).toBeEmpty();
    await expect(page.locator('#textureSave')).toHaveText('Save AI texture copy');
  } finally { release(); }
  await page.click('#textureSave');
  await page.click('#textureInBrowser');
  await expect(page.locator('#textureStatus')).toHaveText(/Could not verify/);
  expect(log.model).toHaveLength(3);
  expect(log.other).toEqual([]);
  expect(log.downloads).toEqual([]);
});

test('installed ESPCN weights can produce a separate browser GLB offline',async({page,baseURL})=>{
  test.skip(process.env.AGC_TEST_TEXTURE!=='1','Requires the optional cached ESPCN model.');
  const weights=await readFile(join(visionHome(),'super-resolution-10.onnx'));
  // Simulate stale cache bytes followed by a verified network response.
  const log=await openEditor(page,baseURL,(route,n)=>route.fulfill(modelReply(n===1?Buffer.alloc(modelSize):weights)));
  const [download]=await Promise.all([
    page.waitForEvent('download'),
    page.click('#textureInBrowser'),
    expect(page.locator('#textureStatus')).toHaveText(/Copy ready/),
  ]);
  expect(download.suggestedFilename()).toBe('generated-item-enhanced.glb');
  const glb=await readFile(await download.path());
  const offset=20+glb.readUInt32LE(12);
  const doc=JSON.parse(glb.subarray(20,offset));
  const image=i=>{
    const view=doc.bufferViews[doc.images[i].bufferView];
    const begin=offset+8+view.byteOffset;
    return glb.subarray(begin,begin+view.byteLength);
  };
  expect(image(0)).toEqual(png);
  expect(textureDimensions(image(1),'png')).toMatchObject({width:2,height:2});
  expect(doc.materials[0].pbrMetallicRoughness.baseColorTexture.index).toBe(1);
  expect(log.other).toEqual([]);
  expect(log.model).toHaveLength(2);
  expect(log.runtime.some(p=>p.endsWith('.wasm'))).toBe(true);
});
