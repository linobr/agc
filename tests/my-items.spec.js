import { PerspectiveCamera, Vector3 } from 'three';
import { test, expect } from '@playwright/test';
import { readFile,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lighthouseFixture } from './lighthouse-fixture.js';
import { onScreen } from './mobile-visibility.js';
import { spinnerFixture } from './spinner-fixture.js';
import { validateItemGLB } from '../src/item-glb.js';
import { readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES,parseProject } from '../src/project.js';

const build=process.env.AGC_TEST_BUILD;
const site=build?'https://editor.example.invalid':'http://127.0.0.1:4188';
const editor=site+'/agc/';
async function secure(context) {
  const blocked=[];
  await context.route('**/*',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(['file:','blob:','data:'].includes(url.protocol)) return route.continue();
    if(request.method()!=='GET'||url.origin!==site||/\/v1\/plan|\/api\//.test(url.pathname)) {
      if(request.method()!=='GET'||url.origin!==site) blocked.push(url.pathname);
      return route.abort();
    }
    if(!build) return route.continue();
    if(!url.pathname.startsWith('/agc/')) return route.abort();
    try {return await route.fulfill({path:join(build,url.pathname.slice(5)||'index.html')});}
    catch {return route.fulfill({status:404,body:''});}
  });
  return blocked;
}
async function get(page,selector,info,name) {
  if(selector==='#exportBtn' && await page.locator('#projectMore').isVisible()) await page.click('#projectMore');
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:9000}),page.click(selector)]);
  await download.saveAs(info.outputPath(name));
  return readFile(info.outputPath(name));
}
async function mark(page,joined,info) {
  const file=spinnerFixture({joined});
  await page.goto(editor);
  await page.setInputFiles('#fileInput',file);
  await expect(page.locator('#projectName')).toHaveText(file.name.slice(0,-4));
  await expect(page.locator('#openScanItems')).toBeVisible();
  await expect(page.locator('#openScanItems')).toBeEnabled();
  await get(page,'#exportBtn',info,'before.agc');
  await page.click('#openScanItems');
  await expect(page.locator('#itemStatus')).toContainText('Tap');
  const img=page.locator('#itemImage');
  await img.scrollIntoViewIfNeeded();
  const {width,height}=await img.boundingBox();
  await img.click({position:{x:width*.51,y:height*.5}});
  await page.click('#studioOpen');
  await expect(page.locator('#studioNote')).toContainText('opening centre');
  await expect(page.locator('#studioSize')).toContainText('78.2 × 10.0 × 86.1 mm');
  return file;
}

// The movement loop caps each frame at 50 ms. Limit raster work on software
// runners during the walk, keeping the real controller and the same deadline.
async function walkToFinish(page, start) {
  await page.setViewportSize({width: 960, height: 540});
  await page.click(start);
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  await page.keyboard.down('w');
  try {
    await expect(page.locator('#gameWin')).toBeVisible({timeout:25000});
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
  } finally {
    await page.keyboard.up('w');
  }
}

