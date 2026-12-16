import { test, expect } from '@playwright/test';
import { Mesh, MeshBasicMaterial, DoubleSide, PlaneGeometry, OrthographicCamera } from 'three';
import { scanFile } from './fixture.js';
import { scanCommand } from '../src/scan-actions.js';
import { matchViews } from '../src/scan-views.js';
import { decodeViews, visionPath } from '../scripts/scan-vision.mjs';

const flat = () => scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12],[0,1,2,0,2,3]);
const hit = { label:'toy train', score:.87, view:0, box:[.26,.24,.36,.34] };
const state = page => page.evaluate(() => ({
  start:window.agcDebug.walk.data.spawn.toArray(),
  objects:window.agcDebug.gameplay.editor.definitions.map(o=>[o.type,o.name]),
}));

test('scan commands accept arbitrary item names, keep unrelated edits and questions out',()=>{
  expect(scanCommand('Turn the toy train in my scan into a jump challenge.')).toEqual({query:'toy train',action:'challenge'});
  expect(scanCommand('Find the wooden duck in my scan')).toMatchObject({query:'wooden duck'});
  expect(scanCommand('Scan verbessern')).toEqual({enhance:true});
  expect(scanCommand('Find items in my scan')).toEqual({query:''});
  for(const text of ['Find a toy in my scan and add a goal','Find the rock and chair in my scan',
    'Find the toy in my scan?', 'Add an island', 'Enhance my scan and reset']) expect(scanCommand(text)).toBeFalsy();
});

test('one vote per view and per location, invalid geometry and names rejected',()=>{
  const mesh = new Mesh(new PlaneGeometry(2,2),new MeshBasicMaterial({side:DoubleSide}));
  const camera = new OrthographicCamera(-1,1,1,-1,.01,10);
  camera.position.z=2;camera.updateMatrixWorld();
  const results = matchViews(mesh,[{camera},{camera}], [hit,hit,{...hit,view:1},
    {...hit,view:1,box:[.71,.71,.8,.8]},{...hit,score:20},{...hit,box:[.2,-1,.4,.6]},
    {...hit,view:6},{...hit,label:'  '},{...hit,box:[0,0,0,0]}]);
  expect(results.map(r=>r.count)).toEqual([2,1]);
  expect(results[0].point.z).toBeCloseTo(0);
  mesh.geometry.dispose();mesh.material.dispose();
});

test('vision API requires same origin and strictly bounded views',async({page,request,baseURL})=>{
  const path='/agc/api/vision', origin=new URL(baseURL).origin;
  expect(visionPath(path)).toBe(true);
  expect(visionPath(path+'/extra')).toBe(false);
  expect((await request.get(path)).status()).toBe(403);
  expect((await request.post(path,{headers:{origin:'https://other.example'},data:{}})).status()).toBe(403);
  expect((await request.post(path,{headers:{origin},data:{query:'x',images:['scan.glb']}})).status()).toBe(400);
  const texture=path+'/texture';
  expect((await request.get(texture,{headers:{origin:'https://other.example'}})).status()).toBe(403);
  expect((await request.post(texture,{headers:{origin},data:{file:'scan.glb'}})).status()).toBe(415);
  expect((await request.post(texture,{headers:{origin,'content-type':'image/jpeg'},data:Buffer.alloc(64)})).status()).toBe(400);
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=800;return c.toDataURL().split(',')[1];});
  expect(decodeViews({query:'',images:[image]}).images[0].length).toBeGreaterThan(45);
  expect(decodeViews({query:'',images:Array(4).fill(image)}).images).toHaveLength(4);
  for (const patch of [{query:'x'.repeat(81)},{images:[]},{images:Array(5).fill(image)},{url:'file:///a'},{query:'<invalid>'}])
    expect(decodeViews({query:'',images:[image],...patch})).toBeNull();
});

async function open(page, ready=true) {
  const sent=[];
  await page.route('**/agc/api/vision',async route=>{
    if(route.request().method()==='GET') return route.fulfill({json:{available:ready}});
    const data=route.request().postDataJSON();
    sent.push({query:data.query,count:data.images.length,fields:Object.keys(data).sort()});
    return route.fulfill({json:{results:data.query==='missing'?[]:[hit]}});
  });
  await page.goto('./');
  await page.setInputFiles('#fileInput',flat());
  await expect(page.locator('#openScanItems')).toBeVisible();
  return sent;
}

