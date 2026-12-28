import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three';
import { encodeItemGLB } from '../src/item-glb.js';
import { itemText } from '../src/item-model.js';
import { MAX_PROJECT_BYTES, parseProject, projectForStorage } from '../src/project.js';
import { archivePlayableGame, MAX_EMBEDDED_SCAN_BYTES, PLAYABLE_TEMPLATE_MARKER, readPlayableData } from '../src/playable-export.js';

async function model(width,segments=1) {
  const mesh=new Mesh(new BoxGeometry(width,1,1,segments,segments,segments).toNonIndexed(),new MeshStandardMaterial());
  return itemText(await encodeItemGLB(mesh));
}

async function scene(...models) {
  const base=JSON.parse(await readFile(new URL('../public/examples/production-game.agc',import.meta.url)));
  const scenery=models.map((glb,i)=>({kind:'item',glb,id:'copy-'+i,label:'Beacon',
    position:[i,0,0],yaw:i/10,scale:1}));
  return {...base,version:16,scenery};
}
const read=p=>parseProject(JSON.stringify(p));

test('old inline copies stay editable and only identical bytes share a model',async()=>{
  const a=await model(.5), b=await model(.6);
  const unique=await scene(a,b);
  expect(projectForStorage(unique)).toBe(unique);
  const original=await scene(a,b,a);
  original.scenery[2].label='Other label';
  const live=read(original);
  const packed=projectForStorage(live);
  expect(packed.version).toBe(17);
  expect(packed.itemModels).toEqual([a,b]);
  expect(packed.scenery.map(o=>o.modelIndex)).toEqual([0,1,0]);
  expect(live.scenery).toEqual(original.scenery);
  const reopened=read(packed);
  expect(reopened.scenery).toEqual(original.scenery);
  expect(projectForStorage(reopened)).toEqual(packed);
  reopened.scenery[2].position[0]=44;
  expect(reopened.scenery[0].position[0]).toBe(0);
  reopened.scenery.shift();
  expect(projectForStorage(reopened).version).toBe(16);
});

test('reject dangling, redundant or ambiguous references and validate every placement',async()=>{
  const a=await model(.5), b=await model(.6);
  const p=projectForStorage(await scene(a,a,b));
  const row=p.scenery[0];
  for(const modelIndex of [undefined,null,false,'0',-1,.5,2,1000])
    expect(()=>read({...p,scenery:[{...row,modelIndex},...p.scenery.slice(1)]})).toThrow(/shared item reference/);
  for(const itemModels of [undefined,{},[],[a,a],[a,null],[a,'AAAA'],[a,a+' ']])
    expect(()=>read({...p,itemModels})).toThrow();
  for(const extra of [{glb:a},{id:p.scenery[1].id},{yaw:77},{scale:3},{position:[0,0]},{other:true}])
    expect(()=>read({...p,scenery:[{...row,...extra},...p.scenery.slice(1)]})).toThrow();
  expect(()=>read({...p,scenery:p.scenery.map(o=>({...o,modelIndex:0}))})).toThrow(/unused/);
  expect(()=>read({...p,scenery:[row,p.scenery[2]]})).toThrow(/table/);
  expect(()=>read({...p,version:16})).toThrow();
});

test('the compact file must fit the unchanged byte budget and placement limit',async()=>{
  const a=await model(.5,12);
  const live=await scene(...Array(25).fill(a));
  expect(JSON.stringify(live).length).toBeGreaterThan(MAX_PROJECT_BYTES);
  expect(()=>read(live)).toThrow(/2 MB/);
  const p=projectForStorage(live);
  expect(JSON.stringify(p).length).toBeLessThan(MAX_PROJECT_BYTES);
  expect(read(p).scenery).toEqual(live.scenery);
  expect(()=>read({...p,extra:'ü'.repeat(MAX_PROJECT_BYTES/2)})).toThrow(/2 MB/);
  const over=projectForStorage(await scene(...Array(49).fill(a)));
  expect(()=>read(over)).toThrow();
});

test('a separate large scan keeps its shared model table in the offline player',async()=>{
  const glb=await model(.7), project=await scene(glb,glb);
  const source=project.objects.find(o=>o.kind==='model').source;
  const scan=new Uint8Array(MAX_EMBEDDED_SCAN_BYTES+1);
  source.byteLength=scan.length;
  source.sha256=createHash('sha256').update(scan).digest('hex');
  const packed=projectForStorage(project);
  const open='<script type="application/json" id="agcOfflineGame">', close='</script>';
  const zip=await archivePlayableGame(open+PLAYABLE_TEMPLATE_MARKER+close,JSON.stringify(packed),scan);
  const head=Buffer.from(await zip.slice(0,30).arrayBuffer());
  const offset=30+head.readUInt16LE(26)+head.readUInt16LE(28);
  const text=await zip.slice(offset,offset+head.readUInt32LE(18)).text();
  const files=readPlayableData(text.slice(open.length,-close.length),MAX_PROJECT_BYTES);
  expect(files.externalScan).toBe('scan.glb');
  const settings=new TextDecoder().decode(files.project);
  expect(JSON.parse(settings).itemModels).toEqual([glb]);
  expect(parseProject(settings).scenery).toEqual(project.scenery);
});