for(const joined of [false,true]) test('cut and reuse · '+(joined?'connected':'separate')+' textured spinner',async({context,page},info)=>{
  const blocked=await secure(context), errors=[];
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  page.on('pageerror',e=>errors.push(e.message));
  const source=await mark(page,joined,info);
  const label=joined?'Joined spinner':'Blue spinner';
  await page.fill('#studioName',label);
  const original=await page.locator('#studioCanvas').screenshot();
  await page.fill('#trimmaxx','2');
  await expect(page.locator('#studioSize')).toContainText('76.2 × 10.0');
  await page.click('#studioTop');
  await page.click('#studioOrbit');
  expect((await page.locator('#studioCanvas').screenshot()).equals(original)).toBe(false);
  await page.screenshot({path:info.outputPath('trim.png')});
  if(joined) {
    await page.fill('#trimminy','1');
    await expect(page.locator('#studioSize')).toContainText('× 9.0 ×');
    await page.click('#studioReset');
  }
  const bytes=await get(page,'#studioExport',info,'spinner.glb');
  const json=validateItemGLB(bytes);
  expect(json.images).toHaveLength(1);
  expect(json.accessors[0].max[0]).toBeCloseTo(joined?.048:.046,5);
  expect(json.accessors[0].min[1]).toBeCloseTo(-.005,5);
  expect(json.accessors[0].max[1]).toBeCloseTo(.005,5);
  await page.click('#studioSave');
  await expect(page.locator('#studioNote')).toContainText('Saved to My items');
  await page.click('#studioClose');
  await page.click('#itemsClose');
  expect((await get(page,'#downloadScan',info,'original.glb')).equals(source.buffer)).toBe(true);
  const savedBefore=parseProject((await get(page,'#exportBtn',info,'source.agc')).toString());
  const before=parseProject(await readFile(info.outputPath('before.agc'),'utf8'));
  expect(savedBefore).toEqual(before);
  expect(savedBefore.scenery).toBeUndefined();
  expect(savedBefore.objects).toHaveLength(1);
  // Close the original document. Open a different scene in a new tab on
  // the same origin. There is no live object cache in the new JS realm.
  await page.close({runBeforeUnload:false});
  page=await context.newPage();
  await page.goto(editor);
  await page.fill('#firstIdea','A simple forest walk with one checkpoint and a finish line.');
  await page.click('#sendIdea');
  await page.click('#editCreated');
  await page.click('#openShelf');
  await expect(page.locator('#shelfList')).toContainText(label);
  await page.screenshot({path:info.outputPath('shelf.png')});
  await page.click('#shelfList .primary-button');
  await expect(page.locator('#itemShelf')).toBeHidden();
  await expect(page.locator('#scenerySelect option:checked')).toContainText(label);
  await page.click('#sceneryRotate');
  await page.click('#undoPrompt');
  await page.click('#undoPrompt');
  await expect(page.locator('#scenerySelect')).not.toContainText(label);
  await page.click('#redoPrompt');
  await page.click('#redoPrompt');
  await expect(page.locator('#scenerySelect')).toContainText(label);
  const saved=await get(page,'#exportBtn',info,'other.agc');
  const project=parseProject(saved.toString());
  expect(project.version).toBe(16);
  const item=project.scenery.find(o=>o.kind==='item');
  expect(item.label).toBe(label);
  expect(Buffer.from(item.glb,'base64').equals(bytes)).toBe(true);
  const invalid=structuredClone(project);
  invalid.scenery.at(-1).glb='dW5zYWZl';
  expect(()=>parseProject(JSON.stringify(invalid))).toThrow();
  expect(()=>parseProject(JSON.stringify({...project,version:15}))).toThrow(/version 16/);
  await page.click('#openShelf');
  page.once('dialog',d=>d.accept());
  await page.click('#shelfList button:text("Remove")');
  await expect(page.locator('#shelfList article')).toHaveCount(0);
  await page.click('#shelfClose');
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('other.agc'));
  await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
  const reopened=parseProject((await get(page,'#exportBtn',info,'reopened.agc')).toString());
  expect(reopened.scenery).toEqual(project.scenery);
  const viewport=page.viewportSize();
  await walkToFinish(page, '#gameBtn');
  await page.screenshot({path:info.outputPath('editor-win.png')});
  await page.click('#gameWinExit');
  await page.setViewportSize(viewport);
  if(build) {
    const archive=await get(page,'#exportPlayableBtn',info,'play.zip');
    const offset=30+archive.readUInt16LE(26)+archive.readUInt16LE(28);
    const html=archive.subarray(offset,offset+archive.readUInt32LE(18));
    expect(archive.readUInt16LE(8)).toBe(0);
    const payload=html.toString().match(/<script type="application\/json" id="agcOfflineGame">([^<]+)<\/script>/);
    const game=readPlayableData(payload[1],MAX_PROJECT_BYTES);
    const offlineProject=parseProject(new TextDecoder().decode(game.project));
    expect(offlineProject.scenery).toEqual(project.scenery);
    await writeFile(info.outputPath('play.html'),html);
    const offline=await context.newPage();
    // WebKit's offline switch also disables file navigation. Refuse all
    // network traffic for the local file including the test editor origin.
    await offline.route(/^https?:/,route=>{blocked.push(route.request().method()); return route.abort()});
    if (context.browser().browserType().name()!=='webkit') await context.setOffline(true);
    await offline.goto(pathToFileURL(info.outputPath('play.html')).href);
    await walkToFinish(offline, '#offlineGamePlay');
    await offline.screenshot({path:info.outputPath('win.png')});
    await offline.close();
    await context.setOffline(false);
  }
  await page.close({runBeforeUnload:false});
  page=await context.newPage();
  await page.goto(editor);
  await page.setInputFiles('#fileInput',info.outputPath('spinner.glb'));
  await expect(page.locator('#projectName')).toHaveText('spinner');
  await expect(page.locator('#objectCount')).toHaveText('1');
  await page.screenshot({path:info.outputPath('import.png')});
  expect(errors).toEqual([]);
  expect(blocked).toEqual([]);
});

