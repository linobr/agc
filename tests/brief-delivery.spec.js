import {test,expect} from '@playwright/test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root=process.env.AGC_TEST_BUILD;
test.skip(!root,'Requires a Vite production build in AGC_TEST_BUILD');
test.setTimeout(200000);
test.use({actionTimeout:8000});
const island='Zwei Inseln in der Abenddämmerung. Sammle drei Edelsteine vor der Holzbrücke und öffne das Tor. Nach einem Sturz geht es zurück zum Start. Das Ziel ist der Leuchtturm.';
const origin='https://editor.example.invalid';
const errors=[];
test.beforeEach(async ({page})=>{
  errors.length=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    // WebKit also intercepts the local blob URLs GLTFLoader creates for
    // embedded textures. Allow only blobs created by this isolated editor.
    if (url.protocol==='file:' || (url.protocol==='blob:' && url.origin===origin)) return route.continue();
    if(url.origin!==origin || !url.pathname.startsWith('/agc/')) return route.abort();
    const path=url.pathname.slice(5)||'index.html';
    try {return await route.fulfill({path:join(root,path)});}
    catch {return route.fulfill({status:404,body:''});}
  });
  // Only the clock advances in fixed 40 ms steps. The real WebGL app, keyboard
  // events, player, gravity, pickups and game clock run identically in the ZIP.
  await page.addInitScript(()=>{
    let t=10;
    performance.now=()=>t;
    window.stepFrame=()=>{t+=40;};
  });
  await page.goto(origin+'/agc/');
  await expect(page.locator('#tryIslandBtn')).toBeEnabled();
  if(!test.info().title.startsWith('private ·') && await page.locator('#plannerMode').inputValue()==='web') {
    await page.click('#plannerOptions summary');
    await page.selectOption('#plannerMode','rules');
    await page.click('#plannerOptions summary');
  }
});
test.afterEach(()=>expect(errors).toEqual([]));
async function move(page,key,steps) {
  if(key) await page.keyboard.down(key);
  await page.evaluate(async n=>{
    for(let i=0;i<n;i++){
      window.stepFrame();
      await new Promise(requestAnimationFrame);
    }
  },steps);
  if(key) await page.keyboard.up(key);
}
async function create(page,text) {
  await page.fill('#firstIdea',text);
  await page.click('#sendIdea');
  await expect(page.locator('#createdGame')).toBeVisible();
  await expect(page.locator('#playCreated')).toBeFocused();
  await expect(page.locator('#gameReadinessMessages')).toBeHidden();
}
async function download(page,selector,file) {
  const promise=page.waitForEvent('download',{timeout:12000});
  await page.click(selector);
  await (await promise).saveAs(file);
  return readFile(file);
}
async function exportGame(page,info,name) {
  const zip=await download(page,'#exportPlayableBtn',info.outputPath(name+'.zip'));
  const offset=30+zip.readUInt16LE(26)+zip.readUInt16LE(28);
  expect(zip.readUInt16LE(8)).toBe(0);
  const file=info.outputPath(name+'.html');
  await writeFile(file,zip.subarray(offset,offset+zip.readUInt32LE(18)));
  return pathToFileURL(file).href;
}
async function offline(page,url) {
  await page.context().setOffline(true);
  await page.goto(url);
  await expect(page.locator('#offlineGamePlay')).toBeEnabled();
  await page.click('#offlineGamePlay');
}
async function adventure(page,info,tag) {
  const score=page.locator('#gameScore'), msg=page.locator('#gameMessage');
  await move(page,'w',65);
  await expect(score).toHaveText('1 / 3');
  await move(page,'s',18);
  await move(page,'w',18);
  await expect(score).toHaveText('1 / 3');
  await move(page,'d',110);
  await expect(score).toHaveText('0 / 3');
  await expect(page.locator('#gameHudTime')).toContainText('Time: 0.');
  await page.click('#gameRestart');
  for(const n of [0,2]) {
    if(n) await move(page,'w',100);
    await move(page,'d',11);
    await move(page,'w',n?55:155);
    await move(page,'a',11);
    await move(page,'w',145);
    await expect(score).toHaveText(n+' / 3');
    await expect(msg).toContainText('open the gate ('+n+'/3)');
    await expect(page.locator('#gameWin')).toBeHidden();
    if(n) await page.screenshot({path:info.outputPath(tag+'-locked.png')});
    await page.click('#gameRestart');
  }
  for(let i=0;i<2;i++) {
    await move(page,'w',150);
    await expect(score).toHaveText('3 / 3');
    await expect(msg).toContainText('Gate open');
    if(!i) await page.screenshot({path:info.outputPath(tag+'-open.png')});
    await move(page,'w',150);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    if(!i) await page.screenshot({path:info.outputPath(tag+'-won.png')});
    await page.click('#gameWinRestart');
    await expect(page.locator('#gameWin')).toBeHidden();
    await expect(score).toHaveText('0 / 3');
    await expect(msg).toContainText('Collect every');
  }
}
test('islands · real controller through both locked states, fall, win twice and portable game',async({page},info)=>{
  await create(page,island);
  await page.screenshot({path:info.outputPath('preview.png')});
  const zip=await exportGame(page,info,'islands');
  await page.click('#playCreated');
  await adventure(page,info,'editor');
  await page.keyboard.press('Escape');
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await offline(page,zip);
  await adventure(page,info,'offline');
});
async function race(page,info,tag) {
  const flags=page.locator('#gameCheckpoint');
  await move(page,'d',14);
  await move(page,'w',230);
  await move(page,'a',14);
  await move(page,'w',27);
  await expect(flags).toContainText('0 / 4');
  await expect(page.locator('#gameMessage')).toContainText('Reach Checkpoint 1');
  await expect(page.locator('#gameWin')).toBeHidden();
  await move(page,'',100);
  await expect(page.locator('#gameResult')).toContainText('Time’s up');
  await page.click('#gameWinRestart');
  await expect(flags).toContainText('0 / 4');
  await move(page,'w',133);
  await expect(flags).toContainText('2 / 4');
  await page.screenshot({path:info.outputPath(tag+'-flags.png')});
  await move(page,'w',128);
  await expect(flags).toContainText('4 / 4');
  await expect(page.locator('#gameResult')).toHaveText('Game complete!');
  await page.click('#gameWinRestart');
  await expect(flags).toContainText('0 / 4');
}
test('forest · missed flags, timeout, restart and timed victory in browser and ZIP',async({page},info)=>{
  await create(page,'I want a forest race through four checkpoints in order, with a 14 second time limit.');
  const zip=await exportGame(page,info,'trail');
  await page.click('#playCreated');
  await race(page,info,'forest');
  await page.keyboard.press('Escape');
  await offline(page,zip);
  await race(page,info,'offline');
});

import {advanced,roomFile} from './fixture.js';
async function save(page,info,name) {
  return JSON.parse(await download(page,'#exportBtn',info.outputPath(name+'.agc')));
}
async function manual(page) {
  await page.click('#addBoxBtn');
  await advanced(page,'objectPanel');
  const x=page.locator('[data-vector="position"][data-axis="x"]');
  await x.fill('4');
  await x.press('Tab');
  await page.click('#promptTab');
}
test('revision · preserve hand edit, goal, inventory and mission through undo, redo, save and reopen',async({page},info)=>{
  await create(page,island);
  await page.click('#editCreated');
  await manual(page);
  await page.click('#gameBtn');
  await move(page,'w',100);
  await expect(page.locator('#gameScore')).toHaveText('2 / 3');
  await page.keyboard.press('Escape');
  const original=await save(page,info,'day');
  expect(original.resume).toHaveLength(2);
  expect(original.objects.at(-1).transform.position[0]).toBe(4);
  await page.fill('#gamePrompt','Verbreitere die Holzbrücke. Wechsle zu Mondlicht. Alles andere bleibt gleich.');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('2 → 3');
  await page.click('#applyPrompt');
  const night=await save(page,info,'night');
  const deck=o=>o.name==='Bridge deck';
  expect(night.objects.find(deck).transform.scale[0]).toBe(3);
  expect(night.presentation.lighting).toBe('moonlight');
  expect(night.walk).toEqual(original.walk);
  expect(night.resume).toEqual(original.resume);
  expect(night.scenery).toEqual(original.scenery);
  expect(night.gameplay).toEqual(original.gameplay.map(o=>o.gate?{...o,size:[3,2.8,.32]}:o));
  const rest=p=>p.objects.filter(o=>!deck(o)&&!['Post','Rail'].includes(o.name));
  expect(rest(night)).toEqual(rest(original));
  await page.click('#undoPrompt');
  const restored=await save(page,info,'undo');
  for(const k of ['walk','objects','presentation','scenery','gameplay','resume']) expect(restored[k]).toEqual(original[k]);
  await page.click('#redoPrompt');
  const redo=await save(page,info,'redo');
  for(const k of ['walk','objects','presentation','scenery','gameplay','resume']) expect(redo[k]).toEqual(night[k]);
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('night.agc'));
  await expect(page.locator('#gamePrompt')).toBeVisible();
  const reopened=await save(page,info,'reopened');
  for(const k of ['walk','objects','presentation','scenery','gameplay','resume']) expect(reopened[k]).toEqual(night[k]);
  await page.fill('#gamePrompt','Make the bridge narrower');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('3 → 2');
  await page.click('#cancelPrompt');
  await page.click('#resumeGame');
  await expect(page.locator('#gameScore')).toHaveText('2 / 3');
  await move(page,'w',177);
  await page.screenshot({path:info.outputPath('night.png')});
  await move(page,'w',120);
  await expect(page.locator('#gameResult')).toHaveText('Game complete!');
});
test('room · no overwrite, mission preview against a manually moved object',async({page},info)=>{
  await page.setInputFiles('#fileInput',roomFile());
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await manual(page);
  const before=await save(page,info,'room');
  await page.fill('#gamePrompt','Give me a mission in this room to collect two coins.');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Verified return mission');
  await page.click('#applyPrompt');
  const after=await save(page,info,'room-edited');
  expect(after.objects).toEqual(before.objects);
  expect(after.objects.at(-1).transform.position[0]).toBe(4);
  expect(after.gameplay.filter(o=>o.shape==='coin')).toHaveLength(2);
  expect(after.route.length).toBeGreaterThan(2);
  await page.click('#undoPrompt');
  await page.setInputFiles('#projectInput',info.outputPath('room-edited.agc'));
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await expect(page.locator('#loadingOverlay')).toBeHidden();
  await page.setInputFiles('#projectScanInput',roomFile());
  await page.click('#cancelChange');
  await expect(page.locator('#projectStatus')).toContainText('unchanged');
  const kept=await save(page,info,'protected');
  expect(kept.objects).toEqual(before.objects);
  expect(kept.gameplay).toEqual(before.gameplay);
});
test('limits · full draft, help, conflict, missing model, final sentence, unsupported mechanic',async({page},info)=>{
  await page.fill('#firstIdea','a'.repeat(8001));
  await expect(page.locator('#firstIdea')).toHaveValue('a'.repeat(8001));
  await expect(page.locator('#sendIdea')).toBeDisabled();
  await page.fill('#firstIdea','Wie kann ich ein Spiel speichern?');
  await page.click('#sendIdea');
  await expect(page.locator('#ideaWarning')).toContainText('Save Project');
  const conflict='Make a forest race without a timer with a 60 second time limit.';
  await page.fill('#firstIdea',conflict);
  await page.click('#sendIdea');
  await expect(page.locator('#ideaWarning')).toContainText('?');
  await expect(page.locator('#firstIdea')).toHaveValue(conflict);
  await page.route('**/lighthouse-small-v1.glb',route=>route.abort());
  const text='Erstelle eine Insel mit fünf Bäumen und einer Stahlbrücke. Ich möchte fliegen. '+
    'Der Weg geht zum Leuchtturm. '.repeat(36)+'Der Ausgang bleibt bis zum Fund von 3 Edelsteinen gesperrt.';
  await create(page,text);
  await expect(page.locator('#createdNotes')).toContainText('Fliegen');
  await expect(page.locator('#createdNotes')).toContainText('Grundformen');
  const project=await save(page,info,'long');
  expect(project.objects.find(o=>o.name==='Bridge deck').color).toBe('#697d8b');
  expect(project.scenery.filter(o=>o.kind==='tree')).toHaveLength(5);
  expect(project.gameplay.some(o=>o.gate)).toBe(true);
  expect(project.gameplay.filter(o=>o.type==='collectible')).toHaveLength(3);
  expect(project.gameplay.find(o=>o.type==='goal').id).toBe('agc-prop:'+project.scenery.find(o=>o.kind==='custom').id);
});

