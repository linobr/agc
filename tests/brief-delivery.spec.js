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
    if (url.protocol==='file:') return route.continue();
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
          window.policies.push([r.mode,r.credentials,r.redirect]);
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
    expect(await page.evaluate(()=>window.policies)).toEqual(Array(5).fill(['same-origin','same-origin','error']));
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