function readStoredFiles(zip) {
  const files={};
  let offset=0;
  while(zip.readUInt32LE(offset)===0x04034b50) {
    expect(zip.readUInt16LE(offset+8)).toBe(0);
    const start=offset+30, end=start+zip.readUInt16LE(offset+26);
    const data=end+zip.readUInt16LE(offset+28);
    const name=zip.toString('utf8',start,end);
    offset=data+zip.readUInt32LE(offset+18);
    files[name]=zip.subarray(data,offset);
  }
  expect(zip.readUInt32LE(offset)).toBe(0x02014b50);
  return files;
}

test('correct a suggestion, distinguish measured and generated undersides, approve a single local package', async({context,page},info)=>{
  const blocked=await secure(context);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(editor);
  await page.setInputFiles('#fileInput',spinnerFixture({joined:true}));
  await page.click('#openScanItems');
  await expect(page.locator('#itemStatus')).toContainText('Tap');
  await page.click('#studioSuggest');
  const note=page.locator('#studioNote');
  await expect(note).toContainText('opening centre');
  await page.fill('#studioName','Blue piece');
  await page.fill('#trimmaxx','55');
  await expect(note).toContainText('pivot inside');
  await expect(page.locator('#studioExport')).toBeDisabled();
  await page.click('#studioReset');
  await page.click('#itemStudio summary');
  await page.fill('#originx','1');
  const adjusted=validateItemGLB(await get(page,'#studioExport',info,'offset.glb'));
  expect(adjusted.accessors[0].max[0]).toBeCloseTo(.047,5);
  await page.click('#studioReset');
  await page.selectOption('#studioBase','cap');
  await expect(note).toContainText('Generated underside');
  await page.click('#studioBottom');
  const generated=validateItemGLB(await get(page,'#studioExport',info,'generated.glb'));
  expect(generated.nodes[0].name).toBe('Item with generated underside');
  expect(generated.materials).toHaveLength(2);
  await page.click('#studioSave');
  await expect(note).toContainText('Saved to My items');
  await page.selectOption('#studioBase','second');
  await expect(page.locator('#studioSave')).toBeDisabled();
  await page.setInputFiles('#studioFile',spinnerFixture({joined:true,flipped:true}));
  await expect(note).toContainText('Aligned · 30.0°');
  await page.fill('#fitx','12');
  await expect(page.locator('#studioExport')).toBeDisabled();
  await page.click('#studioReset');
  await expect(note).toContainText('seam correction 0 mm');
  await page.fill('#studioName','Aligned spinner');
  await page.screenshot({path:info.outputPath('bottom.png')});
  const aligned=await get(page,'#studioExport',info,'aligned.glb');
  const result=validateItemGLB(aligned);
  expect(result.nodes[0].name).toBe('Item with aligned underside');
  expect(result.images).toHaveLength(2);
  await page.click('#studioSave');
  await expect(note).toContainText('Saved to My items');
  await page.click('#studioClose');
  await page.click('#itemsClose');
  await page.click('#openShelf');
  const cards=page.locator('#shelfList article');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toContainText('Generated underside');
  await expect(cards.first()).toContainText('Second scan');
  const panel=cards.first().locator('details');
  await panel.locator('summary').click();
  await expect(panel.locator('.item-atlas')).toHaveCount(2);
  for(const img of await cards.locator('img').all()) await img.evaluate(el=>el.decode());
  await expect(panel.locator('button')).toBeDisabled();
  await panel.locator('.source').fill('Test fixture');
  await panel.locator('.licence').selectOption('CC0-1.0');
  const approval=panel.locator('input[type=checkbox]');
  await approval.check();
  await panel.locator('.licence').selectOption('CC-BY-4.0');
  await expect(approval).not.toBeChecked();
  await expect(panel.locator('button')).toBeDisabled();
  await approval.check();
  await expect(cards.nth(1).locator('details button')).toBeDisabled();
  await page.screenshot({path:info.outputPath('review.png')});
  const files=readStoredFiles(await get(page,'#shelfList article:first-child details button',info,'library.zip'));
  expect(Object.keys(files)).toEqual(['item.glb','preview.png','item.json']);
  expect(files['item.glb'].equals(aligned)).toBe(true);
  expect(files['preview.png'].readUInt32BE(0)).toBe(0x89504e47);
  expect(JSON.parse(files['item.json'])).toMatchObject({source:'Test fixture',license:'CC-BY-4.0',underside:'Second scan',name:'Aligned spinner'});
  await expect(approval).not.toBeChecked();
  await expect(panel.locator('button')).toBeDisabled();
  await expect(panel).toContainText('Nothing was uploaded');
  expect(errors).toEqual([]);
  expect(blocked).toEqual([]);
});

