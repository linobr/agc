import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Vector3 } from 'three';
import { scanCommand } from '../src/scan-actions.js';
import { describeCopy } from '../src/scan-copy.js';
import { locate } from '../src/scan-views.js';
import { parseProject, projectVersion } from '../src/project.js';
import { GameSession, pickupHint } from '../src/gameplay.js';
import { resolvePickup } from '../src/pickup-rule.js';
import { scanFile, advanced } from './fixture.js';

const file = scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12],[0,1,2,0,2,3]);
const mark = { label:'toy',score:.96,view:0,box:[.23,.23,.33,.33] };
const spinPrompt = 'Make the fidget spinner on the table spin and launch me up';
const recipe = {frame:[1,0,0,0,0,1,0,0,0,0,1,0],speed:1};

test('free-form scan prompts can ask any marked object to turn and launch', () => {
  expect(scanCommand(spinPrompt)).toEqual({query:'fidget spinner',action:'launchpad',copy:true});
  expect(scanCommand('Make my toy train spin and send me into the air')).toMatchObject({query:'toy train',copy:true});
  expect(scanCommand('Der Kreisel auf dem Tisch soll sich drehen und mich nach oben katapultieren')).toMatchObject({query:'kreisel',copy:true});
  expect(scanCommand('Make my box and toy spin and send me up')).toBeFalsy();
});

test('repeated picks on large meshes preserve source triangle order and transformed hits', () => {
  const geometry = new PlaneGeometry(4,4,96,96);
  const source = geometry.index.array.slice();
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.rotation.z = .1;
  mesh.scale.set(2,.75,1);
  mesh.updateMatrixWorld();
  const camera = new OrthographicCamera(-2,2,2,-2,.01,20);
  camera.position.z=3;
  camera.updateMatrixWorld();
  const first = locate(mesh,{camera},mark.box);
  const second = locate(mesh,{camera},mark.box);
  expect(second.point.distanceTo(first.point)).toBeLessThan(1e-6);
  expect(second.normal.dot(first.normal)).toBeCloseTo(1);
  expect(geometry.index.array.every((v,i)=>v===source[i])).toBe(true);
  expect(geometry.boundsTree).toBeUndefined();
  geometry.dispose(); mesh.material.dispose();
});

test('a cropped or enhanced layer cannot accidentally restore a hidden source surface',()=>{
  const mesh = new Mesh(new PlaneGeometry(),new MeshBasicMaterial());
  const record = {mesh,geometry:mesh.geometry,material:mesh.material};
  const scan = {cleanup:{mode:'cleaned'},analysis:{records:[record]}};
  const pick = {point:new Vector3(),normal:new Vector3(0,0,1),diameter:1};
  const select = () => describeCopy({root:mesh,scan},pick);
  expect(select).toThrow(/Original/);
  scan.cleanup.mode='original';
  mesh.material=mesh.material.clone();
  expect(select).toThrow(/Original/);
  mesh.material.dispose();
  mesh.material=record.material;
  mesh.geometry=mesh.geometry.clone();
  expect(select).toThrow(/Original/);
  mesh.geometry.dispose(); record.geometry.dispose(); mesh.material.dispose();
});

test('v13 scan copies are limited, require the scan and never embed texture data',async()=>{
  const scene = JSON.parse(await readFile(new URL('../public/examples/production-game.agc',import.meta.url)));
  const mesh=new Mesh(new PlaneGeometry(),new MeshBasicMaterial());
  const mask=new Uint8Array(512*512);
  for (let i=100;i<400;i++) mask.fill(1,i*512+100,i*512+400);
  const scan = {cleanup:{mode:'original'},analysis:{records:[{mesh,geometry:mesh.geometry,material:mesh.material}]}};
  const copy = describeCopy({root:mesh,scan}, {point:new Vector3(),normal:new Vector3(0,0,1),diameter:1},mask);
  expect(copy.mask).toHaveLength(2304);
  expect(Object.keys(copy).sort()).toEqual(['frame','mask','speed']);
  const obj = {id:'test',type:'collectible',name:'Toy',enabled:true,position:[2,.7,2],size:[1,1,1],rules:[],scanCopy:copy};
  const parse = patch => parseProject(JSON.stringify({...scene,version:13,gameplay:[obj],...patch}));
  expect(projectVersion([obj])).toBe(13);
  expect(parse({}).gameplay[0]).toEqual(obj);
  expect(()=>parse({version:10})).toThrow(/version 13/);
  expect(()=>parse({objects:[]})).toThrow(/require a scan/);
  expect(()=>parse({gameplay:Array.from({length:7},(_,n)=>({...obj,id:'object'+n}))})).toThrow(/six scan/);
  for (const invalid of [{mask:''},{mask:'0'.repeat(2304)},{frame:[]},{frame:recipe.frame.map(()=>0)},{speed:-5},{url:'x'}])
    expect(()=>parse({gameplay:[{...obj,scanCopy:{...copy,...invalid}}]})).toThrow(/gameplay/);
  for (const invalid of [{shape:'coin'},{surface:false,type:'launchpad'},{type:'trigger'}])
    expect(()=>parse({gameplay:[{...obj,...invalid}]})).toThrow(/gameplay/);
  const gem = {type:'collectible',name:'Gold gem'};
  expect(pickupHint(obj)).toEqual('collect the scan item');
  expect(resolvePickup('the gem',[obj,gem])).toBe(gem);
  expect(resolvePickup('the scan item',[obj,gem])).toBe(obj);
  expect(resolvePickup('toy',[obj,gem])).toBe(obj);
  const game = new GameSession([obj]);
  game.tick(new Vector3(2,0,2));
  expect(game.collected.has('test')).toBe(true);
  mesh.geometry.dispose(); mesh.material.dispose();
});

