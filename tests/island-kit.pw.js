import {test,expect} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {keyboardView,reachable} from './mobile-typing.js';

const origin='http://127.0.0.1:41993';
const games=join(process.env.AGC_ISLAND_KIT,'Spiele');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
test.use({hasTouch:true,isMobile:true,deviceScaleFactor:1,actionTimeout:8000});
async function boot(page,record) {
  await page.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if(['file:','blob:','data:'].includes(url.protocol)) return route.continue();
    if(url.origin===origin && req.method()==='GET' && url.pathname.startsWith('/agc/')){
      const path=join(process.env.AGC_TEST_BUILD,url.pathname.slice(5)||'index.html');
      return route.fulfill({path,headers:{'Content-Security-Policy':"connect-src 'self' data: blob:; frame-ancestors 'none'"}});
    }
    record.rejected.push(req.method());
    await route.abort();
  });
  page.on('pageerror',e=>record.errors.push(e.message));
  await page.addInitScript(()=>{
    let now=10;
    performance.now=()=>now;
    window.nextTestFrame=delta=>{now+=delta};
    window.padEvents=[];
    for(const type of ['pointerdown','pointermove','pointercancel','pointerup','keydown'])
      document.addEventListener(type,e=>window.padEvents.push({
        t:now,type,device:e.pointerType,ptr:e.pointerId,trusted:e.isTrusted,
        key:e.target.closest?.('[data-key]')?.dataset.key,x:e.clientX,y:e.clientY,
      }),true);
  });
}
async function advance(page,ms) {
  await page.evaluate(async ms=>{
    while(ms>0) {
      const part=Math.min(40,ms);
      window.nextTestFrame(part);
      ms-=part;
      await new Promise(requestAnimationFrame);
    }
  },ms);
}
const held=page=>page.locator('.touch-controls [data-held]').evaluateAll(nodes=>nodes.map(n=>n.dataset.key).sort());
async function play(page,info,name,stage,record) {
  const north=name==='North';
  const inputs=await page.locator('.touch-controls [data-key]:visible').evaluateAll(list=>list.map(node=>{
    const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return {key:node.dataset.key,x,y,available:r.width>=44 && r.height>=44 && r.left>=0 &&
      r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && document.elementFromPoint(x,y)===node};
  }));
  expect(inputs.filter(k=>!k.available)).toEqual([]);
  expect(inputs.map(k=>k.key).sort()).toEqual(['a','d','jump','s','sprintJump','w']);
  const point=(key,id=1)=>{const {x,y}=inputs.find(b=>b.key===key);return {id,x,y}};
  const out=point(north?'w':'d'),back=point(north?'s':'a'),jump=point('sprintJump',2);
  const cdp=await page.context().newCDPSession(page);
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const row=record[stage]={inputs,states:[]};
  async function check(label,lands,count){
    const state=await page.evaluate(()=>({
      hud:document.querySelector('#gameMessage').innerText,
      score:document.querySelector('#gameScore').innerText,
      result:document.querySelector('#gameWin').hidden?'':document.querySelector('#gameResult').innerText,
      time:document.querySelector('#gameHudTime').innerText,
    }));
    row.states.push({label,...state});
    expect(state.score,label).toBe(lands+' / 4');
    expect(state.hud,label).toContain(count+'/2 · Bonus 0/1');
    expect(state.result,label).toBe(lands===4?'Island survived!':'');
    return state.hud;
  }
  await advance(page,400);
  // The canceled run would fall off the island if the direction stayed held.
  await send('touchStart',out);
  await advance(page,640);
  await send('touchCancel');
  await advance(page,3200);
  expect(await held(page)).toEqual([]);
  await check('interrupted run',0,0);
  await page.tap('#gameRestart');
  await advance(page,400);
  await send('touchStart',out);
  await advance(page,1760);
  await check('rim',0,0);
  await send('touchStart',out,jump);
  await advance(page,320);
  expect(await check('in flight',0,1)).toContain(north?'C✓':'A✓');
  for(const f of [.25,.50,.75,1]){
    await send('touchMove',{id:out.id,x:out.x+(back.x-out.x)*f,y:out.y+(back.y-out.y)*f},jump);
    await advance(page,20);
  }
  expect(await held(page)).toEqual([north?'s':'a','sprintJump']);
  await check('reversed',0,1);
  await page.screenshot({path:info.outputPath(stage+'-turn.png')});
  await advance(page,400);
  await send('touchCancel');
  await advance(page,20);
  expect(await held(page)).toEqual([]);
  await check('both canceled in air',0,1);
  await advance(page,3600);
  await check('safe landing',1,1);
  for(const [key,ms] of (north?[['s',1520],['d',800],['a',800]]:[['a',2320],['d',800]])){
    await send('touchStart',point(key));
    await advance(page,ms);
    await send('touchEnd');
  }
  await check('pair',1,2);
  for(let i=2;i<=4;i++) {
    await page.tap('[data-key=jump]');
    await advance(page,1160);
    await check('landing '+i,i,2);
  }
  await page.screenshot({path:info.outputPath(stage+'-win.png')});
  await page.tap('#gameWinRestart');
  await advance(page,400);
  await check('reset',0,0);
  row.events=await page.evaluate(()=>window.padEvents);
  expect(row.events.every(e=>e.trusted && e.device==='touch')).toBe(true);
  expect(row.events.filter(e=>e.type==='pointercancel')).toHaveLength(3);
  await cdp.detach();
}
async function download(page,selector,path) {
  const file=page.waitForEvent('download',{timeout:15000});
  await page.tap(selector);
  await (await file).saveAs(path);
  return readFile(path);
}
function gameEntry(zip) {
  const offset=30+zip.readUInt16LE(26)+zip.readUInt16LE(28);
  expect(zip.readUInt16LE(8)).toBe(0);
  expect(zip.subarray(30,30+zip.readUInt16LE(26)).toString()).toBe('index.html');
  return zip.subarray(offset,offset+zip.readUInt32LE(18));
}