import {createWebPlanner as sourcePlanner} from '../scripts/web-planner.mjs';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';

test('private · simulated session proxy, provider, complete design and interrupted session without Local',async({page,context},info)=>{
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  await context.addCookies([{url:origin,name:'test_session',value:'test-only',httpOnly:true,secure:true}]);
  const token=randomBytes(32).toString('base64url');
  const calls=[],issues=[],received=[];
  const createWebPlanner=process.env.AGC_TEST_SERVER ?
    (await import(pathToFileURL(join(process.env.AGC_TEST_SERVER,'scripts/web-planner.mjs')).href)).createWebPlanner : sourcePlanner;
  const planner=createWebPlanner({AGC_WEB_ORIGIN:origin,AGC_WEB_TOKENS:token,AGC_WEB_ENABLED:'1',
    AGC_WEB_PROVIDER_KEY:'sk-'+'fixture'.repeat(6),AGC_WEB_MODEL:'gpt-test-1',AGC_WEB_PRIVATE:'1',AGC_WEB_BUDGET:'4'},{
    async fetch(url,{body}) {
      received.push(JSON.parse(body).input);
      const brief=received.length===1?'Make a desert mission. Two checkpoints and 3 coins. Win at the lighthouse. Steel bridge. Sunset.':
        'Switch to night and widen the stone bridge. Set a 42 second timer. Replace the coins with stars.';
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({brief})}]}]});
    },
  });
  planner.listen(0,'127.0.0.1');
  await once(planner,'listening');
  let state='signed-in';
  try {
    // Chromium adds Sec-Fetch-Site after Playwright's route interception.
    // Inspect the actual Fetch request policy as well as its wire origin.
    await page.evaluate(()=>{
      const native=window.fetch;
      window.policies=[];
      window.fetch=(url,options)=>{
        if(String(url).endsWith('/v1/plan')) {
          const r=new Request(url,options);
          window.policies.push([r.mode,r.credentials,r.redirect,r.referrerPolicy]);
        }
        return native(url,options);
      };
    });
    await page.route('**/v1/plan',async route=>{
      const req=route.request(), h=await req.allHeaders();
      calls.push(req.method());
      if(req.url()!==origin+'/v1/plan'||h.origin!==origin||h.authorization||h['x-agc-csrf']!=='plan-v1'||
         (h['sec-fetch-site'] && h['sec-fetch-site']!=='same-origin')||!h.cookie?.includes('test_session=test-only')||
         Object.keys(req.postDataJSON()).join()!=='prompt') issues.push({origin:h.origin,site:h['sec-fetch-site'],sid:!!h.cookie,auth:!!h.authorization,csrf:h['x-agc-csrf']==='plan-v1',fields:Object.keys(req.postDataJSON())});
      if(state==='expired') return route.fulfill({status:401,json:{}});
      if(state==='offline') return route.abort();
      if(state==='wait') return new Promise(resolve=>setTimeout(async()=>{await route.abort().catch(()=>{});resolve();},800));
      const result=await fetch('http://127.0.0.1:'+planner.address().port+'/v1/plan',{
        method:'POST',headers:{origin,'Content-Type':h['content-type'],Authorization:'Bearer '+token,
          'X-AGC-CSRF':h['x-agc-csrf'],'X-AGC-Request-Id':h['x-agc-request-id']},body:req.postData()});
      await route.fulfill({status:result.status,json:await result.json(),headers:{'X-AGC-Simulation':'1'}});
    });
    await expect(page.locator('#plannerMode')).toHaveValue('web');
    await expect(page.locator('#webAccess')).toBeHidden();
    const phrase='A golden trek. '.padEnd(8000-'A finish in the evening.'.length)+'A finish in the evening.';
    expect(phrase).toHaveLength(8000);
    await page.fill('#firstIdea',phrase);
    await page.press('#firstIdea','Enter');
    expect(calls).toEqual([]);
    await page.dblclick('#sendIdea');
    await expect(page.locator('#createdNotes')).toContainText('Simulation');
    expect(issues).toEqual([]);
    expect(received).toEqual([phrase]);
    expect(calls).toEqual(['POST']);
    const saved=await save(page,info,'provider');
    expect(saved.objects[0].name).toBe('Amber Canyon');
    expect(saved.objects.find(o=>o.name==='Bridge deck').color).toBe('#697d8b');
    expect(saved.gameplay.filter(o=>o.shape==='coin')).toHaveLength(3);
    expect(saved.gameplay.filter(o=>o.type==='checkpoint')).toHaveLength(2);
    expect(saved.presentation.coastTime).toBe('sunset');
    expect(saved.gameplay.some(o=>o.id.startsWith('agc-prop:'))).toBe(true);
    expect(JSON.stringify(saved)).not.toContain(phrase);
    await page.fill('#gamePrompt','Give the crossing a rock finish and more space after dark. Swap the reward for stars and allow 42s.');
    await page.click('#webEdit');
    await expect(page.locator('#promptStatus')).toContainText('2 → 3');
    await page.click('#applyPrompt');
    const changed=await save(page,info,'provider-edited');
    expect(changed.presentation.lighting).toBe('moonlight');
    expect(changed.objects.find(o=>o.name==='Bridge deck').transform.scale[0]).toBe(3);
    expect(changed.timeLimit).toBe(42);
    expect(changed.objects.find(o=>o.name==='Bridge deck').color).toBe('#858c98');
    expect(changed.gameplay.map(o=>o.id)).toEqual(saved.gameplay.map(o=>o.id));
    expect(changed.gameplay.filter(o=>o.shape==='star')).toHaveLength(3);
    expect(changed.gameplay.filter(o=>o.type!=='collectible')).toEqual(saved.gameplay.filter(o=>o.type!=='collectible'));
    await page.click('#undoPrompt');
    const reverted=await save(page,info,'provider-undo');
    for(const key of ['gameplay','objects','presentation','timeLimit']) expect(reverted[key]).toEqual(saved[key]);
    await page.click('#newSceneBtn');
    state='expired';
    const draft='Run a mountain course through three checkpoints in 24 seconds.';
    await create(page,draft);
    await expect(page.locator('#createdNotes')).toContainText('Sign-in expired');
    await page.click('#continueIdea');
    await expect(page.locator('#gamePrompt')).toHaveValue(draft);
    state='offline';
    await page.fill('#gamePrompt','Switch to night');
    await page.click('#webEdit');
    await expect(page.locator('#promptStatus')).toContainText('Web AI unavailable');
    await page.click('#cancelPrompt');
    await expect(page.locator('#gamePrompt')).toHaveValue('Switch to night');
    await save(page,info,'fallback');
    await page.click('#newSceneBtn');
    state='wait';
    await page.fill('#firstIdea','A forest time trial with 3 checkpoints');
    await page.click('#sendIdea');
    await page.click('#cancelCreate');
    await expect(page.locator('#ideaWarning')).toContainText('Cancelled');
    await expect(page.locator('#firstIdea')).toHaveValue('A forest time trial with 3 checkpoints');
    await expect(page.locator('#emptyState')).toBeVisible();
    expect(calls).toHaveLength(5);
    expect(await page.evaluate(()=>window.policies)).toEqual(Array(5).fill(['same-origin','same-origin','error','origin']));
    expect(issues).toEqual([]);
    expect(received).toHaveLength(2);
  } finally {
    planner.closeAllConnections();
    planner.close();
  }
});

test.describe('small display',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:375,height:667}});
  test('touch · mobile prompt, race, exit and keyboard focus',async({page},info)=>{
    await expect(page.locator('#plannerLabel')).toContainText('Built-in rules · 8,000 characters');
    await expect(page.locator('#plannerLabel')).toBeInViewport({ratio:1});
    await page.screenshot({path:info.outputPath('mobile.png')});
    await expect(page.locator('#firstIdea')).toBeInViewport({ratio:1});
    await expect(page.locator('#sendIdea')).toBeInViewport({ratio:1});
    await page.fill('#firstIdea','In 45 Sekunden über zwei Kontrollpunkte ins Ziel, ein Wüstenrennen.');
    await page.tap('#sendIdea');
    await expect(page.locator('#createdObjective')).toContainText('2 Kontrollpunkte');
    await expect(page.locator('#playCreated')).toBeInViewport({ratio:1});
    await page.screenshot({path:info.outputPath('mobile-ready.png')});
    await page.tap('#playCreated');
    await expect(page.locator('#gameHud')).toBeVisible();
    await expect(page.locator('#gameCheckpoint')).toBeVisible();
    await expect(page.locator('#gameCheckpoint')).toContainText('0 / 2');
    await page.setViewportSize({width:667,height:375});
    await expect(page.locator('#gameExit')).toBeInViewport();
    await page.tap('#gameExit');
    await page.setViewportSize({width:375,height:667});
    await page.tap('#promptShortcut');
    await expect(page.locator('#gamePrompt')).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  });
});

test('hurdle · reordered flags, real jump and sound in editor and portable player',async({page},info)=>{
  await create(page,'Give me a first-person mountain course in 35 seconds. Visit checkpoints 2 then 1. Jump over one hurdle.');
  await expect(page.locator('#createdObjective')).toContainText('2 → 1');
  const game=await save(page,info,'mountain');
  expect(game.gameplay.filter(o=>o.type==='checkpoint').map(o=>o.name)).toEqual(['Checkpoint 2','Checkpoint 1']);
  expect(game.objects.find(o=>o.name==='Hurdle').transform.position[0]).toBe(0);
  const file=await exportGame(page,info,'mountain');
  for(const tag of ['editor','offline']) {
    if(tag==='offline') await offline(page,file);
    else await page.click('#playCreated');
    await page.evaluate(()=>{
      window.measure={peak:0,loops:0,steps:0,notes:[]};
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(this.loop) window.measure.loops++;
        else {
          window.measure.steps++;
          for(const sample of this.buffer.getChannelData(0))
            window.measure.peak=Math.max(window.measure.peak,Math.abs(sample));
        }
        return start.apply(this,args);
      };
      const note=OscillatorNode.prototype.start;
      OscillatorNode.prototype.start=function(...args){
        window.measure.notes.push(this.frequency.value);
        return note.apply(this,args);
      };
    });
    await expect(page.locator('#lookView')).toHaveAttribute('aria-pressed','true');
    await page.keyboard.press('v');
    await expect(page.locator('#lookView')).toHaveAttribute('aria-pressed','false');
    await page.keyboard.press('c');
    await expect(page.locator('#lookView')).toHaveAttribute('aria-pressed','true');
    await page.click('#gameSound');
    await expect(page.locator('#gameSound')).toHaveAttribute('aria-pressed','true');
    await move(page,'w',186);
    await expect(page.locator('#gameCheckpoint')).toContainText('1 / 2');
    await expect(page.locator('#gameWin')).toBeHidden();
    await page.click('#gameRestart');
    await move(page,'w',106);
    await page.keyboard.down('Space');
    await move(page,'w',11);
    await page.keyboard.up('Space');
    await page.screenshot({path:info.outputPath(tag+'-jump.png')});
    await move(page,'w',150);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await expect(page.locator('#gameCheckpoint')).toContainText('2 / 2');
    const audio=await page.evaluate(()=>window.measure);
    expect(audio.steps).toBeGreaterThan(4);
    expect(audio.peak).toBeGreaterThan(.001);
    expect(audio.loops).toBe(0);
    expect(audio.notes.length).toBeGreaterThanOrEqual(5);
    await writeFile(info.outputPath(tag+'-audio.json'),JSON.stringify(audio));
    if(tag==='editor') await page.keyboard.press('Escape');
  }
});