test('a suggested item can generate a playable challenge with a reversible start',async({page})=>{
  const sent=await open(page), before=await state(page);
  await page.fill('#gamePrompt','Turn the toy train in my scan into a jump challenge');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#itemAction')).toHaveValue('challenge');
  await page.click('#itemPreview');
  await expect(page.locator('#promptStatus')).toContainText('return goal');
  expect(await state(page)).toEqual(before);
  await page.click('#applyPrompt');
  const after=await state(page);
  expect(after.start).not.toEqual(before.start);
  expect(after.objects.map(o=>o[0])).toEqual(['launchpad','collectible','goal']);
  await page.click('#undoPrompt');
  expect(await state(page)).toEqual(before);
  await page.click('#redoPrompt');
  expect(await state(page)).toEqual(after);
  expect(sent).toEqual([{query:'toy train',count:3,fields:['images','query']}]);
});

test('search, no match, current view and manual correction never apply on their own',async({page})=>{
  const sent=await open(page);
  await page.click('#openScanItems');
  await page.click('#itemFind');
  await expect(page.locator('#itemName')).toHaveValue('toy train');
  await page.fill('#itemQuery','missing');
  await page.click('#itemFind');
  await expect(page.locator('#itemStatus')).toContainText('No clear match');
  await expect(page.locator('#itemPreview')).toBeHidden();
  await page.click('#itemViews button:last-child');
  await page.click('#itemFind');
  await expect(page.locator('#itemStatus')).toContainText('No clear match');
  await page.keyboard.press('Escape');
  await expect(page.locator('#scanItemsDialog')).toBeHidden();
  expect(sent.map(s=>s.count)).toEqual([3,3,1]);
  expect((await state(page)).objects).toEqual([]);
});

test('manual item actions on a small screen work without models and preserve the chat draft',async({page})=>{
  await page.setViewportSize({width:375,height:700});
  const sent=await open(page,false);
  await page.fill('#gamePrompt','keep my idea');
  await page.click('#openScanItems');
  await expect(page.locator('#itemsSetup')).toBeVisible();
  await expect(page.locator('#itemFind')).toBeHidden();
  await page.locator('#itemImage').click({position:{x:56,y:60}});
  await page.fill('#itemName','Pet rock');
  await page.selectOption('#itemAction','checkpoint');
  await expect(page.locator('#itemExtract')).toBeHidden();
  expect(await page.locator('#scanItemsDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1)).toBe(true);
  await page.click('#itemPreview');
  await page.click('#applyPrompt');
  expect((await state(page)).objects).toEqual([['checkpoint','Pet rock 1']]);
  await expect(page.locator('#gamePrompt')).toHaveValue('keep my idea');
  expect(sent).toEqual([]);
});

test('a mixed decoration and scanned action stay together through review and undo',async({page})=>{
  await open(page);
  await page.fill('#gamePrompt','Add a lighthouse and make the toy train launch me up');
  await page.click('#previewPrompt');
  await expect(page.locator('#itemAction')).toBeDisabled();
  await page.click('#itemPreview');
  await page.click('#applyPrompt');
  expect((await state(page)).objects[0][0]).toBe('launchpad');
  expect(await page.evaluate(()=>window.agcDebug.scenery.items.length)).toBe(1);
  await page.click('#undoPrompt');
  expect((await state(page)).objects.length).toBe(0);
  expect(await page.evaluate(()=>window.agcDebug.scenery.items.length)).toBe(0);
});

test('a cancelled local search cannot mark a later scan session',async({page})=>{
  await open(page);
  let finish;
  const wait = new Promise(resolve=>{ finish=resolve; });
  await page.route('**/agc/api/vision',async route=>{
    if (route.request().method()==='GET') return route.fallback();
    await wait;
    await route.fulfill({json:{results:[hit]}}).catch(()=>{});
  });
  try {
    await page.click('#openScanItems');
    await page.click('#itemFind');
    await expect(page.locator('#itemStatus')).toContainText('Looking for');
    await page.click('#itemsClose');
    await page.click('#openScanItems');
    await expect(page.locator('#itemFind')).toBeEnabled();
  } finally { finish(); }
  await expect(page.locator('#itemBox')).toBeHidden();
  expect((await state(page)).objects.length).toBe(0);
});

test('enhance from chat uses the local scan panel and leaves the game alone',async({page})=>{
  const sent=await open(page,false);
  const before=await state(page);
  await page.fill('#gamePrompt','Enhance my scan');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#enhanceCompare')).toBeVisible();
  await page.click('#enhanceOptionsButton');
  await page.route('**/agc/api/vision/texture',route=>route.fulfill({json:{available:false}}));
  await page.click('#textureSave');
  await expect(page.locator('#textureStatus')).toContainText('Set up scan AI');
  expect(await state(page)).toEqual(before);
  expect(sent).toEqual([]);
});
