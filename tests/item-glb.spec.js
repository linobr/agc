import { readFile } from 'node:fs/promises';
import { parseProject, projectForStorage } from '../src/project.js';
import { expect, test } from '@playwright/test';
import { BoxGeometry, DoubleSide, Mesh, MeshStandardMaterial } from 'three';
import { encodeItemGLB, validateItemGLB, MAX_ITEM_BYTES } from '../src/item-glb.js';

test('item files preserve the bearing origin and reject hidden nodes, URIs, oversized data and invalid attributes', async () => {
  const mesh = new Mesh(new BoxGeometry(.1,.01,.05).toNonIndexed(),
    new MeshStandardMaterial({side:DoubleSide,roughness:.4,metalness:.25}));
  mesh.geometry.translate(.012,0,0);
  mesh.position.set(12,3,4);
  mesh.name = 'redacted';
  const bytes = await encodeItemGLB(mesh);
  const json = validateItemGLB(bytes);
  expect(json.nodes).toEqual([{mesh:0}]);
  expect(json.accessors[0].min[0]).toBeCloseTo(-.038);
  expect(json.accessors[0].max[0]).toBeCloseTo(.062);
  expect(json.materials[0]).toMatchObject({doubleSided:true,pbrMetallicRoughness:{roughnessFactor:.4,metallicFactor:.25}});
  expect(new TextDecoder().decode(bytes)).not.toContain(mesh.name);

  for (const mode of ['generated','aligned']) {
    mesh.userData.underside = {mode, capture:'redacted'};
    const labelled = validateItemGLB(await encodeItemGLB(mesh));
    expect(labelled.nodes).toEqual([{mesh:0,name:'Item with '+mode+' underside'}]);
    expect(JSON.stringify(labelled)).not.toContain('redacted');
  }

  const n = new DataView(bytes.buffer).getUint32(12,true);
  for (const change of [
    j => j.nodes.push({name:'unrelated'}),
    j => j.nodes[0].name='unrelated',
    j => j.meshes[0].extras={note:'other data'},
    j => j.accessors[0].count=1e9,
    j => j.buffers[0].uri='data:application/octet-stream;base64,AQ==',
    j => j.images=[{uri:'https://invalid.example/map.png'}],
    j => j.extensionsUsed=['unknown'],
  ]) {
    const doc = structuredClone(json);
    change(doc);
    const text = JSON.stringify(doc);
    const head = new TextEncoder().encode(text.padEnd(Math.ceil(text.length/4)*4));
    const altered = new Uint8Array(bytes.length-n+head.length);
    altered.set(bytes.subarray(0,20));
    altered.set(head,20);
    altered.set(bytes.subarray(20+n),20+head.length);
    const view = new DataView(altered.buffer);
    view.setUint32(8,altered.length,true);
    view.setUint32(12,head.length,true);
    expect(()=>validateItemGLB(altered)).toThrow();
  }
  new DataView(bytes.buffer).setFloat32(28+n,NaN,true);
  expect(()=>validateItemGLB(bytes.buffer)).toThrow();
  expect(()=>validateItemGLB(new Uint8Array(MAX_ITEM_BYTES+1))).toThrow();
});