test('private · disabled service and exhausted budget keep the full draft and offer local play',async({page},info)=>{
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  const seen=[];
  await page.route('**/v1/plan',route=>{
    seen.push(route.request().postDataJSON().prompt);
    return route.fulfill({status:seen.length===1?503:429,json:{}});
  });
  for(const issue of ['Web AI is off','Request limit reached']){
    const text='A forest race. Pick up a coin, two stars and a treasure chest. Cross two checkpoints.';
    await create(page,text);
    await expect(page.locator('#createdNotes')).toContainText(issue);
    await expect(page.locator('#createdNotes')).toContainText('Built-in rules');
    const project=await save(page,info,issue);
    expect(project.gameplay.filter(o=>o.type==='collectible').map(o=>o.shape)).toEqual(['coin','star','star','chest']);
    await page.click('#continueIdea');
    await expect(page.locator('#gamePrompt')).toHaveValue(text);
    await page.click('#newSceneBtn');
  }
  expect(seen).toHaveLength(2);
});

test.describe('one-handed play',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:360,height:640}});
  test('touch run · finish using the on-screen arrow, restart and leave play mode',async({page,context,browserName},info)=>{
    test.skip(browserName!=='chromium','Requires Chromium touch input');
    const client=await context.newCDPSession(page);
    try {
      await page.fill('#firstIdea','Waldlauf mit drei Kontrollpunkten in der Reihenfolge 3, 1, 2. Sammle zwei Münzen und einen Stern in 25 Sekunden.');
      await page.tap('#sendIdea');
      await expect(page.locator('#createdObjective')).toContainText('3 → 1 → 2');
      await expect(page.locator('#playCreated')).toBeInViewport({ratio:1});
      await page.tap('#playCreated');
      const flags=page.locator('#gameCheckpoint');
      await expect(flags).toContainText('Kontrollpunkt 3');
      for(const [width,height] of [[320,568],[568,320],[360,640]]) {
        await page.setViewportSize({width,height});
        await expect(flags).toBeInViewport({ratio:1});
        const overlaps=await flags.evaluate(el=>{
          const a=el.getBoundingClientRect();
          return Array.from(document.querySelectorAll('#gameHud button,.game-stats,#cameraActions button,[data-key]')).some(b=>{
            const r=b.getBoundingClientRect();
            return r.width && r.left<a.right && r.right>a.left && r.top<a.bottom && r.bottom>a.top;
          });
        });
        expect(overlaps).toBe(false);
      }
      const arrow=page.locator('[data-key="w"]');
      await expect(arrow).toBeInViewport({ratio:1});
      const {x,y,width,height}=await arrow.boundingBox();
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
      await move(page,'',93);
      await expect(flags).toBeVisible();
      await expect(flags).toContainText('Kontrollpunkt 1');
      await page.screenshot({path:info.outputPath('mobile-running.png')});
      await move(page,'',175);
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await expect(page.locator('#gameScore')).toHaveText('3 / 3');
      await expect(page.locator('#gameResult')).toHaveText('Game complete!');
      await page.tap('#gameWinRestart');
      await expect(flags).toContainText('0 / 3');
      await expect(page.locator('#gameScore')).toHaveText('0 / 3');
      await page.tap('#gameExit');
      await expect(page.locator('#gameHud')).toBeHidden();
    } finally { await client.detach(); }
  });
});

const forestFork='Ein Wald mit Weggabelung. Links eine sichere Brücke, rechts eine Abkürzung über Trittsteine. Beide führen zum selben Pflichtkontrollpunkt. Ein optionaler Kristall liegt seitlich. Der Ausgang bleibt bis zur Flagge gesperrt.';
async function jumpForward(page,steps) {
  await page.keyboard.down('Space');
  await move(page,'w',steps);
  await page.keyboard.up('Space');
}
async function cross(page,route,reverse=false) {
  const stones=route==='stones';
  const left=stones===reverse;
  const steps=stones?15:30;
  await move(page,'w',25);
  await move(page,left?'a':'d',steps);
  if(stones) {
    await move(page,'w',44);
    await jumpForward(page,25);
    await jumpForward(page,56);
  } else await move(page,'w',125);
  await expect(page.locator('#walkTelemetry')).toContainText('-18.');
  await move(page,left?'d':'a',steps);
}
test('fork · two playable routes, fall, missed flag, restart and narrow offline replay', async({page},info)=>{
  await create(page,forestFork);
  await expect(page.locator('#createdObjective')).toContainText('Bonus');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await save(page,info,'woodland');
  const url=await exportGame(page,info,'woodland');
  for(const mode of ['editor','offline']) {
    if(mode==='editor') await page.click('#playCreated');
    else {
      await page.setViewportSize({width:375,height:667});
      await offline(page,url);
    }
    const flags=page.locator('#gameCheckpoint');
    const msg=page.locator('#gameMessage');
    await expect(msg).toContainText('Bridge');
    await expect(msg).toContainText('Stones');
    await page.screenshot({path:info.outputPath(mode+'-junction.png')});
    await move(page,'w',85);
    await expect(page.locator('#walkTelemetry')).toContainText('falling');
    await move(page,'',67);
    await expect(page.locator('#walkTelemetry')).toContainText('grounded');
    await cross(page,'bridge');
    await move(page,'d',15);
    await move(page,'w',53);
    await move(page,'a',15);
    await move(page,'w',40);
    await expect(flags).toContainText('0 / 1');
    await expect(msg).toContainText('Kontrollpunkt 1');
    await expect(page.locator('#gameWin')).toBeHidden();
    await expect(page.locator('#walkTelemetry')).toContainText('-27.54');
    await move(page,'s',42);
    await expect(flags).toContainText('1 / 1');
    await move(page,'w',80);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await page.click('#gameWinRestart');
    await expect(flags).toContainText('0 / 1');
    await cross(page,'stones');
    await move(page,'w',108);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await expect(page.locator('#gameScore')).toHaveText('0 / 1');
    await page.screenshot({path:info.outputPath(mode+'-finish.png')});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
    if(mode==='editor') await page.keyboard.press('Escape');
  }
});

test('fork revision · preserve manual changes, optional pickup and checkpoint across save and undo',async({page},info)=>{
  await create(page,forestFork);
  await page.click('#editCreated');
  await manual(page);
  await page.fill('#gamePrompt','How do I cross the fork?');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('jump twice');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await page.fill('#gamePrompt','');
  await page.click('#gameBtn');
  await move(page,'w',42);
  await move(page,'d',36);
  await expect(page.locator('#gameScore')).toHaveText('1 / 1');
  await move(page,'a',66);
  await move(page,'w',108);
  await move(page,'d',30);
  await move(page,'w',38);
  await expect(page.locator('#gameCheckpoint')).toContainText('1 / 1');
  await page.keyboard.press('Escape');
  const before=await save(page,info,'bonus');
  expect(before.resume).toEqual(before.gameplay.filter(o=>o.optional || o.type==='checkpoint').map(o=>o.id));
  expect(before.objects.at(-1).transform.position[0]).toBe(4);
  await page.fill('#gamePrompt','Mach es Nacht und verbreitere nur die Brücke.');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('2 → 3');
  await page.click('#applyPrompt');
  const night=await save(page,info,'wider');
  expect(night.presentation.lighting).toBe('moonlight');
  expect(night.objects.find(o=>o.name==='Bridge deck').transform.scale[0]).toBe(3);
  const fixed=p=>p.objects.filter(o=>!['Bridge deck','Post','Rail'].includes(o.name));
  expect(fixed(night)).toEqual(fixed(before));
  for(const k of ['gameplay','walk','scenery','resume']) expect(night[k]).toEqual(before[k]);
  const same=(actual,wanted)=>{
    for(const k of ['gameplay','objects','walk','scenery','resume','presentation']) expect(actual[k]).toEqual(wanted[k]);
  };
  await page.click('#undoPrompt');
  same(await save(page,info,'back'),before);
  await page.click('#redoPrompt');
  same(await save(page,info,'again'),night);
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('wider.agc'));
  await expect(page.locator('#resumeGame')).toBeVisible();
  same(await save(page,info,'reopened'),night);
  const url=await exportGame(page,info,'moonlight');
  await page.click('#resumeGame');
  await expect(page.locator('#gameScore')).toHaveText('1 / 1');
  await expect(page.locator('#gameCheckpoint')).toContainText('1 / 1');
  await move(page,'w',67);
  await expect(page.locator('#gameResult')).toHaveText('Game complete!');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:375,height:667});
  await offline(page,url);
  await expect(page.locator('#gameScore')).toHaveText('0 / 1');
  await expect(page.locator('#gameCheckpoint')).toContainText('0 / 1');
  await page.screenshot({path:info.outputPath('night-fork.png')});
  await cross(page,'bridge');
  await move(page,'w',108);
  await expect(page.locator('#gameResult')).toHaveText('Game complete!');
});

const desertFork='Race through amber dunes in the desert at sunset. Let me pick between a bridge on the right and stepping stones on the left. After they meet, pass checkpoints 2 then 1. Win at a lighthouse within 40 seconds.';
test('fork variant · mirrored desert, reject out-of-order flags and reach the lighthouse',async({page},info)=>{
  await create(page,desertFork);
  const project=await save(page,info,'desert');
  expect(project.objects[0].name).toBe('Amber Canyon');
  expect(project.timeLimit).toBe(40);
  expect(project.gameplay.filter(o=>o.type==='checkpoint').map(o=>o.name)).toEqual(['Checkpoint 2','Checkpoint 1']);
  expect(project.gameplay.find(o=>o.type==='goal').name).toBe('Lighthouse');
  const url=await exportGame(page,info,'dunes');
  for (const mode of ['editor','offline']) {
    if(mode==='editor') await page.click('#playCreated');
    else await offline(page,url);
    await expect(page.locator('#gameMessage')).toContainText('← Stones');
    await cross(page,mode==='editor'?'stones':'bridge',true);
    await move(page,'d',14);
    await move(page,'w',50);
    await move(page,'a',14);
    await expect(page.locator('#gameCheckpoint')).toContainText('0 / 2');
    await expect(page.locator('#gameMessage')).toContainText('Reach Checkpoint 2');
    await page.screenshot({path:info.outputPath(mode+'-wrong-order.png')});
    await move(page,'s',25);
    await expect(page.locator('#gameCheckpoint')).toContainText('1 / 2');
    await move(page,'w',90);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    if(mode==='editor') await page.keyboard.press('Escape');
  }
});

test('fork repair · inaccessible flag or missing middle step invalidates a cached proof', async({page},info)=>{
  await create(page,forestFork);
  const saved=await save(page,info,'valid');
  const flag=saved.gameplay.find(o=>o.type==='checkpoint');
  await advanced(page,'gamePanel');
  await page.selectOption('#gameObjectSelect',flag.id);
  const flagX=page.locator('#game-position-x');
  await flagX.fill('90');
  await flagX.press('Tab');
  await page.click('#promptTab');
  await expect(page.locator('#stepHint')).toContainText(flag.name);
  await expect(page.locator('#exportPlayableBtn')).toBeDisabled();
  await page.click('#repairBtn');
  await expect(page.locator('#gameObjectSelect')).toHaveValue(flag.id);
  await flagX.fill('0');
  await flagX.press('Tab');
  await page.click('#promptTab');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.locator('.object-chip').filter({hasText:'Stepping stone 2'}).click();
  await advanced(page,'objectPanel');
  const stoneX=page.locator('[data-vector="position"][data-axis="x"]');
  await stoneX.fill('5');
  await stoneX.press('Tab');
  await page.click('#promptTab');
  await expect(page.locator('#stepHint')).toContainText('Stepping stone 2');
  await expect(page.locator('#playState')).toHaveText('Review game');
  await expect(page.locator('#exportPlayableBtn')).toBeDisabled();
  await page.click('#repairBtn');
  await expect(page.locator('#objectName')).toHaveValue('Stepping stone 2');
  await page.click('#resetTransformBtn');
  await page.click('#promptTab');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const repaired=await save(page,info,'repaired');
  expect(repaired.gameplay).toEqual(saved.gameplay);
  expect(repaired.objects).toEqual(saved.objects);
});

