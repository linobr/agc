import { test, expect } from '@playwright/test';
import { Group, Mesh, MeshBasicMaterial, DoubleSide, PlaneGeometry, OrthographicCamera, RingGeometry, SphereGeometry } from 'three';
import { scanFile } from './fixture.js';
import { scanCommand } from '../src/scan-actions.js';
import { locate, matchViews } from '../src/scan-views.js';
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

test('a hollow item stays on its rim above the tabletop, even across opposite views',()=>{
  const root = new Group(), material = new MeshBasicMaterial();
  const table = new Mesh(new PlaneGeometry(2,2), material);
  const ring = new Mesh(new RingGeometry(.13,.4,48),material);
  ring.position.z=.08;
  root.add(table,ring);
  root.updateMatrixWorld(true);
  const views = [0,Math.PI].map(angle=>{
    const camera = new OrthographicCamera(-1,1,1,-1,.01,10);
    camera.position.z=2; camera.rotation.z=angle; camera.updateMatrixWorld();
    return {camera};
  });
  const item={...hit,box:[.3,.3,.7,.7]};
  expect(locate(root,views[0],item.box).point.z).toBeCloseTo(0);
  const picks=matchViews(root,views,[item,{...item,view:1}]);
  expect(picks).toHaveLength(1);
  const pick=picks[0];
  expect(pick.count).toBe(2);
  expect(pick.point.z).toBeCloseTo(.08);
  const pixel=pick.point.clone().project(views[pick.view].camera);
  expect(pick.anchor[0]).toBeCloseTo((pixel.x+1)/2);
  expect(pick.anchor[1]).toBeCloseTo((1-pixel.y)/2);
  table.visible=false;
  expect(locate(root,views[0],item.box)).toBeUndefined();
  expect(matchViews(root,views,[item])[0].point.z).toBeCloseTo(.08);
  table.geometry.dispose(); ring.geometry.dispose(); material.dispose();
});