// A single UV triangle occupies half a square. Cropping only its rectangular
// bounding box would leak magenta from the other half into a public file.
test('item colour is embedded only inside selected UV triangles and materials',async({page})=>{
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.protocol === "blob:") return route.continue();
    if (url.origin !== 'https://item.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType:'text/html',
      body:'<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>'});
    const paths = {
      '/three.module.js':'node_modules/three/build/three.module.js',
      '/three.core.js':'node_modules/three/build/three.core.js',
      '/item-glb.js':'src/item-glb.js',
      '/glb.js':'src/glb.js',
    };
    const path = paths[url.pathname];
    return path ? route.fulfill({path,contentType:'text/javascript'}) : route.abort();
  });
  await page.goto('https://item.invalid/');
  const result = await page.evaluate(async()=>{
    const T = await import('three');
    const {encodeItemGLB,validateItemGLB} = await import('/item-glb.js');
    const canvas = document.createElement('canvas');
    canvas.width=canvas.height=64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle='#ff00ff';ctx.fillRect(0,0,64,64);
    ctx.fillStyle='#268acd';
    for (let y=0;y<32;y++) ctx.fillRect(8,8+y,32-y,1);
    const map = new T.CanvasTexture(canvas);
    map.flipY=false;
    map.offset.set(.125,.125);
    map.repeat.set(.5,.5);
    const g = new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute([
      0,0,0, .1,0,0, 0,0,.1, 0,0,0, 0,0,.1, 0,.1,0, 4,0,0, 4,1,0, 4,0,1,
    ],3));
    g.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,0,1,0,0,1,0,0,1,1,1,1,1,1,1],2));
    g.addGroup(0,3,0); g.addGroup(3,3,1); g.addGroup(6,3,2);
    g.setDrawRange(0,6);
    const mesh = new T.Mesh(g,[
      new T.MeshStandardMaterial({map}), new T.MeshStandardMaterial({color:0x00ff00}),
      new T.MeshStandardMaterial({color:0xff00ff}),
    ]);
    const bytes = await encodeItemGLB(mesh), json = validateItemGLB(bytes);
    const view = json.bufferViews[json.images[0].bufferView];
    const start = 28+new DataView(bytes.buffer).getUint32(12,true)+view.byteOffset;
    const url = URL.createObjectURL(new Blob([bytes.subarray(start,start+view.byteLength)],{type:'image/png'}));
    const img = new Image();
    img.src=url;
    await img.decode();
    URL.revokeObjectURL(url);
    const preview = document.createElement('canvas');
    preview.width=img.width;preview.height=img.height;
    const out=preview.getContext('2d');
    out.drawImage(img,0,0);
    const data = out.getImageData(0,0,img.width,img.height).data;
    let blue=0, magenta=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i]===38 && data[i+2]===205) blue++;
      if(data[i]===255 && data[i+2]===255) magenta++;
    }
    const glb=btoa(String.fromCharCode(...bytes));
    bytes[start+view.byteLength-1] ^= 1;
    let rejected=false;
    try { validateItemGLB(bytes); } catch { rejected=true; }
    return {glb,width:img.width,height:img.height,blue,magenta,rejected,
      corner:[...data.slice(-4)],source:[...ctx.getImageData(31,31,1,1).data],
      materials:json.materials.length,images:json.images.length,
      originalUV:g.getAttribute('uv').getX(1),untouched:map.matrix.equals(new T.Matrix3())};
  });
  expect(result).toMatchObject({width:32,height:32,magenta:0,rejected:true,
    corner:[0,0,0,0],source:[255,0,255,255],materials:2,images:1,originalUV:1,untouched:true});
  expect(result.blue).toBeGreaterThan(500);

  // Sharing the GLB never discounts the per-placement texture budget.
  const base=JSON.parse(await readFile(new URL('../public/examples/production-game.agc',import.meta.url)));
  const settings=n=>JSON.stringify(projectForStorage({...base,version:16,
    scenery:Array.from({length:n},(_,i)=>({kind:'item',glb:result.glb,label:'Blue',id:'tile-'+i,
      position:[i,0,0],yaw:0,scale:1}))}));
  expect(JSON.parse(settings(16)).itemModels).toEqual([result.glb]);
  expect(parseProject(settings(16)).scenery).toHaveLength(16);
  expect(()=>parseProject(settings(17))).toThrow(/too many embedded item textures/);
});

test('reject excessive triangle and material counts before reading any texture',async()=>{
  const g=new BoxGeometry(.1,.02,.1).toNonIndexed();
  const m=new MeshStandardMaterial();
  const mesh=new Mesh(g,m);
  const positions=g.attributes.position;
  // A real position buffer just above the triangle budget. Other
  // attributes are intentionally small and must not be accessed.
  const large=new positions.constructor(new Float32Array(40001*9),3);
  g.setAttribute('position',large);
  await expect(encodeItemGLB(mesh)).rejects.toThrow(/40,000 triangles/);
  g.setAttribute('position',positions);
  mesh.material=Array.from({length:17},()=>m.clone());
  g.clearGroups();
  mesh.material.forEach((_,i)=>g.addGroup(0,3,i));
  await expect(encodeItemGLB(mesh)).rejects.toThrow(/16 materials/);
  for (const mat of mesh.material) mat.dispose();
  m.dispose();
  g.dispose();
});