test('private · fork from a simulated service and one complete fallback on interrupted output',async({page,context},info)=>{
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  await context.addCookies([{url:origin,name:'test_session',value:'test-only',httpOnly:true,secure:true}]);
  const token=randomBytes(32).toString('base64url');
  const requests=[], received=[], responses=[];
  const createWebPlanner=process.env.AGC_TEST_SERVER ?
    (await import(pathToFileURL(join(process.env.AGC_TEST_SERVER,'scripts/web-planner.mjs')).href)).createWebPlanner : sourcePlanner;
  const planner=createWebPlanner({AGC_WEB_ORIGIN:origin,AGC_WEB_TOKENS:token,AGC_WEB_ENABLED:'1',
    AGC_WEB_PROVIDER_KEY:'sk-'+'fixture'.repeat(6),AGC_WEB_PRIVATE:'1',AGC_WEB_BUDGET:'2'},{
    async fetch(url,{body}) {
      received.push(JSON.parse(body).input);
      const brief='Desert fork, bridge right or stepping stones left. Checkpoints 2 then 1. Win at the lighthouse.';
      if(received.length===1) return Response.json({status:'completed',output:[{type:'message',content:[
        {type:'output_text',text:JSON.stringify({brief})}]}]});
      let sent=false;
      return new Response(new ReadableStream({pull(controller) {
        if(sent) return controller.error(Error('Interrupted test stream'));
        controller.enqueue(new TextEncoder().encode('{"status":"completed","output":['));
        sent=true;
      }}),{headers:{'Content-Type':'application/json'}});
    },
  });
  planner.listen(0,'127.0.0.1');
  await once(planner,'listening');
  try {
    await page.route('**/v1/plan',async route=>{
      const req=route.request(), headers=await req.allHeaders();
      expect(req.url()).toBe(origin+'/v1/plan');
      expect(headers.cookie).toContain('test_session=test-only');
      expect(headers.authorization).toBeUndefined();
      expect(headers.origin).toBe(origin);
      expect(headers['x-agc-csrf']).toBe('plan-v1');
      requests.push(req.postDataJSON());
      const result=await fetch('http://127.0.0.1:'+planner.address().port+'/v1/plan',{
        method:'POST',headers:{origin,'Content-Type':headers['content-type'],Authorization:'Bearer '+token,
          'X-AGC-CSRF':headers['x-agc-csrf'],'X-AGC-Request-Id':headers['x-agc-request-id']},body:req.postData()});
      responses.push(result.status);
      await route.fulfill({status:result.status,json:await result.json(),headers:{'X-AGC-Simulation':'1'}});
    });
    const prompt='Cross a dry canyon by a risky shortcut or a scenic detour. Reach the beacon after two flags in reverse.';
    await create(page,prompt);
    await expect(page.locator('#createdNotes')).toContainText('Simulation');
    const simulated=await save(page,info,'simulated');
    expect(simulated.objects[0].source.fileName).toBe('agc-v3-desert-right.glb');
    expect(simulated.gameplay.filter(o=>o.type==='checkpoint').map(o=>o.name)).toEqual(['Checkpoint 2','Checkpoint 1']);
    await page.click('#playCreated');
    await cross(page,'stones',true);
    await move(page,'w',108);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await page.keyboard.press('Escape');
    await page.click('#newSceneBtn');
    await page.fill('#firstIdea',forestFork);
    await page.dblclick('#sendIdea');
    await expect(page.locator('#createdNotes')).toContainText('Lokal');
    const fallback=await save(page,info,'interrupted');
    expect(fallback.objects.filter(o=>o.name==='Bridge deck')).toHaveLength(1);
    expect(fallback.objects[0].source.fileName).toBe('agc-v3-forest-left.glb');
    expect(fallback.gameplay.map(o=>o.type)).toEqual(['trigger','collectible','checkpoint','goal']);
    await page.click('#continueIdea');
    await expect(page.locator('#gamePrompt')).toHaveValue(forestFork);
    expect(requests).toEqual([{prompt},{prompt:forestFork}]);
    expect(received).toEqual([prompt,forestFork]);
    expect(responses).toEqual([200,502]);
  } finally {
    planner.closeAllConnections();
    planner.close();
  }
});

test('fork replacement · protect a modified project, stage a new game only by explicit request',async({page},info)=>{
  await create(page,forestFork);
  await page.click('#editCreated');
  await manual(page);
  const idea='Build a new game. An alpine trail with two routes. Collect two coins before the fork. Visit two checkpoints and collect a star.';
  await page.fill('#gamePrompt',idea);
  await expect(page.locator('#previewPrompt')).toHaveText('Create new game');
  await page.click('#previewPrompt');
  await page.click('#cancelChange');
  await expect(page.locator('#gamePrompt')).toHaveValue(idea);
  const original=await save(page,info,'protected');
  expect(original.objects[0].name).toBe('Fernwood Trail');
  expect(original.objects.at(-1).transform.position[0]).toBe(4);
  await page.click('#previewPrompt');
  await expect(page.locator('#createdGame')).toBeVisible();
  const changed=await save(page,info,'alpine');
  expect(changed.objects[0].name).toBe('Glacier Pass');
  expect(changed.gameplay.filter(o=>o.type==='checkpoint')).toHaveLength(2);
  expect(changed.gameplay.find(o=>o.shape==='star').position[2]).toBeLessThan(-18);
  await expect(page.locator('#createdObjective')).toContainText('2 × Coin → ← Bridge');
  expect(changed.objects.map(o=>o.id)).not.toContain(original.objects.at(-1).id);
  await page.click('#playCreated');
  await cross(page,'bridge');
  await expect(page.locator('#gameScore')).toHaveText('2 / 3');
  await move(page,'w',108);
  await expect(page.locator('#gameResult')).toHaveText('Game complete!');
});

test.describe('touch fork',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:375,height:667}});
  test('fork touch · walk the bridge and jump twice offline using the screen controls',async({page,context},info)=>{
    await create(page,forestFork);
    await expect(page.locator('#playCreated')).toBeInViewport({ratio:1});
    await offline(page,await exportGame(page,info,'touch-trail'));
    const client=await context.newCDPSession(page);
    async function press(key,steps,jump=false) {
      const touches=[];
      for (const k of jump?[key,'jump']:[key]) {
        const control=page.locator('[data-key="'+k+'"]');
        await expect(control).toBeInViewport({ratio:1});
        const {x,y,width,height}=await control.boundingBox();
        touches.push({id:touches.length+1,x:x+width/2,y:y+height/2});
      }
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touches});
      await move(page,'',steps);
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    try {
      await expect(page.locator('#gameMessage')).toContainText('Stones');
      await page.screenshot({path:info.outputPath('touch-fork.png')});
      await press('w',25);
      await press('a',30);
      await press('w',125);
      await press('d',30);
      await press('w',108);
      await expect(page.locator('#gameResult')).toHaveText('Game complete!');
      await page.tap('#gameWinRestart');
      await expect(page.locator('#gameCheckpoint')).toContainText('0 / 1');
      await press('w',25);
      await press('d',15);
      await press('w',44);
      await press('w',25,true);
      await press('w',56,true);
      await press('a',15);
      await press('w',108);
      await expect(page.locator('#gameResult')).toHaveText('Game complete!');
      await expect(page.locator('#gameWinStats')).toContainText('Bonus: 0 / 1');
      await page.screenshot({path:info.outputPath('touch-finish.png')});
    } finally {await client.detach();}
  });
});

test('fork · a bonus survives a fall before the first flag, but cannot open the gate',async({page},info)=>{
  await create(page,forestFork);
  const url=await exportGame(page,info,'fall');
  for(const mode of ['editor','offline']){
    if(mode==='editor')await page.click('#playCreated');
    else {
      await page.setViewportSize({width:375,height:667});
      await offline(page,url);
    }
    const score=page.locator('#gameScore'), flag=page.locator('#gameCheckpoint');
    await move(page,'w',42);
    await move(page,'d',36);
    await expect(score).toHaveText('1 / 1');
    await move(page,'a',36);
    await move(page,'w',43);
    await expect(page.locator('#walkTelemetry')).toContainText('falling');
    await move(page,'',67);
    await expect(page.locator('#walkTelemetry')).toContainText('grounded');
    await expect(score).toHaveText('1 / 1',{timeout:900});
    await expect(flag).toContainText('0 / 1');
    // Walk through the same bonus a second time, then take the other route.
    await move(page,'w',42);
    await move(page,'d',36);
    await expect(score).toHaveText('1 / 1');
    await move(page,'a',66);
    await move(page,'w',108);
    await move(page,'d',30);
    await move(page,'d',15);
    await move(page,'w',53);
    await move(page,'a',15);
    await move(page,'w',40);
    await expect(flag).toContainText('0 / 1');
    await expect(page.locator('#gameWin')).toBeHidden();
    await expect(page.locator('#gameMessage')).toContainText('Kontrollpunkt 1');
    await move(page,'s',42);
    await expect(flag).toContainText('1 / 1');
    await move(page,'w',80);
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await expect(score).toHaveText('1 / 1');
    await page.click('#gameWinRestart');
    await expect(score).toHaveText('0 / 1');
    if(mode==='editor')await page.keyboard.press('Escape');
  }
});

import {scanFile} from './fixture.js';
const roomIsland='Add a second island to my room scan with a portal, a wooden bridge, a lighthouse and a palm tree.';
function enclosedRoom() {
  return scanFile([-6,0,-6,-6,0,6,6,0,6,6,0,-6,-6,3,-6,-6,3,6,6,3,6,6,3,-6],
    [0,1,2,0,2,3,0,4,1,1,4,5,1,5,2,2,5,6,2,6,3,3,6,7,3,7,0,0,7,4]);
}

async function playReturn(page,info,tag,project) {
  const score=page.locator('#gameScore'),cue=page.locator('#gameMessage');
  await expect(score).toHaveText('0 / 1');
  await expect(cue).toContainText('blue portal');
  await page.screenshot({path:info.outputPath(tag+'-room.png')});
  await move(page,'w',38);
  await expect(cue).toContainText('collect the gold gem');
  const position=async()=>{
    const text=await page.locator('#walkTelemetry').textContent();
    expect(text).toContain('grounded');
    return text.match(/-?\d+\.\d+/g).map(Number);
  };
  const [x,,z]=await position();
  const deck=project.objects.find(o=>o.name==='Bridge deck').transform;
  expect(Math.abs(x-deck.position[0])).toBeLessThan(deck.scale[0]/2);
  expect(Math.abs(z-deck.position[2])).toBeLessThan(deck.scale[2]/2);
  if (page.viewportSize().width<=650) {
    const hud=await page.locator('#gameHud').boundingBox();
    const toast=await page.locator('#toast').boundingBox();
    expect(toast.y).toBeGreaterThan(hud.y+hud.height);
  }
  await page.screenshot({path:info.outputPath(tag+'-deck.png')});
  for(let i=0;i<26 && await score.innerText()==='0 / 1';i++) await move(page,'w',6);
  await expect(score).toHaveText('1 / 1');
  await expect(page.locator('#gameWin')).toBeHidden();
  await expect(cue).toContainText('return portal');
  await page.screenshot({path:info.outputPath(tag+'-island.png')});
  await move(page,'s',190);
  await expect(page.locator('#gameResult')).toHaveText('Game complete!');
  const [rx,,rz]=await position();
  const [sx,,sz]=project.walk.spawn;
  expect(Math.hypot(rx-sx,rz-sz)).toBeLessThan(1.1);
  await page.screenshot({path:info.outputPath(tag+'-return.png')});
  await page.click('#gameWinRestart');
  await expect(score).toHaveText('0 / 1');
  await expect(cue).toContainText('blue portal');
}