for(const [name,width,height] of [['Randflug',390,665],['North',844,390]]) {
  test('island kit · '+name+' touch, cancellation, reopened editor and standalone',async({page,browser},info)=>{
    const record={browser:browser.version(),name,width,height,errors:[],rejected:[]};
    await page.setViewportSize({width,height});
    await boot(page,record);
    const file=join(games,name+'.agc');
    const original=JSON.parse(await readFile(file));
    const open=async path=>{
      const picker=page.waitForEvent('filechooser');
      await page.tap('#openProjectBtn');
      await (await picker).setFiles(path);
      await expect(page.locator('#gameReadinessSummary')).toContainText('Turn back in midair');
      await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
    };
    try {
      await page.goto(origin+'/agc/');
      await open(file);
      await page.tap('#projectMore');
      const saved=info.outputPath(name+'.agc');
      const doc=JSON.parse(await download(page,'#exportBtn',saved));
      for(const k of ['version','objects','gameplay','walk','presentation']) expect(doc[k]).toEqual(original[k]);
      await page.reload();
      await open(saved);
      await page.tap('#gameBtn');
      await play(page,info,name,'editor',record);
      await page.tap('#gameExit');
      const zip=await download(page,'#exportPlayableBtn',info.outputPath(name+'.zip'));
      const html=gameEntry(zip);
      const packaged=join(games,name+'.html');
      record.exportHash=digest(html);
      record.packageHash=digest(await readFile(packaged));
      expect(record.exportHash).toBe(record.packageHash);
      await page.goto(pathToFileURL(packaged).href);
      await expect(page.locator('#offlineGameStatus')).toContainText('Hold Sprint jump');
      await page.tap('#offlineGamePlay');
      await play(page,info,name,'offline',record);
      expect(record.offline.states).toEqual(record.editor.states);
      expect(record.errors).toEqual([]);
      expect(record.rejected).toEqual([]);
    } finally {
      await writeFile(info.outputPath(name+'.json'),JSON.stringify(record,null,2));
    }
  });
}

test('island kit · static start from the guide, no helper or sprint required',async({page},info)=>{
  const record={errors:[],rejected:[]};
  await page.setViewportSize({width:390,height:665});
  await boot(page,record);
  await page.goto(origin+'/agc/');
  const guide=await readFile(join(process.env.AGC_ISLAND_KIT,'Start.md'),'utf8');
  const idea=guide.match(/„([^“]+)“/)[1];
  await expect(page.locator('#plannerMode')).toHaveValue('rules');
  await expect(page.locator('#aiSettings')).toBeHidden();
  await expect(page.locator('#aiWelcome')).toBeHidden();
  await page.fill('#firstIdea',idea);
  await expect(page.locator('#plannerInfo')).toContainText('Offline · Lokale Regeln');
  await page.tap('#sendIdea');
  for (const text of ['Pflicht · Kristall A + Wahl · B oder C','A+B / A+C','Bonus ◯ Stern','4 sichere Landungen'])
    await expect(page.locator('#surfaceReport')).toContainText(text);
  await expect(page.locator('#islandAnswer')).toBeHidden();
  await page.screenshot({path:info.outputPath('start.png')});
  await page.tap('#approveSurface');
  await page.tap('#playCreated');
  await advance(page,400);
  await expect(page.locator('#gameMessage')).toContainText('0/2 · Bonus 0/1');
  await expect(page.locator('[data-key=sprintJump]')).toBeHidden();
  await page.tap('[data-key=jump]');
  await advance(page,1160);
  await expect(page.locator('#gameScore')).toHaveText('1 / 4');
  await expect(page.locator('#gameMessage')).toContainText('80 m²');
  await expect(page.locator('#gameWin')).toBeHidden();
  expect(record).toEqual({errors:[],rejected:[]});
});

// Read geometry BEFORE tapping. Locator actions can otherwise scroll a hidden
// button into view and mask a broken layout. A visual viewport is not an IME.
async function roleView(page,info,record,label,letter) {
  const frame=await page.evaluate(()=>{
    const v=visualViewport;
    const areas=['replyLabel','islandAnswer','checkIslandAnswer','cancelIslandAnswer'].map(id=>{
      const el=document.getElementById(id),r=el.getBoundingClientRect();
      const x=r.x+r.width/2,y=r.y+r.height/2;
      return {id,top:r.top,bottom:r.bottom,x,y,
        fits:r.top>=v.offsetTop && r.bottom<=v.offsetTop+v.height &&
          r.left>=0 && r.right<=v.width && el.scrollWidth<=el.clientWidth+1,
        hit:el.contains(document.elementFromPoint(x,y))};
    });
    const field=document.getElementById('islandAnswer');
    return {width:innerWidth,layout:innerHeight,height:v.height,offset:v.offsetTop,areas,
      focused:document.activeElement===field,value:field.value,caret:[field.selectionStart,field.selectionEnd]};
  });
  record.views[label]=frame;
  await page.screenshot({path:info.outputPath(label+'.png'),
    clip:{x:0,y:frame.offset,width:frame.width,height:frame.height}});
  expect(frame).toMatchObject({focused:true,value:letter,caret:[1,1]});
  await expect(page.locator('#replyLabel')).toHaveText('Welcher Kristall ist Pflicht? Einer der beiden anderen genügt zusätzlich. · lokal');
  await expect(page.locator('#firstIdea')).toHaveValue(record.idea);
  for (const r of frame.areas) {
    expect.soft(r.fits && r.hit,label+' '+r.id).toBe(true);
    if(r.id!=='replyLabel') expect(r.bottom-r.top).toBeGreaterThanOrEqual(44);
  }
}

async function watchRoleForm(page) {
  await page.evaluate(()=>{
    const counts=window.roleCounts={submit:0,review:0,approve:0,created:0};
    const byId=id=>document.getElementById(id);
    byId('islandReply').addEventListener('submit',()=>counts.submit++);
    byId('approveSurface').addEventListener('click',()=>counts.approve++);
    for (const [id,attr,key] of [['surfaceReview','open','review'],['createdGame','hidden','created']]) {
      new MutationObserver(list=>{
        // Reassigning hidden=true also generates mutations. Count only
        // transitions, including multiple changes in the same microtask.
        list.forEach(({oldValue,target},i)=>{
          const next=i+1<list.length?list[i+1].oldValue:target.getAttribute(attr);
          if(attr==='open'?oldValue===null && next!==null:oldValue!==null && next===null) counts[key]++;
        });
      }).observe(byId(id),{attributeFilter:[attr],attributeOldValue:true});
    }
  });
}