async function start(page, vision) {
  await page.route('**/agc/api/vision',r=>r.fulfill({json:r.request().method()==='GET'
    ? {available:vision} : {results:[mark]}}));
  await page.goto('./');
  await page.setInputFiles('#fileInput',file);
  await expect(page.locator('#openScanItems')).toBeVisible();
}
const bodyStats = page=>page.evaluate(()=>{
  const editor=window.agcDebug.gameplay.editor;
  const object = editor.definitions[0], node=editor.nodes.get(object.id), body=node.getObjectByName('Scan surface copy');
  return {object,area:body.geometry.index.count,angle:body.rotation.y,alpha:body.material.map.image.data[3],
    middle:body.material.map.image.data[(96*192+96)*4+3],position:node.position.toArray()};
});

test('a manual spinning pad uses the scan surface, moves independently and supports undo and replay', async({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await start(page,false);
  await page.fill('#gamePrompt',spinPrompt);
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#itemImage')).toBeVisible();
  await page.locator('#itemImage').click({position:{x:104,y:104}});
  await expect(page.locator('#itemCopy')).toBeChecked();
  await page.click('#itemPreview');
  await expect(page.locator('#promptStatus')).toContainText('rotating copy');
  await page.click('#applyPrompt');
  const before=await bodyStats(page);
  expect(before.object.type).toBe('launchpad');
  expect(before.area).toBeGreaterThan(90);
  expect(before.alpha).toBe(0);
  expect(before.middle).toBe(255);
  await expect.poll(async()=> (await bodyStats(page)).angle).not.toBe(before.angle);
  await page.click('#undoPrompt');
  expect(await page.evaluate(()=>window.agcDebug.gameplay.editor.nodes.size)).toBe(0);
  await page.click('#redoPrompt');
  await advanced(page,'gamePanel');
  await page.selectOption('#gameObjectSelect',before.object.id);
  await page.fill('#copySpeed','-2');
  await page.press('#copySpeed','Tab');
  await page.fill('#game-position-x','2.4');
  await page.press('#game-position-x','Tab');
  const after=await bodyStats(page);
  expect(after.position[0]).toBe(2.4);
  expect(after.object.scanCopy.speed).toBe(-2);
  expect(after.object.scanCopy.frame).toEqual(before.object.scanCopy.frame);
  const save=page.waitForEvent('download');
  await page.click('#exportBtn');
  const path=test.info().outputPath('copy.agc');
  await (await save).saveAs(path);
  expect(parseProject(await readFile(path,'utf8')).version).toBe(13);
  await page.reload();
  await page.setInputFiles('#projectInput',path);
  await expect(page.locator('#projectStatus')).toContainText('Choose original');
  await page.setInputFiles('#projectScanInput',file);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  expect((await bodyStats(page)).object).toEqual(after.object);
  await page.setInputFiles('#fileInput',file);
  await expect(page.locator('#replaceCopyHint')).toBeVisible();
  await page.click('#replaceDialog button[value=keep]');
  await expect.poll(()=>page.evaluate(()=>window.agcDebug.gameplay.editor.definitions[0]?.scanCopy)).toBeFalsy();
  expect(await page.evaluate(()=>window.agcDebug.gameplay.editor.definitions[0].id)).toBe(before.object.id);
  expect(errors).toEqual([]);
});

test('a confirmed extraction feeds the playable copy and keeps its mask through a jump challenge', async({page})=>{
  await page.route('**/vision/segmentation/vision_bundle.mjs', r=>r.fulfill({contentType:'application/javascript',body:`
    export const FilesetResolver={forVisionTasks:()=>({})};
    export const InteractiveSegmenter={createFromOptions:()=>({segment(canvas) {
      const a=new Uint8Array(512*512);
      for(let y=176;y<332;y++) a.fill(1,y*512+130,y*512+385);
      return {categoryMask:{width:512,height:512,getAsUint8Array:()=>a},close(){}};
    },close(){}})};
  `}));
  await start(page,true);
  await page.fill('#gamePrompt','Turn the toy in my scan into a jump challenge');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#itemZoom')).toBeVisible();
  await page.click('#itemExtract');
  await expect(page.locator('#itemCopy')).toBeChecked();
  await page.press('#itemSize','ArrowLeft');
  await expect(page.locator('#itemOutput')).toBeHidden();
  expect(await page.getAttribute('#itemSave','href')).toBeNull();
  await expect(page.locator('#itemCopyHint')).toContainText('round patch');
  await page.click('#itemExtract');
  await expect(page.locator('#itemOutput')).toBeVisible();
  await page.click('#itemPreview');
  await expect(page.locator('#promptStatus')).toContainText('return goal');
  await page.click('#applyPrompt');
  const stats = await bodyStats(page);
  expect(stats.object.scanCopy.mask).toHaveLength(2304);
  expect(stats.middle).toBe(255);
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
});

test('on a phone, cancelling between scan copies preserves the old scene and permits a retry',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const scene = JSON.parse(await readFile(new URL('../public/examples/production-game.agc',import.meta.url)));
  scene.version=13;
  scene.objects.find(o=>o.kind==='model').source={fileName:file.name,byteLength:file.buffer.length,sha256:null};
  scene.gameplay=Array.from({length:3},(_,i)=>({
    id:'item'+i,type:'collectible',name:'Toy '+i,enabled:true,position:[i*2,.7,2],size:[1,1,1],rules:[],
    scanCopy:{frame:[1,0,0,-i,0,0,-1,0,0,1,0,0],speed:1},
  }));
  await page.goto('./');
  await page.setInputFiles('#projectInput',{name:'items.agc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(scene))});
  await expect(page.locator('#projectStatus')).toContainText('Choose original');
  // Queue a user action after the first readback. This must run in a fresh
  // event-loop turn before the next copy and while the control is visible.
  await page.evaluate(()=>{
    const progress = document.getElementById('loadProgress');
    const observer = new MutationObserver(()=>{
      if (!progress.textContent.includes('Restoring scan item 2')) return;
      observer.disconnect();
      setTimeout(()=>{
        const button = document.getElementById('cancelScanAnalysis');
        const box = button.getBoundingClientRect();
        if (document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===button) button.click();
      },0);
    });
    observer.observe(progress,{childList:true});
  });
  await page.setInputFiles('#projectScanInput',file);
  await expect(page.locator('#projectStatus')).toContainText('cancelled');
  await expect(page.locator('#objectCount')).toHaveText('0');
  await expect(page.locator('#loadingOverlay')).toBeHidden();
  await page.setInputFiles('#projectScanInput',file);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  expect(await page.evaluate(()=>window.agcDebug.gameplay.editor.nodes.size)).toBe(3);
});


test('fine-tune a round mark on a narrow phone before previewing a scan copy',async({page})=>{
  await page.setViewportSize({width:320,height:680});
  await start(page,false);
  await page.click('#openScanItems');
  await page.locator('#itemImage').click({position:{x:73,y:73}});
  const range=page.getByRole('slider',{name:/Surface size/});
  await expect(range).toBeVisible();
  const mark=page.locator('#itemBox'), zoom=page.locator('#itemZoom');
  const before=await mark.boundingBox();
  await range.press('Home');
  await range.press('ArrowRight');
  await expect(page.locator('#itemSizeValue')).toHaveText('3%');
  await range.fill('50');
  const after=await mark.boundingBox();
  expect(after.width/before.width).toBeCloseTo(.5,1);
  await zoom.press('ArrowRight');
  expect((await mark.boundingBox()).x).toBeGreaterThan(after.x);
  await zoom.click({position:{x:28,y:29}});
  expect((await mark.boundingBox()).y).toBeLessThan(after.y);
  await expect(range).toHaveValue('50');
  expect(await page.locator('#scanItemsDialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.check('#itemCopy');
  await page.click('#itemPreview');
  await expect(page.locator('#promptStatus')).toContainText('rotating copy');
  await page.click('#applyPrompt');
  const {object}=await bodyStats(page);
  const expectedSpan=24*1.09*.11*.5*1.8;
  expect(object.scanCopy.frame[0]).toBeCloseTo(1/expectedSpan,4);
});