test('room island · one English request, manual object, full portal quest and reversible night edit',async({page},info)=>{
  const scan=enclosedRoom();
  await writeFile(info.outputPath(scan.name),scan.buffer);
  await page.setInputFiles('#fileInput',scan);
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await manual(page);
  const before=await save(page,info,'original-room');
  expect(before.objects.at(-1).transform.position[0]).toBe(4);
  await expect(page.locator('#promptLimits')).toContainText('400');
  await page.fill('#gamePrompt',roomIsland);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Take the blue portal');
  await expect(page.locator('#applyPrompt')).toHaveText(/portal/i);
  await page.click('#applyPrompt');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const day=await save(page,info,'room-island');
  // Include the saved editor camera, selection and route as well as the
  // collision geometry, decorations, rules, manual object and player start.
  const exact=(a,b)=>expect(a).toEqual(b);
  expect(day.objects.slice(0,before.objects.length)).toEqual(before.objects);
  expect(day.objects.filter(o=>o.portal)).toHaveLength(2);
  expect(day.editor.bridgePath).toHaveLength(4);
  expect(day.gameplay.map(o=>o.type)).toEqual(['collectible','goal']);
  expect(day.scenery.map(o=>o.assetId)).toEqual(['lighthouse-small-v1','palm-tree-v1']);
  const meadow=day.objects.find(o=>o.name==='Island meadow').transform;
  for(const prop of day.scenery) for(const axis of [0,2])
    expect(Math.abs(prop.position[axis]-meadow.position[axis])).toBeLessThan(meadow.scale[axis]/2);
  await page.click('#undoPrompt');
  exact(await save(page,info,'room-undo'),before);
  await page.click('#redoPrompt');
  exact(await save(page,info,'room-redo'),day);
  const dayURL=await exportGame(page,info,'room-island');
  await page.click('#gameBtn');
  await playReturn(page,info,'day',day);
  await page.keyboard.press('Escape');
  await page.fill('#gamePrompt','Make it night and widen only the bridge.');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('2 → 3');
  await page.click('#applyPrompt');
  const night=await save(page,info,'night-island');
  expect(night.presentation.lighting).toBe('moonlight');
  expect(night.objects.find(o=>o.name==='Bridge deck').transform.scale[0]).toBe(3);
  for(const k of ['gameplay','scenery','walk','route','timeLimit']) expect(night[k]).toEqual(day[k]);
  expect(night.editor.bridgePath).toEqual(day.editor.bridgePath);
  const unchanged=p=>p.objects.filter(o=>!['Bridge deck','Rail','Post'].includes(o.name));
  expect(unchanged(night)).toEqual(unchanged(day));
  await page.click('#undoPrompt');
  exact(await save(page,info,'light-undo'),day);
  await page.click('#redoPrompt');
  exact(await save(page,info,'light-redo'),night);
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('night-island.agc'));
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.setInputFiles('#projectScanInput',scan);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  exact(await save(page,info,'room-reopened'),night);
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const url=await exportGame(page,info,'night-island');
  await page.click('#gameBtn');
  await playReturn(page,info,'night',night);
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:375,height:667});
  await offline(page,url);
  await playReturn(page,info,'standalone',night);
  await offline(page,dayURL);
  await playReturn(page,info,'standalone-day',day);
});

test('private · visible limits before typing, no clipped web request or draft on a mode change',async({page},info)=>{
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  const posts=[];
  await page.route('**/v1/plan',route=>{
    posts.push(route.request().postDataJSON());
    return route.fulfill({headers:{'X-AGC-Simulation':'1'},json:{brief:'Make it night and widen the bridge.'}});
  });
  await page.setViewportSize({width:375,height:667});
  const label=page.locator('#plannerLabel'), draft=page.locator('#firstIdea');
  await expect(label).toHaveText('Web AI · 8,000 characters · May use credits');
  await expect(label).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath('web-mode.png')});
  const exact='> Give this crossing more space after dark. '.padEnd(7999,'x')+'🌲';
  const over=exact+'!';
  await draft.fill(over);
  await expect(page.locator('#sendIdea')).toBeDisabled();
  await draft.press('Enter');
  await expect(draft).toHaveValue(over);
  await expect(page.locator('#ideaWarning')).toContainText('8,000');
  await page.click('#plannerOptions summary');
  await page.selectOption('#plannerMode','rules');
  await expect(label).toContainText('Built-in rules · 8,000');
  await expect(draft).toHaveValue(over);
  await expect(page.locator('#sendIdea')).toBeDisabled();
  await draft.fill(exact);
  await expect(page.locator('#sendIdea')).toBeEnabled();
  await page.setViewportSize({width:1060,height:740});
  await create(page,'Two islands connected by a wooden bridge. One crystal to unlock the gate.');
  await page.click('#editCreated');
  const input=page.locator('#gamePrompt'), limit=page.locator('#promptLimits');
  await expect(input).toHaveValue('');
  await expect(limit).toContainText('Built-in rules · 400 characters · Web AI · 8,000');
  await input.fill(over);
  await input.press('Enter');
  await expect(input).toHaveValue(over);
  await expect(page.locator('#previewPrompt')).toBeDisabled();
  await expect(page.locator('#webEdit')).toBeHidden();
  await expect(limit).toContainText('Over 8,000');
  expect(posts).toEqual([]);
  await input.fill(exact);
  await expect(page.locator('#previewPrompt')).toBeDisabled();
  await page.click('#webEdit');
  await expect(page.locator('#promptStatus')).toContainText('Simulation');
  await expect(page.locator('#promptStatus')).toContainText('→');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  await expect(input).toHaveValue(exact);
  expect(posts).toEqual([{prompt:exact}]);
});

test('fork boundaries · a fall resets the mandatory coin and a scripted bonus but not the passive one',async({page},info)=>{
  await create(page,'A forest fork. Collect a coin before the fork. One bonus crystal and one optional star. Unlock the gate at the checkpoint.');
  const project=await save(page,info,'with-rules');
  const star=project.gameplay.find(o=>o.optional && o.shape==='star');
  star.rules=[{event:'collected',action:{type:'showMessage',text:'Bonus star picked up'}}];
  await page.reload();
  await page.setInputFiles('#projectInput',{name:'with-rules.agc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
  await page.click('#gameBtn');
  const score=page.locator('#gameScore');
  await move(page,'w',42);
  await expect(score).toHaveText('1 / 3');
  await move(page,'d',36);
  await move(page,'s',10);
  await expect(score).toHaveText('3 / 3');
  await expect(page.locator('#gameMessage')).toContainText('Bonus star picked up');
  await move(page,'a',36);
  await move(page,'w',53);
  await expect(page.locator('#walkTelemetry')).toContainText('falling');
  await move(page,'',67);
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  await expect(score).toHaveText('1 / 3');
  await move(page,'w',42);
  await expect(score).toHaveText('2 / 3');
  await move(page,'d',36);
  await expect(score).toHaveText('2 / 3');
  await move(page,'s',10);
  await expect(score).toHaveText('3 / 3');
  await expect(page.locator('#gameMessage')).toContainText('Bonus star picked up');
  await page.click('#gameRestart');
  await expect(score).toHaveText('0 / 3');
});

test('room extras · keep existing mission, state the missing prop and preview only valid additions',async({page},info)=>{
  await page.setInputFiles('#fileInput',enclosedRoom());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await page.fill('#gamePrompt','Give me a mission in this room to collect two coins.');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const original=await save(page,info,'existing');
  expect(original.gameplay.filter(o=>o.shape==='coin')).toHaveLength(2);
  await page.fill('#gamePrompt','Build a second island with a portal, a bridge, a palm tree and a moon puppy.');
  await page.click('#previewPrompt');
  const review=page.locator('#promptStatus');
  await expect(review).toContainText('Existing game rules kept');
  await expect(review).toContainText('Not found locally: moon puppy');
  await page.click('#applyPrompt');
  const after=await save(page,info,'extended');
  expect(after.gameplay).toEqual(original.gameplay);
  expect(after.route).toEqual(original.route);
  expect(after.objects.filter(o=>o.portal)).toHaveLength(2);
  expect(after.scenery.map(o=>o.assetId)).toEqual(['palm-tree-v1']);
});

import { ideaLines, reachable, rotateDraft } from './mobile-typing.js';

test.describe('keyboard and rotation',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:375,height:667}});
  test('private · edit a long idea, close the keyboard, play once and revise the same project',async({page,context,browserName},info)=>{
    const web=await page.locator('#plannerMode').inputValue()==='web';
    const calls=[],unexpected=[];
    await page.evaluate(()=>{
      window.mobileActions=[];
      for(const id of ['sendIdea','playCreated','previewPrompt','applyPrompt'])
        document.getElementById(id).addEventListener('click',()=>window.mobileActions.push(id));
    });
    await page.route('**/v1/plan',route=>{
      calls.push(route.request().postDataJSON());
      return route.fulfill({headers:{'X-AGC-Simulation':'1'},json:{brief:'Forest trail. Three crystals unlock the exit gate.'}});
    });
    page.on('request',r=>{
      const u=new URL(r.url());
      if (u.origin!==origin && /^https?:$/.test(u.protocol) || r.method()==='POST' && u.pathname!=='/v1/plan')
        unexpected.push(u.pathname);
    });
    const idea=page.locator('#firstIdea'), send=page.locator('#sendIdea');
    const draft=await rotateDraft(page,info,idea,send,ideaLines,'two','three');
    expect(draft.length).toBeGreaterThan(400);
    await idea.press('Escape');
    await expect(idea).toHaveValue(draft);
    await page.tap('#projectMore');
    await page.tap('#closeProjectSheet');
    await expect(idea).toHaveValue(draft);
    await expect(page.locator('#createdGame')).toBeHidden();
    expect(await page.evaluate(()=>window.mobileActions)).toEqual([]);
    expect(calls).toEqual([]);
    await page.setViewportSize({width:375,height:667});
    await reachable(send);
    await send.tap();
    const play=page.locator('#playCreated');
    await expect(play).toBeFocused();
    await reachable(play);
    if (web) await expect(page.locator('#createdNotes')).toContainText('Simulation');
    await page.screenshot({path:info.outputPath('ready.png')});
    await play.tap();
    await expect(page.locator('#gameScore')).toHaveText('0 / 3');
    const forward=page.locator('[data-key="w"]');
    await reachable(forward);
    if(browserName==='chromium'){
      const c=await context.newCDPSession(page);
      try {
        const {x,y,width,height}=await forward.boundingBox();
        await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
        await move(page,'',380);
        await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      } finally { await c.detach(); }
    } else await move(page,'w',380);
    await expect(page.locator('#gameScore')).toHaveText('3 / 3');
    await expect(page.locator('#gameWin')).toBeVisible();
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await reachable(page.locator('#gameWinExit'));
    await page.screenshot({path:info.outputPath('won.png')});
    await page.tap('#gameWinExit');
    await expect(page.locator('#gameHud')).toBeHidden();
    await page.tap('#advancedTab');
    await manual(page);
    const saveMobile=async name=>{
      await page.tap('#projectMore');
      return save(page,info,name);
    };
    const before=await saveMobile('before');
    expect(before.objects.at(-1).transform.position[0]).toBe(4);
    expect(before.gameplay.filter(o=>o.type==='collectible')).toHaveLength(3);
    expect(before.gameplay.some(o=>o.gate)).toBe(true);
    await page.tap('#promptShortcut');
    const input=page.locator('#gamePrompt'),preview=page.locator('#previewPrompt');
    await expect(input).toBeFocused();
    const change=await rotateDraft(page,info,input,preview,[
      'Keep my forest.', 'Keep the same goal.', 'Keep the path.', 'Keep the box.',
      'Keep the trees.', 'Leave the ground alone.', 'Set the timer to 40 seconds.',
      'Keep the start.', 'Keep the pickups.', 'Keep the gate.', 'Keep the objects.',
      'Only change the time.', 'END-TIMER',
    ],'40','60');
    await preview.tap();
    await expect(page.locator('#promptStatus')).toContainText('60 s');
    await reachable(page.locator('#applyPrompt'));
    await page.tap('#applyPrompt');
    const after=await saveMobile('after');
    expect(after).toEqual({...before,timeLimit:60});
    await expect(page.locator('#chatHistory')).toContainText('END-TIMER');
    expect(change).toContain('60 seconds');
    expect(await page.evaluate(()=>window.mobileActions)).toEqual(['sendIdea','playCreated','previewPrompt','applyPrompt']);
    expect(calls).toEqual(web?[{prompt:draft}]:[]);
    expect(unexpected).toEqual([]);
  });
});