test('island kit · role rotation, cancel and confirm only A',async({page,browser,browserName},info)=>{
  const guide=await readFile(join(process.env.AGC_ISLAND_KIT,'Start.md'),'utf8');
  const idea=guide.match(/„([^“]+)“/)[1]+' Kristall B ist Pflicht.';
  const record={browser:browser.version(),idea,errors:[],rejected:[],views:{}};
  await boot(page,record);
  // WebKit fails before routing in offline mode. After installing the
  // deny-by-default file route, let WebKit reach that in-memory handler.
  // The dead proxy, CSP and service-worker block stay in force.
  if(browserName==='webkit') await page.context().setOffline(false);
  const portrait={width:375,height:667};
  await page.setViewportSize(portrait);
  await page.goto(origin+'/agc/');
  await watchRoleForm(page);
  const answer=page.locator('#islandAnswer'),field=page.locator('#firstIdea');
  const button=page.locator('#checkIslandAnswer');
  const view=(name,value='A')=>roleView(page,info,record,name,value);
  try {
    await field.tap();
    await keyboardView(page,302);
    await page.keyboard.insertText(idea);
    await reachable(page.locator('#sendIdea'));
    await page.tap('#sendIdea');
    await expect(answer).toBeFocused();
    await page.keyboard.insertText('B');
    await keyboardView(page,152,14);
    await view('before-cancel','B');
    await page.tap('#cancelIslandAnswer');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(idea);
    await expect(answer).toBeHidden();
    await expect(answer).toHaveValue('');
    record.abort=await page.evaluate(()=>window.roleCounts);
    expect(record.abort).toEqual({submit:0,review:0,approve:0,created:0});
    await keyboardView(page,302);
    await reachable(page.locator('#sendIdea'));
    await page.tap('#sendIdea');
    await expect(answer).toBeFocused();
    await expect(answer).toHaveValue('');
    await page.keyboard.insertText('A');
    await keyboardView(page,302);
    await view('portrait');
    await keyboardView(page,152,14);
    await view('short');
    await page.setViewportSize({width:667,height:375});
    await keyboardView(page,132,18);
    await view('landscape');
    // The keyboard can pan the visible rectangle after the last resize.
    for(const [tag,offset] of [['panned',72],['returned',0]]) {
      await page.evaluate(async value=>{
        Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value});
        visualViewport.dispatchEvent(new Event('scroll'));
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      },offset);
      await view(tag);
    }
    await page.setViewportSize(portrait);
    await keyboardView(page,152,14);
    await view('back');
    await reachable(button);
    await button.tap();
    await keyboardView(page,0);
    const report=page.locator('#surfaceReport');
    for(const part of ['Pflicht · Kristall A + Wahl · B oder C','A+B / A+C','4 sichere Landungen','Bonus ◯ Stern','−20 %'])
      await expect(report).toContainText(part);
    await expect(field).toHaveValue(idea);
    await page.tap('#approveSurface');
    await expect(page.locator('#createdObjective')).toContainText('Pflicht · Kristall A + Wahl · B oder C');
    record.applied=await page.evaluate(()=>window.roleCounts);
    expect(record.applied).toEqual({submit:1,review:1,approve:1,created:1});
    await page.tap('#editCreated');
    await verifyRoleDelivery(page,info,record);
    expect(record.errors).toEqual([]);
    expect(record.rejected).toEqual([]);
  } finally {
    await writeFile(info.outputPath('role.json'),JSON.stringify(record,null,2));
  }
});

test('island kit · named quota asks before accepting conflicting instructions',async({page,browser,browserName},info)=>{
  const idea='Sammle beliebige zwei von drei Kristallen. Du musst Kristall B sammeln. Die Insel schrumpft pro Sprung um 20 %. Lande viermal sicher.';
  const record={browser:browser.version(),idea,errors:[],rejected:[]};
  await boot(page,record);
  if(browserName==='webkit') await page.context().setOffline(false);
  await page.setViewportSize({width:390,height:665});
  await page.goto(origin+'/agc/');
  await page.fill('#firstIdea',idea);
  await page.tap('#sendIdea');
  await expect(page.locator('#islandAnswer')).toBeFocused();
  await expect(page.locator('#approveSurface')).toBeHidden();
  record.question=await page.locator('#replyLabel').innerText();
  expect(record.question).toContain('Freie Wahl');
  await page.fill('#islandAnswer','B');
  await page.tap('#checkIslandAnswer');
  await expect(page.locator('#surfaceReport')).toBeVisible();
  record.preview=await page.locator('#surfaceReport').innerText();
  expect(record.preview).toContain('Pflicht · Kristall B + Wahl · A oder C');
  await expect(page.locator('#firstIdea')).toHaveValue(idea);
  expect(record.errors).toEqual([]);
  expect(record.rejected).toEqual([]);
  await writeFile(info.outputPath('conflict.json'),JSON.stringify(record,null,2));
});

test('island kit · named quota keeps B mandatory from preview through offline play',async({page,browser,browserName},info)=>{
  const idea='Sammle zwei von drei Kristallen. Du musst Kristall B sammeln. Die Insel schrumpft pro Sprung um 20 %. Lande viermal sicher.';
  const record={browser:browser.version(),idea,errors:[],rejected:[]};
  await boot(page,record);
  if(browserName==='webkit') await page.context().setOffline(false);
  await page.setViewportSize({width:390,height:665});
  await page.goto(origin+'/agc/');
  try {
    await page.fill('#firstIdea',idea);
    await page.tap('#sendIdea');
    await expect(page.locator('#surfaceReport')).toBeVisible();
    await expect(page.locator('#islandAnswer')).toBeHidden();
    record.preview=await page.locator('#surfaceReport').innerText();
    await page.tap('#approveSurface');
    await page.tap('#playCreated');
    await advance(page,400);
    // Collect A and C before any jump, isolating collection from victory.
    for(const key of 'daw') {
      await page.keyboard.down(key);
      await advance(page,840);
      await page.keyboard.up(key);
    }
    record.firstPair=await page.locator('#gameMessage').innerText();
    record.landings=await page.locator('#gameScore').innerText();
    await page.screenshot({path:info.outputPath('AC.png')});
    expect(record.landings).toBe('0 / 4');
    expect(record.firstPair).toContain('B← + A✓/C✓ 1/2');
    await expect(page.locator('#gameWin')).toBeHidden();
    for(const part of ['Pflicht · Kristall B + Wahl · A oder C','A+B / B+C','4 sichere Landungen','−20 %'])
      expect(record.preview).toContain(part);
    await page.tap('#gameExit');
    await verifyRoleDelivery(page,info,record,'B',true,{bonus:false});
    expect(record.errors).toEqual([]);
    expect(record.rejected).toEqual([]);
  } finally {
    await writeFile(info.outputPath('quota.json'),JSON.stringify(record,null,2));
  }
});