test.afterEach(async({},info)=>rm(info.outputPath('profile'),{recursive:true,force:true}));

test('My items survives a browser restart and can export directly from the start screen', async({playwright,browserName,launchOptions},info)=>{
  const profile=info.outputPath('profile');
  const type=playwright[browserName];
  let original;
  for(const first of [true,false]) {
    const context=await type.launchPersistentContext(profile,{
      ...launchOptions, headless:true, viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',
    });
    try {
      const blocked=await secure(context);
      const page=context.pages()[0]||await context.newPage();
      if(first) {
        await mark(page,true,info);
        await page.fill('#studioName','Pocket spinner');
        const canvas=page.locator('#itemStudio');
        expect(await canvas.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
        await page.locator('#studioEdges').uncheck();
        await page.locator('#studioTop').tap();
        await page.screenshot({path:info.outputPath('phone.png')});
        original=await get(page,'#studioExport',info,'first.glb');
        await page.locator('#studioSave').tap();
        await expect(page.locator('#studioNote')).toContainText('Saved to My items');
      } else {
        await page.goto(editor);
        await page.locator('#welcomeShelf').tap();
        const card=page.locator('#shelfList article');
        await expect(card).toContainText('Pocket spinner');
        await expect(card.getByText('Place in scene')).toHaveCount(0);
        expect(await page.locator('#itemShelf').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
        const copy=await get(page,'#shelfList button:text("Export GLB")',info,'restored.glb');
        expect(copy.equals(original)).toBe(true);
        await page.screenshot({path:info.outputPath('restarted.png')});
      }
      expect(blocked).toEqual([]);
    } finally {await context.close();}
  }
});

async function storeLighthouse(page,info,label) {
  await page.goto(editor);
  await page.setInputFiles('#fileInput',lighthouseFixture());
  await expect(page.locator('#projectName')).toHaveText('lighthouse');
  await page.tap('#openScanItems');
  await expect(page.locator('#itemStatus')).toContainText('Tap');
  await page.tap('#studioSuggest');
  await page.fill('#studioName',label);
  await page.tap('#studioSave');
  await expect(page.locator('#studioNote')).toContainText('Saved to My items');
  const bytes=await get(page,'#studioExport',info,'lighthouse.glb');
  await page.tap('#studioClose');
  await page.tap('#itemsClose');
  await page.reload();
  return bytes;
}

async function checkOfflineReturn(context,page,info,blocked,project,version) {
  const archive=await get(page,'#exportPlayableBtn',info,'island.zip');
  const offset=30+archive.readUInt16LE(26)+archive.readUInt16LE(28);
  const html=archive.subarray(offset,offset+archive.readUInt32LE(18));
  expect(archive.readUInt16LE(8)).toBe(0);
  const payload=html.toString().match(/id="agcOfflineGame">([^<]+)</);
  const settings=new TextDecoder().decode(readPlayableData(payload[1],MAX_PROJECT_BYTES).project);
  expect(JSON.parse(settings).version).toBe(version);
  const offlineProject=parseProject(settings);
  for(const key of ['scenery','gameplay','route']) expect(offlineProject[key]).toEqual(project[key]);
  await writeFile(info.outputPath('island.html'),html);
  const offline=await context.newPage();
  await offline.route(/^https?:/,route=>{blocked.push(route.request().method());return route.abort();});
  await offline.setViewportSize({width:844,height:390});
  await offline.goto(pathToFileURL(info.outputPath('island.html')).href);
  await offline.tap('#offlineGamePlay');
  await playReturn(offline,info,'offline');
  await offline.close();
}

test.describe('mobile lighthouse',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:375,height:667}});
  test('a draft and its item survive rotation, placement and the return trip',async({context,page},info)=>{
    const blocked=await secure(context), errors=[];
    context.on('weberror',error=>errors.push(error.error().message));
    const label='Harbour light', idea='Finde zwei Lichter und kehre zum Steg zurück';
    const bytes=await storeLighthouse(page,info,label);
    const input=page.locator('#firstIdea');
    await input.tap();
    await page.keyboard.insertText(idea);
    await expect(page.locator('#plannerMode')).toHaveValue('rules');
    const actions=['firstIdea','ideaPlus','sendIdea','importEmptyBtn','tryIslandBtn','welcomeShelf','aiSkip'];
    const card=page.locator('#shelfList article');
    for(const [width,height] of [[844,390],[390,665],[375,667]]) {
      await onScreen(page,actions);
      await page.screenshot({path:info.outputPath('start-'+page.viewportSize().width+'.png')});
      const caret=width===844?idea.length:idea.indexOf('Steg');
      await input.evaluate((el,n)=>el.setSelectionRange(n,n),caret);
      await page.tap('#welcomeShelf');
      await expect(card).toContainText(label);
      await page.setViewportSize({width,height});
      await expect(page.locator('#shelfClose')).toBeFocused();
      await expect(card.locator('img')).toBeVisible();
      await expect(card.locator('strong')).toHaveText(label);
      await expect(card.locator('.primary-button')).toHaveCount(0);
      await expect(page.locator('#shelfStatus')).toContainText('My items → Place in scene');
      await onScreen(page,['shelfClose','shelfStatus']);
      await page.screenshot({path:info.outputPath('items-'+width+'.png')});
      await page.tap('#shelfClose');
      await expect(input).toHaveValue(idea);
      await expect(input).toBeFocused();
      await expect.poll(()=>input.evaluate(el=>[el.selectionStart,el.selectionEnd])).toEqual([caret,caret]);
    }
    await page.setViewportSize({width:1280,height:830});
    await expect(page.locator('#welcomeGuide > #welcomeShelf')).toBeVisible();
    await expect(page.locator('.intro-actions #welcomeShelf')).toHaveCount(0);
    await page.setViewportSize({width:375,height:667});
    await expect(page.locator('.intro-actions #welcomeShelf')).toBeVisible();
    await expect(input).toHaveValue(idea);
    await page.tap('#sendIdea');
    await expect(page.locator('#createdObjective')).toContainText('2 × Licht → Zurück zum Steg');
    await page.screenshot({path:info.outputPath('ready.png')});
    await page.tap('#editCreated');
    await page.tap('#openShelf');
    await expect(card.locator('strong')).toHaveText(label);
    await card.locator('.primary-button').tap();
    await expect(page.locator('#itemShelf')).toBeHidden();
    await expect(page.locator('#scenerySelect option:checked')).toContainText(label);
    const project=parseProject((await get(page,'#exportBtn',info,'island.agc')).toString());
    const item=project.scenery.find(o=>o.kind==='item');
    expect(item.label).toBe(label);
    expect(project.scenery.some(o=>o.kind==='asset')).toBe(true);
    expect(Buffer.from(item.glb,'base64').equals(bytes)).toBe(true);
    const lights=project.gameplay.filter(o=>o.type==='collectible');
    expect(lights.map(o=>o.name)).toEqual(['Licht 1','Licht 2']);
    expect(project.gameplay.find(o=>o.type==='goal')).toMatchObject({name:'Zurück zum Steg',requireAll:true});
    expect(project.route.at(-1)).toEqual(project.route[0]);
    await page.reload();
    await page.setInputFiles('#projectInput',info.outputPath('island.agc'));
    await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
    const reopened=parseProject((await get(page,'#exportBtn',info,'island-reopened.agc')).toString());
    for(const key of ['scenery','gameplay','route']) expect(reopened[key]).toEqual(project[key]);
    await page.screenshot({path:info.outputPath('reopened.png')});
    await page.tap('#gameBtn');
    await playReturn(page,info,'editor');
    await page.tap('#gameWinExit');
    if(build) await checkOfflineReturn(context,page,info,blocked,project,16);
    expect(errors).toEqual([]);
    expect(blocked).toEqual([]);
  });
});