const trail='Erstelle einen Waldweg mit sicherer Brücke und einer Abkürzung über Trittsteine. Ein Kontrollpunkt öffnet das Ziel.';
const spacing='Ändere nur den Abstand der Trittsteine. Behalte die Brücke und den Kontrollpunkt.';
async function playEditedTrail(page,info,stage) {
  const flags=page.locator('#gameCheckpoint'), win=page.locator('#gameWin');
  for (const branch of ['stones','bridge']) {
    await expect(win).toBeHidden();
    await expect(flags).toContainText('0 / 1');
    await cross(page,branch);
    if (branch==='bridge') {
      // After a victory and restart, go around the flag and walk into the lock.
      await move(page,'d',15);
      await move(page,'w',53);
      await move(page,'a',15);
      await move(page,'w',40);
      await expect(flags).toContainText('0 / 1');
      await expect(page.locator('#gameMessage')).toContainText('Kontrollpunkt 1');
      await expect(page.locator('#walkTelemetry')).toContainText('-27.54');
      await expect(win).toBeHidden();
      await page.screenshot({path:info.outputPath(stage+'-locked.png')});
      await move(page,'s',42);
    } else await move(page,'w',38);
    await expect(flags).toContainText('1 / 1');
    await move(page,'w',80);
    await expect(win).toBeVisible();
    await expect(page.locator('#gameResult')).toHaveText('Game complete!');
    await page.screenshot({path:info.outputPath(stage+'-'+branch+'-win.png')});
    await page.click('#gameWinRestart');
  }
  await expect(flags).toContainText('0 / 1');
  await expect(win).toBeHidden();
}
test('step edit · only move outer stones, keep the lock on both paths through reopen and export',async({page},info)=>{
  await create(page,trail);
  await page.click('#editCreated');
  await manual(page);
  const original=await save(page,info,'original');
  expect(original.objects.at(-1).transform.position[0]).toBe(4);
  await page.fill('#gamePrompt',spacing);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('1,15 → 1,00 m');
  await page.screenshot({path:info.outputPath('preview.png')});
  await page.click('#applyPrompt');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#gameBtn');
  await playEditedTrail(page,info,'edited');
  await page.keyboard.press('Escape');

  const saved=await save(page,info,'Waldweg');
  const expected=structuredClone(original);
  for (const [i,z] of [[1,-8.1],[3,-13.9]]) {
    const stone=expected.objects.find(o=>o.name==='Stepping stone '+i);
    expect(stone.transform.position[2]).not.toBeCloseTo(z);
    stone.transform.position[2]=z;
  }
  expect(saved).toEqual(expected);
  await page.click('#undoPrompt');
  expect(await save(page,info,'undo')).toEqual(original);
  await page.click('#redoPrompt');
  expect(await save(page,info,'redo')).toEqual(saved);
  const impossible='Setze den Abstand der Trittsteine auf 12 Meter.';
  await page.fill('#gamePrompt',impossible);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('1,00 bis 1,40 m');
  await expect(page.locator('#gamePrompt')).toHaveValue(impossible);
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await page.screenshot({path:info.outputPath('rejected.png')});
  expect(await save(page,info,'preserved')).toEqual(saved);
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('preserved.agc'));
  await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
  expect(await save(page,info,'reopened')).toEqual(saved);
  await page.click('#gameBtn');
  await playEditedTrail(page,info,'reopened');
  await page.keyboard.press('Escape');
  const url=await exportGame(page,info,'Waldweg');
  await page.setViewportSize({width:375,height:667});
  await offline(page,url);
  await playEditedTrail(page,info,'offline');
});

test('coastal fork · stop rain, retain wet boards and a moved rock through undo, reopen and export', async({page},info)=>{
  const {PerspectiveCamera,Vector3}=await import('three');
  await create(page,'Eine Küste nach dem Regen mit sicherer Holzbrücke und einem schwierigen Nebenweg. Ein Kontrollpunkt am anderen Ufer öffnet das Ziel.');
  await expect(page.locator('#createdNotes')).toContainText('nasse Planken');
  await page.click('#editCreated');
  const start=await save(page,info,'start');
  expect(start.objects[0].source.fileName).toBe('agc-v3-island-left.glb');
  expect(start.presentation.coastWeather).toBeUndefined();
  expect(start.presentation.coastBoards).toBe('wet');
  expect(start.gameplay.find(o=>o.gate)).toMatchObject({checkpointGate:true});
  expect(start.gameplay.find(o=>o.type==='checkpoint').position[2]).toBeLessThan(-15);

  // Project a free spot on the far shore into the editor, then actually
  // place the decoration with the same mouse interaction as a hand edit.
  const rock=start.scenery.find(o=>o.kind==='rock');
  async function mode(id) {
    await page.click('#promptPlus');
    await page.click(id);
    await page.click('#promptPlus');
  }
  await mode('#sceneryMode');
  await page.selectOption('#scenerySelect',rock.id);
  await page.click('#sceneryMove');
  const rect=await page.locator('#sceneCanvas').boundingBox();
  const view=start.editor.camera;
  const camera=new PerspectiveCamera(42,rect.width/rect.height,view.near,view.far);
  camera.position.fromArray(view.position);
  camera.lookAt(...view.target);
  camera.updateMatrixWorld();
  const p=new Vector3(4,0,-19).project(camera);
  await page.mouse.click(rect.x+rect.width*(1+p.x)/2, rect.y+rect.height*(1-p.y)/2);
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
  await mode('#editMode');
  const moved=await save(page,info,'moved');
  const pos=moved.scenery.find(o=>o.id===rock.id).position;
  expect(pos).not.toEqual(rock.position);
  expect(pos[0]).toBeCloseTo(4,0);
  expect(pos[2]).toBeCloseTo(-19,0);
  const edit=async(text,label)=>{
    await page.fill('#gamePrompt',text);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText(label);
    await page.click('#applyPrompt');
  };
  // Start with a real shower so the requested change has an observable effect.
  await edit('Make it rain','Turn on rain');
  const rain=await save(page,info,'rain');
  expect(rain).toEqual({...moved,presentation:{...moved.presentation,coastWeather:'rain'}});
  await page.click('#gameBtn');
  await move(page,'',20);
  await page.screenshot({path:info.outputPath('shower.png')});
  await page.keyboard.press('Escape');
  await edit('Beende den Regen, die Holzbretter bleiben nass.','Wet wooden planks');
  expect(await save(page,info,'german')).toEqual(moved);
  await page.click('#undoPrompt');
  expect(await save(page,info,'undo-rain')).toEqual(rain);
  await edit('Stop the rain but keep the wooden boards wet. Leave everything else alone.','Wet wooden planks');
  expect(await save(page,info,'Coast')).toEqual(moved);
  await page.click('#gameBtn');
  await playEditedTrail(page,info,'coast');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('Coast.agc'));
  await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
  expect(await save(page,info,'reopened')).toEqual(moved);
  await page.click('#gameBtn');
  await playEditedTrail(page,info,'loaded');
  await page.keyboard.press('Escape');
  const url=await exportGame(page,info,'Coast');
  await page.setViewportSize({width:375,height:667});
  await offline(page,url);
  await playEditedTrail(page,info,'independent');
});

test.describe('coastal controls',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:780},deviceScaleFactor:1});
  test('coastal fork · the marked path needs no jumps or directions at the start',async({page,context,browserName},info)=>{
    test.skip(browserName!=='chromium','Requires Chromium touch input');
    const client=await context.newCDPSession(page);
    try {
      await page.fill('#firstIdea','A small coast after the rain, a safe wooden bridge and a harder side trail. A checkpoint unlocks the goal on the far bank. Moonlight.');
      await page.tap('#sendIdea');
      await expect(page.locator('#createdNotes')).toContainText('wet boards');
      await page.tap('#playCreated');
      await expect(page.locator('#gameMessage')).not.toContainText('Bridge');
      await page.screenshot({path:info.outputPath('mobile.png')});
      async function hold(key,n) {
        const arrow=page.locator('[data-key="'+key+'"]');
        await expect(arrow).toBeInViewport();
        const {x,y,width,height}=await arrow.boundingBox();
        await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
        await move(page,'',n);
        await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }
      await hold('w',25);
      await hold('a',30);
      await hold('w',67);
      await expect(page.locator('#walkTelemetry')).toContainText('-11.');
      await page.screenshot({path:info.outputPath('wet.png')});
      await hold('w',58);
      await hold('d',30);
      await hold('w',38);
      await expect(page.locator('#gameCheckpoint')).toContainText('1 / 1');
      await page.screenshot({path:info.outputPath('activated.png')});
      await hold('w',53);
      await page.screenshot({path:info.outputPath('lit.png')});
      await hold('w',24);
      await expect(page.locator('#gameWin')).toBeVisible();
      await page.tap('#gameWinRestart');
      await expect(page.locator('#gameCheckpoint')).toContainText('0 / 1');
      await page.tap('#gameExit');
    } finally {await client.detach();}
  });
});

async function webRoom(page, respond) {
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  const calls=[];
  await page.route('**/v1/plan',async route=>{
    calls.push(route.request().postDataJSON());
    const brief=await respond(calls.length,route);
    if (brief!==undefined) await route.fulfill({headers:{'X-AGC-Simulation':'1'},json:{brief}});
  });
  await page.setInputFiles('#fileInput',enclosedRoom());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await expect(page.locator('#composer #webEdit')).toBeVisible();
  await expect(page.locator('#promptLimits')).toContainText('Web AI · 8,000 characters · May use credits');
  expect(calls).toEqual([]);
  return calls;
}

test('private · assisted crossing uses the interpretation, scans stay local, undo restores the room',async({page},info)=>{
  const calls=await webRoom(page,()=> 'Add a second island with a portal, a bridge, a lighthouse and a palm tree.');
  await manual(page);
  const before=await save(page,info,'pre-ai');
  await page.click('#promptPlus');
  await page.click('#talkMode');
  const idea='Can you connect my room to a distant island with a bridge via a portal plus that coastal beacon and tropical tree please?';
  const field=page.locator('#gamePrompt');
  await field.fill(idea);
  await field.press('Enter');
  await page.evaluate(()=>document.getElementById('webEdit').click());
  expect(calls).toEqual([]);
  await page.dblclick('#composer #webEdit');
  const status=page.locator('#promptStatus');
  await expect(status).toContainText('Simulation');
  await expect(status).toContainText('Take the blue portal');
  await expect(field).toHaveValue(idea);
  await page.click('#applyPrompt');
  const world=await save(page,info,'ai-crossing');
  expect(world.objects.slice(0,before.objects.length)).toEqual(before.objects);
  expect(world.objects.filter(o=>o.portal)).toHaveLength(2);
  expect(world.editor.bridgePath).toHaveLength(4);
  expect(world.scenery.map(o=>o.assetId)).toEqual(['lighthouse-small-v1','palm-tree-v1']);
  expect(JSON.stringify(world)).not.toContain(idea);
  await page.click('#gameBtn');
  await playReturn(page,info,'ai-room',world);
  await page.keyboard.press('Escape');
  await page.click('#undoPrompt');
  const restored=await save(page,info,'ai-restored');
  for(const key of ['objects','scenery','gameplay','presentation']) expect(restored[key]).toEqual(before[key]);
  expect(calls).toEqual([{prompt:idea}]);
});