async function verifyRoleDelivery(page,info,record,fixed='A',replay=true,{bonus=true}={}) {
  const save=async file=>{
    await page.tap('#projectMore');
    return JSON.parse(await download(page,'#exportBtn',info.outputPath(file)));
  };
  const original=await save('roles.agc');
  const [goal,...items]=original.gameplay;
  expect(goal).toMatchObject({type:'goal',enabled:true,requireAll:true});
  const names=['Kristall A','Kristall B','Kristall C'];
  if(bonus) names.push('Bonus · Stern');
  expect(items.map(o=>o.name)).toEqual(names);
  expect(items.map(o=>!!o.optional)).toEqual(names.map(n=>n==='Bonus · Stern'));
  expect(new Set(items.map(o=>o.id)).size).toBe(names.length);
  record.recipe=original.objects[0].source.fileName;
  record.ids=Object.fromEntries(items.map(o=>[o.name,o.id]));
  expect(record.recipe).toBe('agc-v6-shrink-20-4-pick-2-of-3-must-'+fixed+'_'+items.slice(0,3).map(o=>o.id).join('_')+'.glb');
  if(!replay) return;
  await page.reload();
  const chooser=page.waitForEvent('filechooser');
  await page.tap('#openProjectBtn');
  await (await chooser).setFiles(info.outputPath('roles.agc'));
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  expect(await save('reopened.agc')).toEqual(original);
  const zip=await download(page,'#exportPlayableBtn',info.outputPath('roles.zip'));
  const path=info.outputPath('roles.html');
  await writeFile(path,gameEntry(zip));
  const run=async stage=>{
    const log=record[stage]=[];
    const check=async(lands,items,won=false)=>{
      const hud=await page.locator('#gameMessage').innerText();
      const score=await page.locator('#gameScore').innerText();
      const result=await page.locator('#gameWin').isVisible()?await page.locator('#gameResult').innerText():'';
      log.push({score,hud,result});
      expect(score).toBe(lands+' / 4');
      expect(hud).toContain(items+'/2'+(bonus?' · Bonus 0/1':''));
      if(!bonus) expect(hud).not.toContain('Bonus');
      expect(result).toBe(won?'Island survived!':'');
    };
    await advance(page,400);
    await check(0,0);
    for(let i=1;i<=4;i++) {
      await page.tap('[data-key=jump]');
      await advance(page,1160);
      await check(i,0);
    }
    // Both alternatives first. Only the final mandatory pickup can win.
    for(const key of fixed==='A'?'adwsd':'dawsa') {
      await page.keyboard.down(key);
      await advance(page,840);
      await page.keyboard.up(key);
      if(key==='w') {
        await check(4,1);
        expect(log.at(-1).hud).toContain(fixed==='A'?'A→ + B✓/C✓':'B← + A✓/C✓');
        await page.screenshot({path:info.outputPath(stage+'-blocked.png')});
      }
    }
    await check(4,2,true);
    await page.tap('#gameWinRestart');
    await advance(page,400);
    await check(0,0);
  };
  await page.tap('#gameBtn');
  await run('reopened');
  await page.tap('#gameExit');
  // WebKit's offline flag also rejects file: navigation. Deny even the
  // editor origin and load the actual ZIP entry before setting the flag.
  await page.route(/^https?:/,route=>{
    record.rejected.push(route.request().method());
    return route.abort();
  });
  await page.goto(pathToFileURL(path).href,{timeout:8000});
  await expect(page.locator('#offlineGamePlay')).toBeEnabled();
  await page.context().setOffline(true);
  await page.tap('#offlineGamePlay');
  await run('offline');
  expect(record.offline).toEqual(record.reopened);
}

