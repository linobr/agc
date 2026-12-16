import { expect, test } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Quaternion } from 'three';
import { selectSurface, surfaceGeometry } from '../src/scan-cutout-mesh.js';
import { assets, readSegmentationAsset } from '../scripts/segmentation/assets.mjs';

test('object selection refuses missing or contaminated model files and ignores arbitrary paths', async () => {
  const saved = process.env.AGC_VISION_HOME;
  const path = await mkdtemp(join(tmpdir(), 'agc-cutout-'));
  try {
    process.env.AGC_VISION_HOME = path;
    await mkdir(join(path, 'segmentation'));
    const name = 'vision_bundle.mjs';
    const [,size] = assets.get(name);
    expect(await readSegmentationAsset(name)).toBeNull();
    await writeFile(join(path, 'segmentation', name), Buffer.alloc(size, 32));
    expect(await readSegmentationAsset(name)).toBeNull();
    expect(await readSegmentationAsset('../vision_bundle.mjs')).toBeNull();
    expect(await readSegmentationAsset('vision_bundle.mjs?source')).toBeNull();
  } finally {
    if (saved === undefined) delete process.env.AGC_VISION_HOME;
    else process.env.AGC_VISION_HOME = saved;
    await rm(path, { recursive:true, force:true });
  }
});

test('only the connected, visible surface survives and ambiguous or clipped masks fail closed', () => {
  const width = 120;
  const labels = new Uint8Array(width ** 2);
  const depth = new Float32Array(labels.length).fill(.5);
  for (let y=32; y<90; y++) {
    labels.fill(1, y * width + 24, y * width + 96);
    labels.fill(1, y * width + 102, y * width + 116); // separate object
    depth.fill(.6, y * width + 24, y * width + 38); // hidden shelf
  }
  const mask = selectSurface(labels, depth, width);
  expect(mask[width * 60 + 60]).toBe(1);
  expect(mask[width * 60 + 30]).toBe(0);
  expect(mask[width * 60 + 103]).toBe(0);
  const geometry = surfaceGeometry(mask, depth, width, 1.2, new Quaternion());
  expect(geometry.boundingBox.max.x).toBeCloseTo(.27);
  expect(geometry.boundingBox.min.z).toBeCloseTo(0);
  expect(geometry.attributes.normal.getZ(0)).toBeCloseTo(1);
  geometry.dispose();
  depth[width * 60 + 60] = 1;
  expect(() => selectSurface(labels, depth, width)).toThrow(/separate/);
  depth.fill(.5);
  labels.fill(1, width * 60, width * 60 + 30);
  expect(() => selectSurface(labels, depth, width)).toThrow(/separate/);
  labels.fill(0);
  expect(() => selectSurface(labels, depth, width)).toThrow(/separate/);
  expect(() => selectSurface(labels, depth, 25)).toThrow(/separate/);
});

test('cutout GLB keeps real scale, uses only the reviewed PNG and leaves the scan unchanged', async ({ page }) => {
  let loads = 0;
  // Offline fixture replaces the model only. The real renderer, depth sampling,
  // texture masking and GLB writer run in the browser without an installation.
  await page.route('**/vision/segmentation/vision_bundle.mjs', route => {
    loads++;
    return route.fulfill({ contentType:'application/javascript', body: `
      export const FilesetResolver = { forVisionTasks: () => ({}) };
      export const InteractiveSegmenter = { createFromOptions: () => ({
        segment(canvas, { keypoint }) {
          const w=canvas.width, h=canvas.height, a=new Uint8Array(w*h);
          for(let y=0;y<h;y++) for(let x=0;x<w;x++)
            if(Math.abs(x-w*keypoint.x)<120 && Math.abs(y-h*keypoint.y)<120) a[y*w+x]=1;
          return { categoryMask:{ width:w,height:h,getAsUint8Array:()=>a }, close(){a.fill(0)} };
        }, close(){}
      }) };
    ` });
  });
  await page.goto('./');
  const r = await page.evaluate(async () => {
    const { THREE:T } = window.agcDebug;
    const { extractScanItem } = await import('./src/scan-cutout.js');
    const { readLocalGlb } = await import('./src/glb.js');
    const root = new T.Group();
    const item = new T.Mesh(new T.BoxGeometry(1, .1, 1), new T.MeshStandardMaterial({color:0xf5b32a}));
    const desk = new T.Mesh(new T.BoxGeometry(2, .1, 2), new T.MeshStandardMaterial({color:0x242521}));
    item.position.y=.05;
    desk.position.y=-.05;
    root.add(desk,item);
    root.scale.setScalar(20);
    root.position.set(4,5,7);
    root.rotation.x = Math.PI/2;
    const args = { root, point:item.localToWorld(new T.Vector3(0,.05,0)), diameter:20,
      normal:new T.Vector3(0,0,1), unitsPerMeter:20 };
    const cancelled = await extractScanItem({...args,signal:AbortSignal.abort()}).catch(e=>e.name);
    const { preview, blob, triangles } = await extractScanItem(args);
    const data = await blob.arrayBuffer();
    const json = readLocalGlb(data);
    const image = json.bufferViews[json.images[0].bufferView];
    const offset = 28 + new DataView(data).getUint32(12, true) + image.byteOffset;
    const texture = new Uint8Array(data,offset,image.byteLength);
    const bytes = new Uint8Array(await preview.arrayBuffer());
    const bitmap = await createImageBitmap(preview);
    const canvas=document.createElement('canvas');
    canvas.width=bitmap.width;canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0); bitmap.close();
    return { cancelled, triangles, scale:json.accessors[0].max, textureCount:json.images.length,
      same:bytes.length===texture.length && bytes.every((v,i)=>v===texture[i]),
      corner:[...ctx.getImageData(0,0,1,1).data], center:[...ctx.getImageData(256,256,1,1).data],
      untouched:item.parent===root && root.children.length===2 && item.material.isMeshStandardMaterial };
  });
  expect(loads).toBe(1);
  expect(r.cancelled).toBe('AbortError');
  expect(r.untouched).toBe(true);
  expect(r.textureCount).toBe(1);
  expect(r.same).toBe(true);
  expect(r.corner).toEqual([0,0,0,0]);
  expect(r.center[0]).toBeGreaterThan(230);
  expect(r.center[3]).toBe(255);
  expect(r.triangles).toBeGreaterThan(1000);
  expect(r.triangles).toBeLessThan(60000);
  expect(r.scale[0]).toBeCloseTo(.41,1);
  expect(r.scale[1]).toBeCloseTo(.41,1);
  expect(r.scale[2]).toBeCloseTo(0,3);
});