test('private · assisted partial route and mixed edits remain one local preview each',async({page},info)=>{
  const calls=await webRoom(page,n=>n===1?
    'Add a second island with a portal and a bridge. Add a lighthouse. Add a palm tree and animate a whale.':
    'Make it night. Add two trees. Add a checkpoint.');
  const text='I need an island to explore over a bridge with a portal. '.padEnd(490,' ')+'Give it a palm and beacon too. Animate a whale for me.';
  await page.fill('#gamePrompt',text);
  await page.click('#webEdit');
  const status=page.locator('#promptStatus');
  await expect(status).toContainText('Only the verified parts');
  await expect(status).toContainText('Take the blue portal');
  await expect(page.locator('#gamePrompt')).toHaveValue(text);
  await page.click('#applyPrompt');
  const project=await save(page,info,'partial');
  expect(project.scenery.map(o=>o.assetId)).toEqual(['lighthouse-small-v1','palm-tree-v1']);
  await page.click('#undoPrompt');
  const other='Mach die Umgebung dunkel, zwei Bäume wären schön und einen Ort zum Wiedereinsteigen.';
  await page.fill('#gamePrompt',other);
  await page.click('#webEdit');
  await expect(status).toContainText('Simulation');
  await page.click('#applyPrompt');
  const result=await save(page,info,'mixed');
  expect(result.presentation.lighting).toBe('moonlight');
  expect(result.scenery).toHaveLength(2);
  expect(result.gameplay.filter(o=>o.type==='checkpoint')).toHaveLength(1);
  expect(calls).toEqual([{prompt:text},{prompt:other}]);
});

test('private · assisted planning preserves the draft on interruption, outage and invalid replies',async({page},info)=>{
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  const calls=await webRoom(page,async(n,route)=>{
    if(n===1) {await held; return 'Add two trees.';}
    if(n===2) return route.abort();
    if(n===3) return 'Inject <script>alert(1)</script>';
    return 'Add a tree.';
  });
  const field=page.locator('#gamePrompt'), status=page.locator('#promptStatus');
  await field.fill('An orchard would be lovely.');
  const first=page.waitForRequest('**/v1/plan');
  await page.click('#webEdit');
  await first;
  await page.click('#cancelPrompt');
  await expect(field).toHaveValue('An orchard would be lovely.');
  await field.fill(roomIsland);
  release();
  await page.click('#webEdit');
  await expect(status).toContainText('Web AI unavailable');
  await expect(status).toContainText('Take the blue portal');
  await page.click('#cancelPrompt');
  await expect(field).toHaveValue(roomIsland);
  await field.fill('Make it night');
  await page.click('#webEdit');
  await expect(status).toContainText('Web AI unavailable');
  await page.click('#applyPrompt');
  const saved=await save(page,info,'fallback-light');
  expect(saved.presentation.lighting).toBe('moonlight');
  expect(saved.scenery||[]).toHaveLength(0);
  expect(saved.objects.some(o=>o.portal)).toBe(false);
  await field.fill('Connect my room to a wild island with a bridge and a portal through a cave.');
  await page.click('#webEdit');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#promptChoices')).toContainText('Island with bridge');
  await page.getByRole('button',{name:'Island with bridge',exact:true}).click();
  await expect(status).toContainText('Alternative route only');
  await expect(status).toContainText('Take the blue portal');
  await page.click('#cancelPrompt');
  await expect(field).toHaveValue(/through a cave/);
  expect(calls).toHaveLength(4);
});

test('private · assisted conflicting output cannot change explicit amounts, exclusions or create a new scene',async({page},info)=>{
  const calls=await webRoom(page,n=>['Add 5 trees.', 'Add a guard. Make it night.', 'Create a new game with three coins.',
    'Build a second island with a bridge. Add a portal. Add a lighthouse. Add a palm tree.'][n-1]);
  const submit=async text=>{
    await page.fill('#gamePrompt',text);
    await page.click('#webEdit');
    await expect(page.locator('#promptStatus')).toContainText('Simulation');
  };
  await submit('Füge zwei Bäume hinzu.');
  await page.click('#applyPrompt');
  const forest=await save(page,info,'two-trees');
  expect(forest.scenery).toHaveLength(2);
  await submit('Make it night. Do not add a guard.');
  await page.click('#applyPrompt');
  const night=await save(page,info,'night-no-guard');
  expect(night.presentation.lighting).toBe('moonlight');
  expect(night.gameplay).toEqual(forest.gameplay);
  expect(night.scenery).toEqual(forest.scenery);
  await submit('Please add a bench.');
  await page.click('#applyPrompt');
  const bench=await save(page,info,'bench');
  expect(bench.objects).toEqual(forest.objects);
  expect(bench.scenery).toHaveLength(3);
  await submit('Ich will durch ein Portal auf eine Insel gelangen, dort über eine Brücke laufen, mit Leuchtturm und Palme.');
  await expect(page.locator('#promptStatus')).toContainText('Take the blue portal');
  await page.click('#applyPrompt');
  const final=await save(page,info,'split');
  expect(final.scenery.slice(0,3)).toEqual(bench.scenery);
  expect(final.scenery.slice(3).map(o=>o.assetId)).toEqual(['lighthouse-small-v1','palm-tree-v1']);
  expect(calls).toHaveLength(4);
});

test('private · assisted prompt is reachable on phone, drafts survive changes and local tools cost no request',async({page},info)=>{
  const calls=await webRoom(page,()=> 'Add a tree.');
  await page.setViewportSize({width:375,height:667});
  await page.click('#promptShortcut');
  const field=page.locator('#gamePrompt'), button=page.locator('#composer #webEdit');
  await field.fill('A little greenery to the left, please.');
  await reachable(button);
  await expect(page.locator('#promptMode')).toBeHidden();
  await page.screenshot({path:info.outputPath('ai-composer.png')});
  await field.fill('x'.repeat(8001));
  await expect(button).toBeHidden();
  await expect(field).toHaveValue('x'.repeat(8001));
  await expect(page.locator('#promptLimits')).toContainText('Over 8,000');
  await field.fill('Make it night');
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  await page.click('#cancelPrompt');
  expect(calls).toEqual([]);
  await field.fill('A little greenery please.');
  await button.click();
  await expect(page.locator('#promptStatus')).toContainText('Simulation');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(calls).toEqual([{prompt:'A little greenery please.'}]);
});

test('private · assisted new game requires an explicit request and still protects the unsaved room',async({page},info)=>{
  const calls=await webRoom(page,()=> 'Build a new game. A forest with two crystals.');
  await manual(page);
  const before=await save(page,info,'keep-room');
  await manual(page);
  const text='Build a new game with a shady trail and two shiny prizes.';
  await page.fill('#gamePrompt',text);
  await expect(page.locator('#webEdit')).toHaveText('AI · New game');
  await page.click('#webEdit');
  await page.click('#cancelChange');
  await expect(page.locator('#gamePrompt')).toHaveValue(text);
  const saved=await save(page,info,'still-room');
  expect(saved.objects.slice(0,before.objects.length)).toEqual(before.objects);
  expect(saved.objects).toHaveLength(before.objects.length+1);
  expect(calls).toEqual([{prompt:text}]);
});

test('private · assisted missing library file keeps the other models on the verified landing',async({page},info)=>{
  let attempts=0;
  await page.route('**/library/lighthouse-small-v1.glb',route=>{
    attempts++;
    return route.fulfill({status:404,body:''});
  });
  const calls=await webRoom(page,()=>roomIsland);
  await page.fill('#gamePrompt',roomIsland);
  await page.click('#webEdit');
  await expect(page.locator('#promptStatus')).toContainText(/Could not load [^.]*lighthouse/i);
  await expect(page.locator('#promptStatus')).toContainText('Take the blue portal');
  await page.click('#applyPrompt');
  const saved=await save(page,info,'surviving-palm');
  expect(saved.scenery.map(o=>o.assetId)).toEqual(['palm-tree-v1']);
  expect(saved.objects.filter(o=>o.portal)).toHaveLength(2);
  expect(attempts).toBe(1);
  expect(calls).toHaveLength(1);
  await page.click('#undoPrompt');
  const previous=await save(page,info,'undo-partial');
  expect(previous.scenery||[]).toEqual([]);
  expect(previous.objects.filter(o=>o.portal)).toHaveLength(0);
});

const shrinkRequest='Die begehbare Fläche der Insel schrumpft bei jedem Absprung um 20 %. Überlebe vier Sprünge.';
const plankRequest='Build a wooden bridge to a lighthouse. Each plank must collapse as soon as I step off it. Win when I reach the lighthouse.';

async function startFloorReview(page,request) {
  await page.fill('#firstIdea',request);
  await page.click('#sendIdea');
  await expect(page.locator('#surfaceReview')).toBeVisible();
  await expect(page.locator('#createdGame')).toBeHidden();
  await expect(page.locator('#firstIdea')).toHaveValue(request);
  return page.locator('#surfaceReport');
}
async function playFloor(page,info,kind,tag,planks=12) {
  const score=page.locator('#gameScore'), msg=page.locator('#gameMessage'), win=page.locator('#gameWin');
  const assertScore=n=>expect(score).toHaveText(n+' / '+(kind==='shrink'?4:planks));
  const overboard=async()=>{
    await expect(win).toBeVisible();
    await expect(page.locator('#gameResult')).toHaveText('Overboard!');
    await page.click('#gameWinRestart');
    await move(page,'',10);
    await assertScore(0);
  };
  await move(page,'',10);
  await assertScore(0);
  if(kind==='shrink') {
    await expect(msg).toContainText('100 m²');
    await move(page,'d',39);
    await page.keyboard.down('d');
    await page.keyboard.press('Space');
    await move(page,'',48);
    await page.keyboard.up('d');
    await overboard();
    await expect(msg).toContainText('100 m²');
    for (const [i,area] of [80,64,51.2,40.96].entries()) {
      await page.keyboard.down('Space');
      await move(page,'',6);
      await assertScore(i);
      await expect(win).toBeHidden();
      await expect(msg).toContainText(area+' m²');
      if(i===1) {
        await page.keyboard.up('Space');
        await page.keyboard.down('Space');
      }
      if (tag==='offline' && i===1) await page.screenshot({path:info.outputPath('jump.png')});
      await move(page,'',28);
      await page.keyboard.up('Space');
      await assertScore(i+1);
      if(i<3) await expect(win).toBeHidden();
    }
  } else {
    await move(page,'w',55);
    await assertScore(5);
    await page.keyboard.down('s');
    await page.keyboard.press('Space');
    await move(page,'',5);
    await assertScore(6);
    if (tag==='offline') await page.screenshot({path:info.outputPath('jump-back.png')});
    await move(page,'',43);
    await page.keyboard.up('s');
    await overboard();
    await move(page,'w',136);
    await assertScore(planks);
  }
  await expect(win).toBeVisible();
  await expect(page.locator('#gameResult')).toHaveText(kind==='shrink'?'Island survived!':'Game complete!');
  await page.click('#gameWinRestart');
  await move(page,'',5);
  await assertScore(0);
  await expect(win).toBeHidden();
  if(tag!=='offline') await page.click('#gameExit');
}

for (const [kind,text,evidence] of [
  ['shrink',shrinkRequest,'100 → 80 → 64 → 51.2 → 40.96 m²'],
  ['boards',plankRequest,'12 planks · return jump falls']
]) test('surface · '+kind+' success and failure in editor, reopened project and offline HTML',async({page},info)=>{
  const report=await startFloorReview(page,text);
  await expect(report).toContainText(evidence);
  await page.click('#approveSurface');
  await expect(page.locator('#createdGame')).toBeVisible();
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#playCreated');
  await playFloor(page,info,kind,'editor');
  const saved=await save(page,info,kind);
  expect(saved.objects[0].source.fileName).toContain('agc-v6-'+kind);
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath(kind+'.agc'));
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#gameBtn');
  await playFloor(page,info,kind,'reopen');
  const url=await exportGame(page,info,kind);
  await offline(page,url);
  await playFloor(page,info,kind,'offline');
});