// Exercise the browser's native form submission and pointer hit testing.
// Chromium can generate an IME preedit. WebKit uses explicit DOM boundaries.
// Neither is an OS-level keyboard test.
for (const action of ['compose Enter','compose tap','compose Escape','Enter then tap',
  'double tap','incomplete','marked Enter','cancel build','discard preview']) {
  test('island kit · role inputs · '+action,async({page,browser,browserName},info)=>{
    const record={action,browser:browser.version(),errors:[],rejected:[],steps:[]};
    await boot(page,record);
    if(browserName==='webkit') await page.context().setOffline(false);
    await page.setViewportSize({width:375,height:667});
    await page.goto(origin+'/agc/');
    await watchRoleForm(page);
    await page.evaluate(()=>{
      window.attempts=[];
      window.checks=0;
      // Count controller verification separately from raw submit events.
      new MutationObserver(list=>{
        for(const event of list) for(const node of event.addedNodes)
          if(node.textContent==='Spiel bis zum Ziel testen…') window.checks++;
      }).observe(document.getElementById('loadProgress'),{childList:true});
      for(const type of ['keydown','compositionstart','compositionend','input','pointerdown','click','submit'])
        document.addEventListener(type,e=>{
          if(e.target.closest('#islandReply,#surfaceReview,#cancelCreate'))
            window.attempts.push([type,e.target.id,e.key??null,e.isComposing,e.isTrusted]);
        },true);
    });
    const field=page.locator('#firstIdea'), answer=page.locator('#islandAnswer');
    const check=page.locator('#checkIslandAnswer');
    const guide=await readFile(join(process.env.AGC_ISLAND_KIT,'Start.md'),'utf8');
    const idea=guide.match(/„([^“]+)“/)[1];
    const prompts={A:idea+' Kristall B ist Pflicht.',
      B:idea.replace('A und einen von B','B und einen von A')+' Kristall A ist Pflicht.'};
    const snap=async tag=>{
      const row=await page.evaluate(tag=>{
        const el=id=>document.getElementById(id);
        return {tag,question:el('islandReply').hidden?'':el('replyLabel').innerText,
          focus:document.activeElement.id,idea:el('firstIdea').value,value:el('islandAnswer').value,
          preview:el('surfaceReview').open?el('surfaceReport').innerText:'',
          busy:!el('loadingOverlay').hidden,disabled:el('checkIslandAnswer').disabled,
          checks:window.checks,...window.roleCounts,
          events:window.attempts.splice(0)};
      },tag);
      record.steps.push(row);
      return row;
    };
    const ask=async key=>{
      await field.fill(prompts[key]);
      await page.tap('#sendIdea');
      await expect(answer).toBeFocused();
      await expect(answer).toHaveValue('');
      await reachable(answer);
      await reachable(check);
      const row=await snap('ask '+key);
      expect(row.idea).toBe(prompts[key]);
      expect(row.question).toContain('Welcher Kristall ist Pflicht?');
      expect(row.created).toBe(0);
    };
    const compose=type=>answer.evaluate((el,type)=>el.dispatchEvent(
      new CompositionEvent(type,{data:type==='compositionend'?el.value:'',bubbles:true})),type);
    const count=action==='discard preview'?2:1;
    let fixed='A';
    try {
      await ask('A');
      const composing=action.startsWith('compose') || action==='marked Enter';
      const ime=browserName==='chromium' && ['compose Enter','compose tap'].includes(action)
        ?await page.context().newCDPSession(page):null;
      if(ime) await ime.send('Input.imeSetComposition',{text:'A',selectionStart:1,selectionEnd:1});
      else {
        if(composing) await compose('compositionstart');
        await page.keyboard.insertText('A');
      }
      const initial=await snap('typing');
      expect(initial).toMatchObject({focus:'islandAnswer',value:'A',submit:0,review:0,checks:0});
      // Touch the original location without waiting for the button to reappear.
      const r=await check.boundingBox();
      const tap=()=>page.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
      if(action==='marked Enter') {
        await compose('compositionend');
        // Some keyboards report compositionend before their final marked
        // keydown. Synthetic events test cancellation only, not a native IME.
        record.marked=await answer.evaluate(el=>[ {isComposing:true}, {keyCode:229} ].map(flags=>{
          const key=new KeyboardEvent('keydown',{key:'Enter',cancelable:true,bubbles:true,...flags});
          el.dispatchEvent(key);
          return {marked:key.isComposing || key.keyCode===229,blocked:key.defaultPrevented};
        }));
        expect(await snap('marked')).toMatchObject({focus:'islandAnswer',value:'A',disabled:false,
          submit:0,checks:0,review:0,created:0});
        expect(record.marked).toEqual([{marked:true,blocked:true},{marked:true,blocked:true}]);
      } else if(composing) {
        expect(initial.disabled).toBe(true);
        if(ime) expect(initial.events).toContainEqual(['input','islandAnswer',null,true,true]);
        if(action==='compose tap') await tap();
        else await page.keyboard.press(action.slice(8));
        await page.waitForFunction(()=>document.getElementById('loadingOverlay').hidden ||
          document.getElementById('surfaceReview').open);
        expect(await snap('composing')).toMatchObject({focus:'islandAnswer',value:'A',
          idea:prompts.A,question:initial.question,submit:0,checks:0,review:0,approve:0,created:0,busy:false});
        if(ime) {
          await ime.send('Input.insertText',{text:'A'});
          await ime.detach();
        } else await compose('compositionend');
        await expect(check).toBeEnabled();
        await expect(answer).toHaveValue('A');
      }
      if(action==='incomplete') {
        await page.keyboard.insertText(' oder');
        await page.keyboard.press('Enter');
        await expect(answer).toHaveAttribute('aria-invalid','true');
        expect(await snap('incomplete')).toMatchObject({focus:'islandAnswer',value:'A oder',
          question:initial.question,checks:0,review:0,approve:0,created:0});
        await answer.selectText();
        await page.keyboard.insertText('A');
      }
      if(action==='compose Escape' || action==='cancel build' || action==='discard preview') {
        if(action==='cancel build') {
          // Hold only the existing 35 ms yield before building the world.
          await page.evaluate(()=>{
            const timer=window.setTimeout;
            window.setTimeout=(callback,ms,...args)=>{
              if(ms!==35 || document.getElementById('loadingOverlay').hidden)
                return timer(callback,ms,...args);
              window.setTimeout=timer;
              window.resumeBuild=()=>callback(...args);
            };
          });
          await answer.press('Enter');
          await expect(page.locator('#cancelCreate')).toBeFocused();
          expect(await page.evaluate(()=>typeof window.resumeBuild)).toBe('function');
          await page.keyboard.press('Escape');
          await page.evaluate(()=>window.resumeBuild());
        } else if(action==='discard preview') {
          await answer.press('Enter');
          await expect(page.locator('#surfaceReview')).toBeVisible();
          expect((await snap('unapproved A')).preview).toContain('Pflicht · Kristall A + Wahl · B oder C');
          await page.tap('#discardSurface');
        } else await page.keyboard.press('Escape');
        await expect(page.locator('#loadingOverlay')).toBeHidden();
        const cancelled=await snap('cancelled A');
        expect(cancelled).toMatchObject({idea:prompts.A,checks:count-1,review:count-1,preview:'',approve:0,created:0});
        if(action==='compose Escape') expect(cancelled).toMatchObject({focus:'firstIdea',value:'',question:''});
        fixed='B';
        await ask(fixed);
        await page.keyboard.insertText(fixed);
        expect(await snap('typing B')).toMatchObject({focus:'islandAnswer',value:'B',checks:count-1});
        await check.tap();
      } else {
        if(action==='double tap') await tap();
        else await page.keyboard.press('Enter');
        if(action==='double tap' || action==='Enter then tap') await tap();
      }
      await expect(page.locator('#surfaceReview')).toBeVisible();
      const preview=await snap('review');
      expect(preview).toMatchObject({idea:prompts[fixed],checks:count,review:count,approve:0,created:0});
      expect(preview.preview).toContain('Pflicht · Kristall '+(fixed==='A'?'A + Wahl · B oder C':'B + Wahl · A oder C'));
      await page.tap('#approveSurface');
      await expect(page.locator('#createdGame')).toBeVisible();
      expect(await snap('applied')).toMatchObject({checks:count,review:count,approve:1,created:1});
      await page.tap('#editCreated');
      await verifyRoleDelivery(page,info,record,fixed,action==='discard preview');
      expect(record.errors).toEqual([]);
      expect(record.rejected).toEqual([]);
    } finally {
      await writeFile(info.outputPath('inputs.json'),JSON.stringify(record,null,2));
    }
  });
}