test('a single neighbouring surface cannot steal a mark or create a hit in empty space',()=>{
  const root=new Group(), material=new MeshBasicMaterial();
  const patch=new Mesh(new PlaneGeometry(.06,.06),material);
  patch.position.set(.19,0,.6);
  const camera = new OrthographicCamera(-1,1,1,-1,.01,10);
  camera.position.z=2; camera.updateMatrixWorld();
  const run=()=>{root.updateMatrixWorld(true);return matchViews(root,[{camera}],[{...hit,box:[.3,.3,.7,.7]}]);};
  root.add(patch);
  expect(run()).toEqual([]);
  const sphere=new Mesh(new SphereGeometry(.4,32,16),material);
  root.add(sphere);
  const [pick]=run();
  expect(pick.anchor).toBeUndefined();
  expect(pick.point.z).toBeCloseTo(.4);
  patch.geometry.dispose(); sphere.geometry.dispose(); material.dispose();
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

test('scanned items can be described by their surroundings without redirecting unrelated edits',()=>{
  expect(scanCommand('Use the scanned guitar as a checkpoint')).toEqual({query:'guitar',action:'checkpoint'});
  expect(scanCommand('Turn the blue toy on the shelf into a collectible')).toEqual({query:'blue toy',action:'collectible'});
  expect(scanCommand('Mach aus dem Fidget Spinner auf dem Tisch ein Sprungfeld')).toEqual({query:'fidget spinner',action:'launchpad'});
  expect(scanCommand('Turn all items in my scan into collectibles')).toEqual({query:'',action:'collectible',all:true});
  expect(scanCommand('Use all toy trains in the scan as collectibles')).toEqual({query:'toy trains',action:'collectible',all:true});
  for (const text of ['Make the house a checkpoint','Use the island as a jump pad',
    'Turn the toy and lamp in my scan into a collectible','Make the scanned lamp a checkpoint?'])
    expect(scanCommand(text)).toBeFalsy();
});

test('batch suggestions use one reversible proposal, including when a location is blocked',async({page})=>{
  await open(page);
  const hits=[hit,{...hit,box:[.65,.68,.75,.78]}, {...hit,label:'train roof'}];
  await page.route('**/agc/api/vision',route=>route.request().method()==='GET' ? route.fallback() :
    route.fulfill({json:{results:hits}}));
  const before=await state(page);
  await page.fill('#gamePrompt','Turn all items in my scan into collectibles and make it night');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#itemBatch')).toBeChecked();
  await expect(page.locator('#itemName')).toBeDisabled();
  await expect(page.locator('#itemResults button')).toHaveCount(3);
  await page.click('#itemPreview');
  await expect(page.locator('#promptStatus')).toContainText('Skipped');
  await expect(page.locator('#promptStatus')).toContainText('moonlight');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  expect(await state(page)).toEqual(before);
  await page.click('#applyPrompt');
  expect((await state(page)).objects).toEqual([['collectible','Toy train 1'],['collectible','Toy train 2']]);
  await page.click('#undoPrompt');
  expect(await state(page)).toEqual(before);
});

test('auto discovery is opt-in and reuses only the current import in this page',async({page})=>{
  const sent=await open(page);
  await page.click('#openScanItems');
  await expect(page.locator('#itemAuto')).not.toBeChecked();
  await page.check('#itemAuto');
  await page.click('#itemsClose');
  expect(sent).toEqual([]);
  page.on('dialog',d=>d.accept());
  await page.setInputFiles('#fileInput',flat());
  await expect(page.locator('#scanItemsLabel')).toHaveText('Scan items · 1');
  await page.click('#openScanItems');
  await expect(page.locator('#itemName')).toHaveValue('toy train');
  await page.uncheck('#itemAuto');
  await page.click('#itemsClose');
  await page.setInputFiles('#fileInput',flat());
  await expect(page.locator('#scanItemsLabel')).toHaveText('Scan items');
  await page.click('#openScanItems');
  await expect(page.locator('#itemFind')).toBeEnabled();
  await expect(page.locator('#itemBox')).toBeHidden();
  expect(sent).toEqual([{query:'',count:3,fields:['images','query']}]);
});

test('browser setup is separate from manual use and cancellable without losing the selection',async({page,context})=>{
  const sent=await open(page,false);
  const requests=[];
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  await context.route('https://huggingface.co/**',async route=>{
    requests.push([route.request().method(),route.request().postData()]);
    await held;
    await route.abort().catch(()=>{});
  });
  try {
    await page.click('#openScanItems');
    await expect(page.locator('#enableBrowserVision')).toBeEnabled();
    await page.locator('#itemImage').click({position:{x:90,y:75}});
    await expect(page.locator('#itemBrowserExtract')).toContainText('18 MB');
    expect(requests).toEqual([]);
    await page.click('#enableBrowserVision');
    await expect.poll(()=>requests.length).toBe(1);
    await page.click('#itemCancel');
    await expect(page.locator('#itemStatus')).toContainText('Cancelled');
    await expect(page.locator('#itemPreview')).toBeEnabled();
    await expect(page.locator('#itemFind')).toBeHidden();
    await page.click('#forgetBrowserModels');
    await expect(page.locator('#forgetBrowserModels')).toBeHidden();
    expect(requests).toEqual([['GET',null]]);
    expect(sent).toEqual([]);
  } finally { release(); }
});

test('opening a running import follows its progress and can cancel it without starting a second job',async({page})=>{
  await open(page);
  let release,started=0;
  const held=new Promise(resolve=>{ release=resolve; });
  await page.route('**/agc/api/vision',async route=>{
    if (route.request().method()==='GET') return route.fallback();
    started++;
    await held;
    await route.fulfill({json:{results:[hit]}}).catch(()=>{});
  });
  try {
    await page.click('#openScanItems');
    await page.check('#itemAuto');
    await page.click('#itemsClose');
    page.on('dialog',d=>d.accept());
    await page.setInputFiles('#fileInput',flat());
    await expect.poll(()=>started).toBe(1);
    await page.click('#openScanItems');
    await expect(page.locator('#itemStatus')).toContainText('Looking for');
    await page.click('#itemCancel');
    await expect(page.locator('#itemStatus')).toContainText('Cancelled');
    await expect(page.locator('#itemFind')).toBeEnabled();
    await expect(page.locator('#itemSelection')).toBeHidden();
    expect(started).toBe(1);
  } finally { release(); }
});

test('partial browser setup offers only the missing files and never silently discovers',async({page,context})=>{
  const attempts=[];
  await context.route('https://huggingface.co/**',route=>{ attempts.push(route.request().url());return route.abort(); });
  const sent=await open(page,false);
  await page.evaluate(async ()=>{
    const {filesFor,cacheName}=await import('/agc/src/browser-vision-cache.js');
    const cache=await caches.open(cacheName);
    for(const file of filesFor('named')) await cache.put(file.key,new Response('stub'));
  });
  await page.click('#openScanItems');
  await expect(page.locator('#enableBrowserDiscovery')).toContainText('277.7 MB');
  await expect(page.locator('#enableBrowserVision')).toBeHidden();
  await expect(page.locator('#itemAutoLabel')).toBeHidden();
  await expect(page.locator('#itemFind')).toBeDisabled();
  await page.fill('#itemQuery','toy train');
  await expect(page.locator('#itemFind')).toBeEnabled();
  await page.fill('#itemQuery','');
  await expect(page.locator('#itemFind')).toBeDisabled();
  await page.click('#forgetBrowserModels');
  await expect(page.locator('#enableBrowserVision')).toContainText('360.5 MB');
  await expect(page.locator('#enableBrowserDiscovery')).toContainText('433.6 MB');
  expect(attempts).toEqual([]);
  expect(sent).toEqual([]);
});

test('insufficient browser quota keeps manual actions available',async({page})=>{
  const sent=await open(page,false);
  await page.evaluate(()=>{ navigator.storage.estimate=async()=>({quota:300000000,usage:100}); });
  await page.click('#openScanItems');
  await expect(page.locator('#visionStorage')).toContainText('Free up space');
  await expect(page.locator('#enableBrowserVision')).toBeDisabled();
  await expect(page.locator('#enableBrowserDiscovery')).toBeDisabled();
  await page.locator('#itemImage').click({position:{x:90,y:75}});
  await expect(page.locator('#itemPreview')).toBeEnabled();
  expect(sent).toEqual([]);
});
