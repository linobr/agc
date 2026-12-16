import { test, expect } from '@playwright/test';
import { scanCommand, scanSpinRequest, previewScanSpin } from '../src/scan-actions.js';
import { scanFile } from './fixture.js';

const idea='Make the toy train on the table spin and launch me up. Put a star above it.';
const frame=[1,0,0,0,0,1,0,0,0,0,1,0];
const copy=(id,name,speed)=>({id,name,enabled:true,type:'collectible',position:[1,1,1],size:[1,1,1],
  rules:[],scanCopy:{frame,speed}});

test('spin requests do not drop extra instructions or match a negation',()=>{
  expect(scanCommand(idea)).toEqual({query:'toy train',copy:true,action:'challenge'});
  expect(scanCommand('Der Kreisel soll sich drehen und mich hochkatapultieren. Setze einen Stern darüber.')).toEqual({query:'kreisel',copy:true,action:'challenge'});
  expect(scanCommand(idea+' Add a portal too.')).toBeFalsy();
  expect(scanSpinRequest('Could you make it spin faster, please?')).toEqual({name:'it',action:'faster'});
  for(const text of ['Do not make it spin faster','Stop the train and car spinning','Make it spin faster and add a tree','Why does it spin faster?'])
    expect(scanSpinRequest(text)).toBeFalsy();
});

test('a scan edit preserves the original state, asks which copy, and respects direction and limits',()=>{
  const state={definitions:[copy('one','Toy train 1',1),copy('two','Toy train 2',-3)],route:[1,2],starter:'before'};
  const edit=(s,id)=>previewScanSpin(scanSpinRequest(s),state,id);
  const command='Make the toy train spin faster';
  expect(()=>edit(command)).toThrow(/Which scan copy/);
  expect(()=>edit('Make it spin faster','missing')).toThrow(/Which scan copy/);
  expect(()=>edit('Make the coin rotate faster')).toThrow(/No matching/);
  const after=edit(command,'two');
  expect(after.definitions.map(o=>o.scanCopy.speed)).toEqual([1,-4]);
  expect(after.route).toEqual(state.route);
  expect(after.starter).toEqual(state.starter);
  expect(edit('Lass den Toy train 2 langsamer drehen').definitions[1].scanCopy.speed).toEqual(-2);
  expect(edit('Stop the toy train 1 spinning').definitions[0].scanCopy.speed).toBe(0);
  expect(edit('Make the toy train 2 spin in reverse').definitions[1].scanCopy.speed).toBe(3);
  expect(state.definitions.map(o=>o.scanCopy.speed)).toEqual([1,-3]);
});

test('a follow-up changes only the confirmed copy and undo restores the jump challenge', async({page})=>{
  const api=[];
  await page.route('**/agc/api/vision',r=>r.fulfill({json:{available:false}}));
  await page.route('**/agc/api/game-prompt',r=>{
    if(r.request().method()==='POST') api.push('post');
    return r.fulfill({json:{available:false}});
  });
  const file=scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12],[0,1,2,0,2,3]);
  await page.goto('./');
  await page.setInputFiles('#fileInput',file);
  await expect(page.locator('#openScanItems')).toBeVisible();
  const ask=async text=>{
    await page.fill('#gamePrompt',text);
    await expect(page.locator('#previewPrompt')).not.toHaveAttribute('data-cloud','');
    await page.press('#gamePrompt','Enter');
  };
  await ask(idea);
  await page.locator('#itemImage').click({position:{x:104,y:104}});
  await expect(page.locator('#itemCopy')).toBeChecked();
  await expect(page.locator('#itemAction')).toHaveValue('challenge');
  await page.click('#itemPreview');
  await page.click('#applyPrompt');
  const read=()=>page.evaluate(()=>({defs:window.agcDebug.gameplay.editor.definitions,spawn:window.agcDebug.walk.data.spawn.toArray()}));
  const before=await read();
  expect(before.defs).toHaveLength(3);
  await ask('Make it spin faster');
  await expect(page.locator('#promptStatus')).toContainText('1× → 1.5×');
  expect(await read()).toEqual(before);
  await page.click('#applyPrompt');
  const after=structuredClone(before);
  after.defs[0].scanCopy.speed=1.5;
  expect(await read()).toEqual(after);
  await page.click('#undoPrompt');
  expect(await read()).toEqual(before);
  await page.click('#redoPrompt');
  expect(await read()).toEqual(after);
  expect(api).toEqual([]);
});

test('scan action, local library and lighting form one reversible edit', async({page})=>{
  const api=[];
  await page.route('**/agc/api/**',r=>{
    if(r.request().method()==='POST') api.push(r.request().url());
    return r.fulfill({json:{available:false}});
  });
  await page.goto('./');
  const file=scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12],[0,1,2,0,2,3]);
  await page.setInputFiles('#fileInput',file);
  await expect(page.locator('#openScanItems')).toBeVisible();
  const read=()=>page.evaluate(()=>({
    items:window.agcDebug.scenery.items.map(o=>o.assetId),
    game:window.agcDebug.gameplay.editor.definitions.map(o=>[o.type,o.scanCopy?.speed]),
    spawn:window.agcDebug.walk.data.spawn.toArray()
  }));
  const initial=await read();
  await page.fill('#gamePrompt','Add a lighthouse and '+idea);
  await page.press('#gamePrompt','Enter');
  await page.locator('#itemImage').click({position:{x:104,y:104}});
  await expect(page.locator('#itemCopy')).toBeChecked();
  await expect(page.locator('#itemAction')).toHaveValue('challenge');
  await page.click('#itemPreview');
  await expect(page.locator('#promptStatus')).toContainText(/lighthouse/i);
  expect(await read()).toEqual(initial);
  await page.click('#applyPrompt');
  const created=await read();
  expect(created.game).toHaveLength(3);
  expect(created.items).toHaveLength(1);
  expect(created.items[0]).toContain('lighthouse');
  await page.fill('#gamePrompt','Make it spin faster and switch to night');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#promptStatus')).toContainText('moonlight');
  await page.click('#applyPrompt');
  expect((await read()).game[0]).toEqual(['launchpad',1.5]);
  await page.click('#undoPrompt');
  expect(await read()).toEqual(created);
  await page.fill('#gamePrompt','Make it spin faster and add a guard');
  await expect(page.locator('#previewPrompt')).not.toHaveAttribute('data-cloud');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#promptStatus')).toContainText('stand guard');
  expect(await read()).toEqual(created);
  await page.click('#applyPrompt');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const guarded = await read();
  expect(guarded.game).toEqual([['launchpad',1.5], ...created.game.slice(1), ['enemy',undefined]]);
  expect(guarded.spawn).toEqual(created.spawn);
  await page.click('#undoPrompt');
  expect(await read()).toEqual(created);
  await page.click('#redoPrompt');
  expect(await read()).toEqual(guarded);
  await page.click('#undoPrompt');
  await page.click('#undoPrompt');
  expect(await read()).toEqual(initial);
  expect(api).toEqual([]);
});