test('island kit · revise a named role without replacing the crystal group',async({page,browser,browserName},info)=>{
  const record={browser:browser.version(),reviews:[],errors:[],rejected:[]};
  await boot(page,record);
  if(browserName==='webkit') await page.context().setOffline(false);
  await page.setViewportSize({width:390,height:665});
  await page.goto(origin+'/agc/');
  const save=async name=>{
    await page.tap('#projectMore');
    return JSON.parse(await download(page,'#exportBtn',info.outputPath(name+'.agc')));
  };
  const prompt=page.locator('#gamePrompt'),answer=page.locator('#islandAnswer');
  const submit=async text=>{
    await prompt.fill(text);
    await page.tap('#previewPrompt');
  };
  const apply=async()=>{
    await expect(page.locator('#surfaceReport')).toBeVisible();
    record.reviews.push(await page.locator('#surfaceReport').innerText());
    await page.tap('#approveSurface');
    await page.tap('#editCreated');
  };
  const create=async fixed=>{
    await page.fill('#firstIdea','Sammle zwei von drei Kristallen. Kristall '+fixed+' ist Pflicht. Die Insel schrumpft pro Sprung um 20 %. Lande viermal sicher.');
    await page.tap('#sendIdea');
    await apply();
  };
  const open=async name=>{
    await page.setInputFiles('#projectInput',info.outputPath(name+'.agc'));
    await expect(page.locator('#projectStatus')).toContainText('Generated world opened.');
    await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  };
  const hash=async name=>digest(await readFile(info.outputPath(name+'.agc')));
  try {
    await create('C');
    const second=await save('second');
    const otherIds=second.gameplay.slice(1).map(o=>o.id);
    record.secondHash=await hash('second');
    await page.reload();
    await create('B');
    const seed=await save('seed');
    const ids=seed.gameplay.slice(1).map(o=>o.id);
    expect(new Set([...ids,...otherIds]).size).toBe(6);
    record.firstHash=await hash('seed');
    const check=(doc,fixed,rate=15,base=seed)=>{
      expect(doc.gameplay).toEqual(base.gameplay);
      const members=base.gameplay.slice(1).map(o=>o.id);
      expect(doc.objects[0].source.fileName).toBe('agc-v6-shrink-'+rate+'-4-pick-2-of-3-must-'+fixed+'_'+members.join('_')+'.glb');
      for(const key of ['version','presentation','walk']) expect(doc[key]).toEqual(base[key]);
    };
    check(second,'C',20,second);
    check(seed,'B',20);
    await submit('Die Insel schrumpft pro Sprung um 15 %. Kristall B ist Pflicht.');
    await apply();
    const kept=await save('kept');
    check(kept,'B');
    expect(record.reviews.at(-1)).toContain('Pflicht · Kristall B + Wahl · A oder C');
    const conflict='Kristall B ist Pflicht. Du darfst Kristall B nicht sammeln.';
    await submit(conflict);
    await expect(answer).toBeFocused();
    await expect(page.locator('#approveSurface')).toBeHidden();
    record.question=await page.locator('#replyLabel').innerText();
    await answer.fill('B oder C');
    await page.tap('#checkIslandAnswer');
    await expect(answer).toHaveAttribute('aria-invalid','true');
    await page.tap('#cancelIslandAnswer');
    await expect(prompt).toHaveValue(conflict);
    expect(await save('cancel')).toEqual(kept);
    // Cross the project boundary in this document, with the cancelled B
    // prompt still present. Reload only after editing and saving project C.
    record.keptHash=await hash('kept');
    await open('second');
    await expect(answer).toBeHidden();
    await submit('Die Insel schrumpft pro Sprung um 12 %. Kristall C ist Pflicht.');
    await apply();
    expect(record.reviews.at(-1)).toContain('Pflicht · Kristall C + Wahl · A oder B');
    expect(record.reviews.at(-1)).toContain('−12 %');
    const switched=await save('switched');
    check(switched,'C',12,second);
    await page.reload();
    await open('switched');
    expect(await save('switched-reopen')).toEqual(switched);
    await page.tap('#gameBtn');
    await playChangedRole(page,record.switched=[]);
    await page.tap('#gameWinExit');
    await page.reload();
    await open('kept');
    await submit(conflict);
    await answer.fill('C');
    await page.tap('#checkIslandAnswer');
    await apply();
    check(await save('resolved'),'C');
    await page.tap('#undoSurface');
    await expect(prompt).toHaveValue(conflict);
    await expect(page.locator('#playState')).toHaveText('Ready to play');
    check(await save('undo'),'B');
    await submit('Kristall C ist Pflicht.');
    await apply();
    for(const review of record.reviews.slice(-2)) {
      expect(review).toContain('Pflicht · Kristall C + Wahl · A oder B');
      expect(review).toContain('A+C / B+C');
      expect(review).toContain('−15 %');
      expect(review).toContain('4 sichere Landungen');
    }
    const changed=await save('changed');
    check(changed,'C');
    await page.reload();
    await open('changed');
    expect(await save('reopened')).toEqual(changed);
    const zip=await download(page,'#exportPlayableBtn',info.outputPath('changed.zip'));
    const path=info.outputPath('changed.html');
    await writeFile(path,gameEntry(zip));
    await page.tap('#gameBtn');
    await playChangedRole(page,record.editor=[]);
    await page.tap('#gameWinExit');
    await page.route(/^https?:/,r=>{record.rejected.push(r.request().method());return r.abort();});
    await page.goto(pathToFileURL(path).href);
    // As in verifyRoleDelivery, WebKit needs local File reads to finish
    // before offline emulation. HTTP(S) is already blocked on navigation.
    await expect(page.locator('#offlineGamePlay')).toBeEnabled();
    await page.context().setOffline(true);
    await page.tap('#offlineGamePlay');
    await playChangedRole(page,record.offline=[]);
    expect(record.offline).toEqual(record.editor);
    expect(await hash('seed')).toBe(record.firstHash);
    expect(await hash('kept')).toBe(record.keptHash);
    expect(await hash('second')).toBe(record.secondHash);
    expect(record.errors).toEqual([]);
    expect(record.rejected).toEqual([]);
  } finally {
    await writeFile(info.outputPath('revision.json'),JSON.stringify(record,null,2));
  }
});

async function playChangedRole(page,rows) {
  const move=async keys=>{
    for(const key of keys){
      await page.keyboard.down(key);
      await advance(page,840);
      await page.keyboard.up(key);
    }
  };
  async function check(lands,marker,win=false) {
    const hud=await page.innerText('#gameMessage'),score=await page.innerText('#gameScore');
    const won=await page.locator('#gameWin').isVisible();
    rows.push({hud,score,won});
    expect(hud).toContain(marker);
    expect(score).toBe(lands+' / 4');
    expect(won).toBe(win);
    if(win) await expect(page.locator('#gameResult')).toHaveText('Island survived!');
  }
  for(const valid of [false,true]) {
    await advance(page,400);
    await check(0,'C↑ + A→/B← 0/2');
    await move('da');
    if(valid) await move('ws');
    const mark=valid?'C✓ + A✓/B← 2/2':'C↑ + A✓/B← 1/2';
    await check(0,mark);
    for(let n=1;n<=4;n++) {
      await page.tap('[data-key=jump]');
      await advance(page,1160);
      await check(n,mark,valid && n===4);
    }
    if(!valid) {
      await move('a');
      await check(4,'C↑ + A✓/B✓ 1/2');
      await page.keyboard.press('r');
    }
  }
}