test('private · surface · static proposal, two mismatches, cancellation and undo',async({page},info)=>{
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  const responses=['Static island. Win by reaching the finish.',
    'Shrink the island by 35 percent every jump. Survive two jumps.',
    'Walk to a lighthouse over a wooden bridge.'];
  let calls=0;
  await page.route('**/v1/plan',route=>route.fulfill({headers:{'X-AGC-Simulation':'1'},json:{brief:responses[calls++]}}));
  let report=await startFloorReview(page,shrinkRequest);
  await expect(report).toContainText('Simulation');
  await expect(report).toContainText('100 m², expected 80 m²');
  await expect(report).toContainText('40.96 m²');
  await page.click('#discardSurface');
  await expect(page.locator('#firstIdea')).toHaveValue(shrinkRequest);
  await expect(page.locator('#createdGame')).toBeHidden();
  report=await startFloorReview(page,'Build an island shrinking by 20% each jump. Survive four jumps.');
  await expect(report).toContainText('Before fix 1 · Jump 1 · 65 m², expected 80 m²');
  await expect(report).toContainText('Before fix 2 · Landing 2 · early win');
  await expect(report).toContainText('40.96 m²');
  await page.screenshot({path:info.outputPath('correction.png')});
  await page.click('#approveSurface');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#undoSurface');
  await expect(page.locator('#firstIdea')).toBeVisible();
  await expect(page.locator('#firstIdea')).toHaveValue(/Survive four jumps/);
  report=await startFloorReview(page,plankRequest);
  await expect(report).toContainText('A vacated plank still supports the player.');
  await expect(report).toContainText('return jump falls');
  await page.click('#approveSurface');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  expect(calls).toBe(3);
});

test('surface · protect an existing world, explicit unmet rule and one-step restore',async({page},info)=>{
  await create(page,'Make a forest with three coins.');
  await page.click('#editCreated');
  await manual(page);
  const original=await save(page,info,'manual');
  const field=page.locator('#gamePrompt');
  const impossible=shrinkRequest+' Sammle zusätzlich zwei Kristalle.';
  await field.fill(impossible);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Offen');
  await expect(field).toHaveValue(impossible);
  await expect(page.locator('#surfaceReview')).toBeHidden();
  await field.fill(plankRequest);
  await page.click('#previewPrompt');
  await page.click('#discardSurface');
  await expect(field).toHaveValue(plankRequest);
  const kept=await save(page,info,'kept');
  for(const k of ['walk','objects','presentation','scenery','gameplay']) expect(kept[k]).toEqual(original[k]);
  await field.fill(shrinkRequest);
  await page.click('#previewPrompt');
  await page.click('#approveSurface');
  await expect(page.locator('#createdTitle')).toHaveText('Tidebreak');
  await page.click('#undoSurface');
  await expect(field).toHaveValue(shrinkRequest);
  const restored=await save(page,info,'restored');
  for(const k of ['walk','objects','presentation','scenery','gameplay']) expect(restored[k]).toEqual(original[k]);
  await expect(page.locator('#playState')).toHaveText('Ready to play');
});

test('surface · a reopened project missing plank support must not pass or export',async({page},info)=>{
  await startFloorReview(page,plankRequest);
  await page.click('#approveSurface');
  const changed=await save(page,info,'unbroken');
  changed.objects.find(o=>o.name==='Breakaway plank 3').transform.position[0]=8;
  await page.reload();
  await page.setInputFiles('#projectInput',{name:'missing-plank.agc',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(changed))});
  await expect(page.locator('#playState')).toHaveText('Review game');
  await expect(page.locator('#gameReadinessMessages')).toContainText('Missing plank support');
  await expect(page.locator('#exportPlayableBtn')).toBeDisabled();
  await page.click('#gameBtn');
  await expect(page.locator('#gameHud')).toBeHidden();
});

for(const [name,request] of [
  ['pier','Walk to a lighthouse at sunset on 9 wooden planks that break behind me. No extra collectibles.'],
  ['coast',island],
]) test('tidal · relight the '+name+' and preserve the hand edit on undo and reopen',async({page},info)=>{
  if(name==='pier'){
    await startFloorReview(page,request);
    await page.click('#approveSurface');
  } else await create(page,request);
  await page.click('#editCreated');
  await manual(page);
  const before=await save(page,info,'original');
  if(name==='coast') {
    expect(before.editor.bridgePath).toBeTruthy();
    expect(before.objects.some(o=>o.name==='Island meadow')).toBe(true);
  } else expect(before.presentation.coastStyle).toBe('tidal');
  const change=async (text,summary)=>{
    await page.fill('#gamePrompt',text);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText(summary);
    await page.click('#applyPrompt');
  };
  await change('Mach nur das Licht wärmer, lass meine Brücke und die Regeln unverändert.','Warmer light');
  const warm={...before,presentation:{...before.presentation,coastTint:'warm'}};
  expect(await save(page,info,'warm')).toEqual(warm);
  await page.click('#undoPrompt');
  expect(await save(page,info,'unchanged')).toEqual(before);
  await change('Use warmer lighting.','Warmer light');
  await change('Ohne Glow','Glow off');
  await change('Weniger Deko','Less decoration');
  await change('Stop the rain and keep the wooden boards wet.','Wet wooden planks');
  const modified=await save(page,info,'styled');
  expect(modified).toEqual({...before,presentation:{...warm.presentation,
    coastGlow:'off',coastDetail:'sparse',coastBoards:'wet'}});
  await page.reload();
  await page.setInputFiles('#projectInput',info.outputPath('styled.agc'));
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  expect(await save(page,info,'reopened')).toEqual(modified);
  await page.click('#gameBtn');
  await move(page,'',10);
  await page.screenshot({path:info.outputPath('lighting.png')});
  await page.click('#gameExit');
  if(name==='pier'){
    await change('Nacht, aber die Kante muss hell bleiben.','Moonlight');
    const night=await save(page,info,'night');
    const expected={...modified.presentation,lighting:'moonlight',background:'dark'};
    delete expected.coastTime;
    expect(night).toEqual({...modified,presentation:expected});
  }
});

test('tidal · pause and rotate, then allow one finite win pulse after landing',async({page},info)=>{
  // Observe the actual sea shader clock. A redraw of the base mesh alone
  // would produce no sea samples when the paused canvas changes size.
  await page.evaluate(()=>{
    const gl=document.querySelector('#sceneCanvas').getContext('webgl2');
    const get=gl.getUniformLocation.bind(gl);
    window.tideSamples=[];
    // A cached uniform need not be uploaded again after a resize.
    const draw=gl.drawElements.bind(gl);
    gl.drawElements=(...args)=>{
      const loc=get(gl.getParameter(gl.CURRENT_PROGRAM),'clockTime');
      if(loc) window.tideSamples.push(gl.getUniform(gl.getParameter(gl.CURRENT_PROGRAM),loc));
      return draw(...args);
    };
  });
  await startFloorReview(page,'A windy island at sunset. Each jump shrinks it by 12 percent. Win after two safe landings.');
  await page.click('#approveSurface');
  await page.click('#playCreated');
  await move(page,'',16);
  await page.keyboard.press('Space');
  await move(page,'',27);
  await page.click('#gamePause');
  await expect(page.locator('#pauseDialog')).toBeVisible();
  const sample=()=>page.evaluate(()=>window.tideSamples.slice());
  const before=await sample();
  expect(before.length).toBeGreaterThan(5);
  await page.setViewportSize({width:390,height:720});
  await move(page,'',10);
  const rotated=await sample();
  expect(rotated.length).toBeGreaterThan(before.length);
  expect(rotated.at(-1)).toBe(before.at(-1));
  await page.screenshot({path:info.outputPath('paused.png')});
  await page.click('#gameResume');
  await page.keyboard.press('Space');
  await expect(page.locator('#pauseDialog')).toBeHidden();
  await move(page,'',24);
  await expect(page.locator('#gameWin')).toBeVisible();
  const atWin=(await sample()).length;
  await move(page,'',24);
  const settled=await sample();
  expect(settled.length).toBeGreaterThan(atWin);
  await move(page,'',6);
  expect((await sample()).length).toBe(settled.length);
  await page.click('#gameWinRestart');
  await move(page,'',8);
  await expect(page.locator('#gameMessage')).toContainText('100 m²');
});

const countRequest='Baue einen Steg aus acht verwitterten Planken zum Leuchtturm.';
const departure=' Jede Planke stürzt ein, sobald ich sie verlasse.';
for(const [id,extra] of [['B2',''],['B4',' Neben dem Steg stehen zwei Laternen.']])
test('plank quantity · '+id+' from idea to project',async({page},info)=>{
  const report=await startFloorReview(page,countRequest+extra+departure);
  await expect(report).toContainText('Geprüft · 8 Planken');
  const preview=await report.innerText();
  await page.click('#approveSurface');
  await page.click('#playCreated');
  await expect(page.locator('#gameScore')).toHaveText('0 / 8');
  const score=await page.innerText('#gameScore');
  if(id==='B4') await playFloor(page,info,'boards','editor',8);
  else await page.click('#gameExit');
  const saved=await save(page,info,id);
  const planks=saved.objects.filter(o=>o.name.startsWith('Breakaway plank '));
  expect(planks).toHaveLength(8);
  expect(new Set(planks.map(o=>o.id)).size).toBe(8);
  expect(saved.objects[0].source.fileName).toBe('agc-v6-boards-1-8.glb');
  expect(saved.presentation.coastStyle).toBe('tidal');
  expect(saved.gameplay.map(o=>o.type)).toEqual(['goal']);
  expect(saved.gameplay[0].requireAll).toBe(false);
  expect(saved.gameplay[0].position[2]).toBeCloseTo(saved.scenery[0].position[2]);
  await writeFile(info.outputPath(id+'.json'),JSON.stringify({id,preview,score,planks:planks.length,
    floor:saved.objects[0].source.fileName,objectives:saved.gameplay.map(o=>o.name)},null,2));
  if(id==='B4') {
    await page.reload();
    await page.setInputFiles('#projectInput',info.outputPath(id+'.agc'));
    await expect(page.locator('#playState')).toHaveText('Ready to play');
    await page.click('#gameBtn');
    await playFloor(page,info,'boards','reopen',8);
    await offline(page,await exportGame(page,info,id));
    await playFloor(page,info,'boards','offline',8);
  }
});

test('plank quantity · unresolved counts leave the edited project and text untouched',async({page},info)=>{
  await create(page,'A forest with three coins.');
  await page.click('#editCreated');
  await manual(page);
  const saved=await save(page,info,'before');
  for(const number of ['acht oder zehn','31','acht Planken und zehn']){
    const request='Baue einen Steg aus '+number+' verwitterten Planken.'+departure;
    await page.fill('#gamePrompt',request);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText('Wie viele Planken');
    await expect(page.locator('#surfaceReview')).toBeHidden();
    await expect(page.locator('#gamePrompt')).toHaveValue(request);
    expect(await save(page,info,'after')).toEqual(saved);
  }
});

test('private · plank quantity · reject and repair a playable twelve-board suggestion',async({page})=>{
  test.skip(await page.locator('#plannerMode option[value=web]').isDisabled(),'Private production build only');
  let requests=0;
  await page.route('**/v1/plan',route=>{
    requests++;
    return route.fulfill({headers:{'X-AGC-Simulation':'1'},json:{
      brief:'Cross twelve weathered boards that collapse behind me. Reach the lighthouse.'}});
  });
  const report=await startFloorReview(page,countRequest+departure);
  await expect(report).toContainText('Simulation');
  await expect(report).toContainText('Vor Korrektur 1 · Erwartet waren 8 Planken, der Entwurf hat 12.');
  await expect(report).toContainText('Geprüft · 8 Planken');
  await expect(report).not.toContainText('Geprüft · 12 Planken');
  await page.click('#approveSurface');
  await page.click('#playCreated');
  await expect(page.locator('#gameScore')).toHaveText('0 / 8');
  expect(requests).toBe(1);
});