async function playReturn(page,info,name) {
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  await expect(page.locator('#gameScore')).toHaveText('0 / 2');
  await expect(page.locator('#gameWin')).toBeHidden();
  const client=page.context().browser().browserType().name()==='chromium'?await page.context().newCDPSession(page):null;
  for(const key of ['w','s']) {
    const button=page.locator('[data-key="'+key+'"]');
    await expect(button).toBeInViewport({ratio:.99});
    const {x,y,width,height}=await button.boundingBox();
    if(client) await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
    else {
      await page.mouse.move(x+width/2,y+height/2);
      await page.mouse.down();
    }
    try {
      if(key==='w') {
        await expect(page.locator('#gameScore')).toHaveText('2 / 2',{timeout:25000});
        await expect(page.locator('#gameWin')).toBeHidden();
      } else await expect(page.locator('#gameWin')).toBeVisible({timeout:25000});
    } finally {
      if(client) await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      else await page.mouse.up();
    }
    await page.screenshot({path:info.outputPath(name+'-'+key+'.png')});
  }
  await client?.detach();
}

test.describe('shared item models',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:665}});
  test('edit and delete individual towers, reopen and play with an empty shelf',async({context,page},info)=>{
    const blocked=await secure(context), errors=[];
    context.on('weberror',error=>errors.push(error.error().message));
    const bytes=await storeLighthouse(page,info,'Beacon');
    await page.fill('#firstIdea','Find two lights and return to the dock.');
    await page.tap('#sendIdea');
    await page.tap('#editCreated');
    const items=p=>p.scenery.filter(o=>o.kind==='item');
    const save=async(name,n)=>{
      const text=(await get(page,'#exportBtn',info,name+'.agc')).toString();
      const raw=JSON.parse(text);
      expect(raw.version).toBe(n===1?16:17);
      if(n===1) expect(raw.itemModels).toBeUndefined();
      else {
        expect(raw.itemModels).toEqual([bytes.toString('base64')]);
        expect(items(raw).every(o=>o.modelIndex===0 && !('glb' in o))).toBe(true);
      }
      const p=parseProject(text);
      expect(items(p)).toHaveLength(n);
      expect(new Set(items(p).map(o=>o.id)).size).toBe(n);
      expect(items(p).every(o=>o.glb===bytes.toString('base64'))).toBe(true);
      return p;
    };
    const select=page.locator('#scenerySelect');
    let original;
    for(const n of [1,2,3]) {
      await page.tap('#openShelf');
      await page.tap('#shelfList .primary-button');
      await expect(page.locator('#itemShelf')).toBeHidden();
      original=await save('placed-'+n,n);
    }
    const [first,second,third]=items(original);
    await select.selectOption(first.id);
    await page.tap('#sceneryRotate');
    await page.locator('#scenerySize').press('ArrowLeft');
    await page.tap('#sceneryMove');
    const rect=await page.locator('#sceneCanvas').boundingBox();
    const view=original.editor.camera;
    const camera=new PerspectiveCamera(42,rect.width/rect.height,view.near,view.far);
    camera.position.fromArray(view.position);
    camera.lookAt(...view.target);
    camera.updateMatrixWorld();
    const dest=new Vector3(2.5,0,-5).project(camera);
    await page.touchscreen.tap(rect.x+rect.width*(1+dest.x)/2,rect.y+rect.height*(1-dest.y)/2);
    await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
    const [moved,...others]=items(await save('moved',3));
    expect(moved.id).toBe(first.id);
    expect(moved.position[0]).toBeCloseTo(2.5,0);
    expect(moved.position[2]).toBeCloseTo(-5,0);
    expect(moved.yaw).toBeCloseTo(first.yaw+Math.PI/4);
    expect(moved.scale).toBeLessThan(first.scale);
    expect(others).toEqual([second,third]);
    await select.selectOption(second.id);
    await page.tap('#sceneryRemove');
    const draft=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('agc.draft.v1.'))
      .some(k=>{
        const p=JSON.parse(localStorage.getItem(k)).project;
        return p.version===17 && p.itemModels.length===1 && p.scenery.filter(o=>o.modelIndex===0).length===2;
      }));
    await expect.poll(draft).toBe(true);
    const final=await save('pair',2);
    expect(items(final)).toEqual([moved,third]);
    await page.tap('#openShelf');
    page.once('dialog',d=>d.accept());
    await page.tap('#shelfList button:text("Remove")');
    await expect(page.locator('#shelfList article')).toHaveCount(0);
    await page.tap('#shelfClose');
    await page.reload();
    await page.tap('#welcomeShelf');
    await expect(page.locator('#shelfStatus')).toContainText('Import a model');
    await page.tap('#shelfClose');
    await page.setInputFiles('#projectInput',info.outputPath('pair.agc'));
    await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
    const reopened=await save('reopened-pair',2);
    for(const key of ['scenery','gameplay','route']) expect(reopened[key]).toEqual(final[key]);
    await page.screenshot({path:info.outputPath('pair.png')});
    await page.tap('#gameBtn');
    await playReturn(page,info,'editor');
    await page.tap('#gameWinExit');
    if(build) await checkOfflineReturn(context,page,info,blocked,reopened,17);
    await page.tap('#promptPlus');
    await page.tap('#sceneryMode');
    await page.tap('#promptPlus');
    await select.selectOption(moved.id);
    await page.tap('#sceneryRemove');
    expect(items(await save('single',1))).toEqual([third]);
    expect(errors).toEqual([]);
    expect(blocked).toEqual([]);
  });
});