// A validated role edit must be understandable and still pending on screen.
// Compare actual file downloads and play the submitted rule, not the parser.
for(const mobile of [true,false]) test.describe(mobile?'portrait':'desktop',()=>{
  test.use({hasTouch:mobile,isMobile:mobile,viewport:mobile?{width:375,height:667}:{width:1440,height:900}});
  test('island kit · review the changed crystal before committing it',async({page,browser,browserName},info)=>{
    test.setTimeout(360000);
    const de=mobile===(browserName==='chromium');
    const record={browser:browser.version(),viewport:page.viewportSize(),de,errors:[],rejected:[]};
    await boot(page,record);
    if(browserName==='webkit') await page.context().setOffline(false);
    const act=selector=>mobile?page.tap(selector):page.click(selector);
    const file=async (id,name)=>{
      const pending=page.waitForEvent('download');
      await act(id);
      await (await pending).saveAs(info.outputPath(name));
      return readFile(info.outputPath(name));
    };
    const save=async name=>{
      if(mobile) await act('#projectMore');
      const bytes=await file('#exportBtn',name+'.agc');
      await expect(page.locator('#projectStatus')).toContainText('Local backup saved.');
      await expect(page.locator('#saveState')).toHaveText('LOCAL');
      return bytes;
    };
    const open=async name=>{
      await page.reload();
      await page.setInputFiles('#projectInput',info.outputPath(name+'.agc'));
      await expect(page.locator('#projectStatus')).toContainText('Generated world opened.');
      await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
    };
    const storage=()=>page.evaluate(()=>Object.entries(localStorage).filter(([k])=>
      /^agc\.(draft|lastDownload)\.v1/.test(k)).sort());
    const field=page.locator('#gamePrompt'), answer=page.locator('#islandAnswer');
    const dialog=page.locator('#surfaceReview'), ok=page.locator('#approveSurface');
    const clear=de?'Kristall B ist Pflicht. Der Stern ist freiwillig.':'Crystal B is required. The star is optional.';
    const ambiguous=de?'Kristall B ist Pflicht. Kristall C ist Pflicht. Der Stern ist freiwillig.':
      'Crystal B or C is required. The star is optional.';
    const extra=clear+(de?' Ich möchte fliegen.':' Let me fly.');
    const review=async (key,open=false)=>{
      await expect(dialog).toBeVisible();
      await reachable(ok);
      await reachable(page.locator('#discardSurface'));
      const text=record[key]=await page.innerText('#surfaceReport');
      for(const term of [de?'Pflichtkristall A → B':'Required crystal A → B',
        de?'Kristall B + Wahl · A oder C':'Crystal B + Choice · A or C',
        de?'4 sichere Landungen':'4 safe landings',de?'Stern (freiwillig)':'Star (optional)','A+B / B+C'])
        expect(text).toContain(term);
      expect(text.includes(de?'Fliegen bleibt offen':'Flight is unavailable')).toBe(open);
      expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    };
    try {
      const script=JSON.parse(await readFile(join(process.env.AGC_TEST_BUILD,'editor-version.json'),'utf8'))['index.html'].file;
      const response=page.waitForResponse(origin+'/agc/'+script);
      await page.goto(origin+'/agc/');
      record.module=script;
      record.sha256=digest(await (await response).body());
      expect(record.sha256).toBe(digest(await readFile(join(process.env.AGC_TEST_BUILD,script))));
      const guide=await readFile(join(process.env.AGC_ISLAND_KIT,'Start.md'),'utf8');
      await page.fill('#firstIdea',guide.match(/„([^“]+)“/)[1]);
      await act('#sendIdea');
      await act('#approveSurface');
      await act('#editCreated');
      const seed=await save('A');
      record.source=digest(seed);
      await open('A');
      await watchRoleForm(page);
      const untouched=await storage();
      await field.fill(extra);
      await field.press('Enter');
      await expect(dialog).toBeVisible();
      const rect=await ok.boundingBox();
      const press=mobile?page.touchscreen:page.mouse;
      if(mobile) await press.tap(rect.x+12,rect.y+12);
      else await press.click(rect.x+12,rect.y+12);
      await review('partial',true);
      await page.screenshot({path:info.outputPath('preview.png')});
      expect(await storage()).toEqual(untouched);
      await act('#discardSurface');
      await expect(field).toHaveValue(extra);
      await field.fill(ambiguous);
      await act('#previewPrompt');
      await expect(answer).toBeFocused();
      await reachable(answer);
      await reachable(page.locator('#checkIslandAnswer'));
      record.question=await page.innerText('#replyLabel');
      expect(record.question).toContain(de?'B oder C':'B or C');
      expect(await answer.getAttribute('placeholder')).toBe('B / C');
      for(const invalid of ['A',de?'alle':'all']){
        await answer.fill(invalid);
        await answer.press('Enter');
        await expect(answer).toHaveAttribute('aria-invalid','true');
        await expect(dialog).toBeHidden();
      }
      await act('#cancelIslandAnswer');
      await expect(field).toHaveValue(ambiguous);
      expect(await storage()).toEqual(untouched);
      expect(digest(await save('cancel'))).toBe(record.source);
      await act('#previewPrompt');
      await answer.fill('B');
      await answer.press('Enter');
      await review('corrected');
      record.beforeApply=await page.evaluate(()=>({...window.roleCounts}));
      expect(record.beforeApply).toMatchObject({review:2,approve:0,created:0});
      await act('#approveSurface');
      await act('#editCreated');
      await act('#undoSurface');
      await expect(field).toHaveValue(ambiguous);
      expect(digest(await save('undo'))).toBe(record.source);
      await field.fill(clear);
      await act('#previewPrompt');
      await review('clear');
      expect(record.clear).toBe(record.corrected);
      await act('#approveSurface');
      await act('#editCreated');
      record.committed=await page.evaluate(()=>({...window.roleCounts}));
      expect(record.committed).toMatchObject({review:3,approve:2,created:2});
      const play=async stage=>{
        const log=record[stage]=[];
        const check=async (n,marker,won=false)=>{
          const score=await page.innerText('#gameScore'),hud=await page.innerText('#gameMessage');
          const win=await page.locator('#gameWin').isVisible();
          log.push({score,hud,win});
          expect(score).toBe(n+' / 4');
          expect(hud).toContain(marker);
          expect(win).toBe(won);
        };
        for(const valid of [false,true]) {
          await advance(page,400);
          await check(0,'B← + A→/C↑ 0/2 · Bonus 0/1');
          for(const key of valid?'daad':'dawssw') {
            await page.keyboard.down(key);
            await advance(page,840);
            await page.keyboard.up(key);
          }
          const marker=valid?'B✓ + A✓/C↑ 2/2 · Bonus 0/1':'B← + A✓/C✓ 1/2 · Bonus 1/1';
          await check(0,marker);
          for(let n=1;n<=4;n++) {
            if(mobile) await act('[data-key=jump]');
            else await page.keyboard.press('Space');
            await advance(page,1160);
            await check(n,marker,valid && n===4);
          }
          if(!valid) await page.keyboard.press('r');
        }
      };
      await act('#gameBtn');
      await play('editor');
      await act('#gameWinExit');
      const bytes=await save('B'), changed=JSON.parse(bytes), old=JSON.parse(seed);
      record.saved=digest(bytes);
      expect(changed.gameplay).toEqual(old.gameplay);
      for(const field of ['walk','version','presentation']) expect(changed[field]).toEqual(old[field]);
      expect(old.objects[0].source.fileName).toContain('-20-4-pick-2-of-3-must-A_');
      expect(changed.objects[0].source.fileName).toBe(old.objects[0].source.fileName.replace('must-A_','must-B_'));
      await open('B');
      expect(digest(await save('reopened'))).toBe(record.saved);
      await act('#gameBtn');
      await play('reopened');
      await act('#gameWinExit');
      const path=info.outputPath('B.html');
      await writeFile(path,gameEntry(await file('#exportPlayableBtn','B.zip')));
      await page.route(/^https?:/,r=>{record.rejected.push(r.request().method());return r.abort();});
      await page.goto(pathToFileURL(path).href);
      await expect(page.locator('#offlineGamePlay')).toBeEnabled();
      await page.context().setOffline(true);
      await act('#offlineGamePlay');
      await play('offline');
      expect(record.reopened).toEqual(record.editor);
      expect(record.offline).toEqual(record.editor);
      expect(digest(await readFile(info.outputPath('A.agc')))).toBe(record.source);
      expect(record.errors).toEqual([]);
      expect(record.rejected).toEqual([]);
    } finally {
      await writeFile(info.outputPath('review.json'),JSON.stringify(record,null,2));
    }
  });
});

test('island kit · the review distinguishes a legal pair from a verified route',async({page,browserName},info)=>{
  const record={errors:[],rejected:[]};
  await boot(page,record);
  if(browserName==='webkit') await page.context().setOffline(false);
  await page.setViewportSize({width:375,height:667});
  await page.goto(origin+'/agc/');
  await page.setInputFiles('#projectInput',join(games,'North.agc'));
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  await page.fill('#gamePrompt','Kristall C ist Pflicht. Der Stern ist freiwillig.');
  await page.tap('#previewPrompt');
  await reachable(page.locator('#approveSurface'));
  record.report=await page.innerText('#surfaceReport');
  expect(record.report).toContain('Pflichtkristall A → C');
  expect(record.report).toContain('Wahl · A oder B');
  expect(record.report).toContain('Geprüft · A+C');
  expect(record.report).not.toContain('B+C');
  expect(record.report).toContain('Nur dieses Paar ist bestätigt.');
  await page.screenshot({path:info.outputPath('north.png')});
  await page.tap('#discardSurface');
  expect(record.errors).toEqual([]);
  expect(record.rejected).toEqual([]);
  await writeFile(info.outputPath('north.json'),JSON.stringify(record,null,2));
});

test('island kit · answer gesture cannot approve or dismiss a role edit',async({page,browserName},info)=>{
  const record={errors:[],rejected:[]};
  await boot(page,record);
  if(browserName==='webkit') await page.context().setOffline(false);
  await page.setViewportSize({width:375,height:667});
  await page.goto(origin+'/agc/');
  const guide=await readFile(join(process.env.AGC_ISLAND_KIT,'Start.md'),'utf8');
  await page.fill('#firstIdea',guide.match(/„([^“]+)“/)[1]);
  await page.tap('#sendIdea');
  await page.tap('#approveSurface');
  await page.tap('#editCreated');
  await watchRoleForm(page);
  await page.fill('#gamePrompt','Kristall B oder C ist Pflicht. Der Stern ist freiwillig. Ich möchte fliegen.');
  await page.tap('#previewPrompt');
  await page.fill('#islandAnswer','B');
  const source=page.locator('#checkIslandAnswer'), ok=page.locator('#approveSurface');
  await reachable(source);
  const rect=await source.boundingBox();
  await page.keyboard.down('Enter');
  try {
    await expect(page.locator('#discardSurface')).toBeFocused();
    await page.keyboard.down('Enter'); // same held key, repeat=true
  } finally {await page.keyboard.up('Enter')}
  await expect(page.locator('#surfaceReport')).toContainText('Fliegen bleibt offen');
  await reachable(ok);
  // Deliberately cross the previous 400 ms protection boundary.
  await page.waitForTimeout(550);
  await page.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
  await expect(page.locator('#surfaceReview')).toBeVisible();
  expect(await page.evaluate(()=>window.roleCounts)).toEqual({submit:1,review:1,approve:0,created:0});
  await ok.tap();
  await page.tap('#editCreated');
  expect(await page.evaluate(()=>window.roleCounts)).toEqual({submit:1,review:1,approve:1,created:1});
  await verifyRoleDelivery(page,info,record,'B');
  expect(record.errors).toEqual([]);
  expect(record.rejected).toEqual([]);
  await writeFile(info.outputPath('delivery.json'),JSON.stringify(record,null,2));
});

test('island kit · reply actions follow a panned keyboard viewport',async({page,browserName})=>{
  const record={errors:[],rejected:[]};
  await boot(page,record);
  if(browserName==='webkit') await page.context().setOffline(false);
  await page.setViewportSize({width:375,height:667});
  await page.goto(origin+'/agc/');
  await page.setInputFiles('#projectInput',join(games,'Randflug.agc'));
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  await page.fill('#gamePrompt','Kristall A oder B ist Pflicht. Der Stern ist freiwillig. Ich möchte fliegen.');
  await page.tap('#previewPrompt');
  await page.fill('#islandAnswer','A');
  await keyboardView(page,320,180);
  const send=page.locator('#checkIslandAnswer'), dialog=page.locator('#surfaceReview');
  await reachable(send);
  const box=await send.boundingBox();
  await send.tap();
  await expect(dialog).toBeVisible();
  for(const top of [180,90]) {
    if(top===90) await page.evaluate(()=>{
      Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:90});
      visualViewport.dispatchEvent(new Event('scroll'));
    });
    await reachable(page.locator('#approveSurface'));
    await reachable(page.locator('#discardSurface'));
    const frame=await dialog.boundingBox();
    expect(frame.y).toBeGreaterThanOrEqual(top);
    expect(frame.y+frame.height).toBeLessThanOrEqual(top+320);
    await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2+top-180);
    await expect(dialog).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(record).toEqual({errors:[],rejected:[]});
});
