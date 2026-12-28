import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {BoxGeometry,Mesh,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {buildWorld} from '../src/brief-world.js';
import {islandChange,islandQuestion,parseBrief,reviseIsland} from '../src/game-brief.js';
import {analyzeWalk,WalkPlayer} from '../src/walk.js';
import {GameSession} from '../src/gameplay.js';
import {proveSurface,startSurface,repairSurface,crystalRoutes} from '../src/surface-game.js';
import {surfaceFrom} from '../src/surface-rules.js';
import {terrainFile} from '../src/brief-terrain.js';

async function prepare(plan,previous) {
  const {project,bytes}=await buildWorld(plan,previous);
  const entries=[];
  for(const data of project.objects) {
    const root=data.kind==='model'?(await new GLTFLoader().parseAsync(bytes,'')).scene:new Mesh(new BoxGeometry());
    root.position.fromArray(data.transform.position);
    root.scale.fromArray(data.transform.scale);
    entries.push({...data,root});
  }
  const walk=analyzeWalk(entries,project.walk);
  walk.spawn=new Vector3().fromArray(project.walk.spawn);
  expect(Buffer.from(await terrainFile(entries[0].source.fileName).arrayBuffer())).toEqual(Buffer.from(bytes));
  return {walk,project};
}

for(const [text,metric] of [
  ['Die begehbare Fläche der Insel schrumpft bei jedem Absprung um 20 %. Überlebe vier Sprünge.','100 → 80 → 64 → 51.2 → 40.96'],
  ['Every jump makes the island 15 percent smaller. Survive three jumps.','100 → 85 → 72.25 → 61.4125 m²'],
  ['Verkleinere die Insel bei jedem Sprung um 25 Prozent. Springe zweimal.','100 → 75 → 56.25 m²'],
  ['Build a wooden bridge to a lighthouse. Each plank must collapse as soon as I step off it. Win when I reach the lighthouse.','12 planks'],
  ['Auf dem Weg zum Leuchtturm soll jede verlassene Planke einstürzen.','12 planks'],
]) test(text,async()=>{
  const plan=parseBrief(text);
  expect(plan.questions).toEqual([]);
  const {walk,project}=await prepare(plan);
  const proof=proveSurface(walk,project,{...plan.surface.required,lighthouse:plan.lighthouse});
  expect(proof).toContain(metric);
  expect(walk.detached.size).toBe(0);
});

test('the contract survives an incomplete or unrelated suggestion',async()=>{
  const request='Die Insel wird pro Sprung 20 % kleiner. Überlebe vier Sprünge.';
  for (const hint of ['','Make the player cross 12 collapsing planks.']) {
    const plan=parseBrief(request,hint);
    expect(plan.surface.required).toEqual({kind:'shrink',count:4,value:20});
    const {walk,project}=await prepare(plan);
    if (hint) expect(()=>proveSurface(walk,project,plan.surface.required)).toThrow('expected 80');
    else expect(proveSurface(walk,project,plan.surface.required)).toContain('40.96 m²');
  }
  const three=parseBrief(request+' Collect three coins.');
  expect(three.questions).toEqual([]);
  expect(three.surface.required.pickups).toEqual(Array.from({length:3},()=>({shape:'coin',optional:false})));
  for (const extra of [' Collect three or four coins.',' With a double jump.',' Each jump lasts 5 seconds.'])
    expect(parseBrief(request+extra).questions[0]).toContain('Offen');
});

test('no third correction or successful proof after removing the finish or moving the lighthouse',async()=>{
  const {surface}=parseBrief('Cross 8 planks that break behind me to the lighthouse.','An ordinary bridge.');
  const {repairSurface,SurfaceMismatch}=await import('../src/surface-game.js');
  expect(repairSurface(surface,new SurfaceMismatch('geometry','goal'))).toBe(false);
  surface.history.push('first','second');
  expect(repairSurface(surface,new SurfaceMismatch('still static','value'))).toBe(false);
  expect(surface.candidate.value).toBe(0);
  const plan=parseBrief('Cross 8 planks that break behind me to the lighthouse.');
  const {walk,project}=await prepare(plan);
  const verify=()=>proveSurface(walk,project,{...plan.surface.required,lighthouse:true});
  expect(verify()).toContain('8 planks');
  project.scenery[0].position[2]+=3;
  expect(verify).toThrow('Goal must be at the lighthouse');
  expect(walk.detached.size).toBe(0);
  project.gameplay=[];
  expect(verify).toThrow('requested goal');
});

const collapse=' Jede Planke stürzt ein, sobald ich sie verlasse.';
for(const [name,description,expected] of [
  ['B1','Baue einen Steg aus acht Planken zum Leuchtturm.'+collapse,8],
  ['B2','Baue einen Steg aus acht verwitterten Planken zum Leuchtturm.'+collapse,8],
  ['B3','Baue einen Steg aus acht Planken zum Leuchtturm. Das Holz ist verwittert.'+collapse,8],
  ['B4','Baue einen Steg aus acht verwitterten Planken zum Leuchtturm. Neben dem Steg stehen zwei Laternen.'+collapse,8],
  ['material','Auf 9 stark verwitterten Eichenholzbrettern geht es zum Leuchtturm.'+collapse,9],
  ['compound','Baue einen Steg mit einundzwanzig alten Holzplanken.'+collapse,21],
  ['EN','Two lanterns illuminate eleven weathered oak planks. Each plank breaks when I leave it. No extra collectibles.',11],
  ['EN compound','Cross twenty-three salt worn timber planks that collapse behind me.',23],
  ['default','Two lights illuminate the bridge. Each wooden plank breaks behind me.',12],
  ['default DE','Zwei Laternen neben dem Steg aus verwitterten Planken.'+collapse,12],
  ['joined modifiers','Cross ten worn and warped oak boards that collapse behind me.',10],
  ['joined DE','Baue einen Steg aus acht alten und verwitterten Planken.'+collapse,8],
  ['colon','Bridge of eight wooden planks: each plank breaks on departure.',8],
  ['explicit label','Planken: 9.'+collapse,9],
  ['relative clause','Das ist ein Steg, dessen Planken einstürzen.',12],
  ['minimum','Cross six rough boards that collapse behind me.',6],
  ['maximum','Ein Steg aus dreißig Planken.'+collapse,30],
]) test('plank quantity · '+name,async()=>{
  const plan=parseBrief(description);
  expect(plan.questions).toEqual([]);
  expect(plan.surface.required.count).toBe(expected);
  expect(plan.surface.candidate.count).toBe(expected);
  if(name.startsWith('default')) expect(plan.approximated.join(' ')).toContain('12');
  const {project,walk}=await prepare(plan);
  const planks=project.objects.filter(o=>o.name.startsWith('Breakaway plank '));
  expect(planks).toHaveLength(expected);
  expect(project.gameplay.map(o=>o.type)).toEqual(['goal']);
  const proof=proveSurface(walk,project,{kind:'boards',count:expected,value:1,lighthouse:name.startsWith('B')});
  expect(proof).toContain(expected+' planks');
});

test('ambiguous counts and unsupported numbers cannot become an approved default',async()=>{
  for (const phrase of ['8 oder 10 Planken','8–10 Brettern','acht Planken und zehn Planken',
    '5 verwitterten Planken','31 langen Brettern','achtunddreissig Planken','8,5 Planken','ein paar Planken','minus acht Planken','-8 Planken','Planken: 8 oder 10']) {
    const plan=parseBrief('Erstelle einen Steg aus '+phrase+'.'+collapse,'Cross twelve planks that break behind me.');
    expect(plan.questions.join(' '),phrase).toMatch(/Wie viele Planken.*6 bis 30/);
    expect(plan.surface.candidate).toBeNull();
    await expect(buildWorld(plan)).rejects.toThrow('Wie viele Planken');
  }
  const same=parseBrief('Cross eight oak planks. All 8 boards collapse when I leave them.');
  expect(same.questions).toEqual([]);
  expect(same.surface.required.count).toBe(8);
});

test('the correct finish on the wrong bridge fails before a count-only repair',async()=>{
  const {repairSurface}=await import('../src/surface-game.js');
  const plan=parseBrief('Baue einen Steg aus acht verwitterten Planken zum Leuchtturm.'+collapse,
    'Cross 12 wooden planks that break behind me to the lighthouse.');
  const {surface}=plan;
  expect(surface.required.count).toBe(8);
  expect(surface.candidate.count).toBe(12);
  const wrong=await prepare(plan);
  expect(proveSurface(wrong.walk,wrong.project,{kind:'boards',count:12,value:1,lighthouse:true})).toContain('12 planks');
  let mismatch;
  try { proveSurface(wrong.walk,wrong.project,surface.required); }
  catch(e) { mismatch=e; }
  expect(mismatch?.field).toBe('count');
  expect(repairSurface(surface,mismatch)).toBe(true);
  const {walk,project}=await prepare(plan);
  expect(proveSurface(walk,project,surface.required)).toContain('8 planks');
  project.objects.push({...project.objects[1],name:'Breakaway plank 9',id:'unexpected'});
  expect(()=>proveSurface(walk,project,surface.required)).toThrow('Expected 8 plank objects');
});

test('grass island · negated collection goal and safe landings survive count parsing',async()=>{
  const plan=parseBrief('Die Grasinsel wird bei jedem Absprung um 18 Prozent kleiner. Ich gewinne nach fünf sicheren Landungen. Kein Sammelziel.');
  expect(plan.questions).toEqual([]);
  const {project,walk}=await prepare(plan);
  expect(project.gameplay.map(o=>o.type)).toEqual(['goal']);
  expect(proveSurface(walk,project,{kind:'shrink',count:5,value:18})).toContain('37.074 m²');
});

const withItem='Die Insel schrumpft um 20 Prozent bei jedem Sprung. Vier sichere Landungen und ein Pflichtkristall.';
test('joint goal · proof requires both orders, grounded finish, fall and clean reset',async()=>{
  for (const [text,pickup,last] of [
    [withItem,'gem','40.96 m²'],
    ['Each jump makes the island 12% smaller. Land five times and collect a coin.','coin','52.7732 m²'],
  ]) {
    const plan=parseBrief(text);
    expect(plan.questions).toEqual([]);
    expect(plan.surface.required.pickups).toEqual([{shape:pickup,optional:false}]);
    const {walk,project}=await prepare(plan);
    const proof=proveSurface(walk,project,plan.surface.required);
    expect(proof).toContain(last);
    expect(proof).toContain('both orders');
    expect(walk.detached.size).toBe(0);
  }
});
test('joint goal · a simulated proposal omitting the pickup is repaired, bypasses fail closed',async()=>{
  const {repairSurface}=await import('../src/surface-game.js');
  const plan=parseBrief(withItem,'Shrink the island by 20% per jump. Survive four jumps.');
  const {surface}=plan;
  const first=await prepare(plan);
  const check=({walk,project})=>proveSurface(walk,project,surface.required);
  expect(()=>check(first)).toThrow('required pickup');
  try {check(first);} catch(e) {expect(repairSurface(surface,e)).toBe(true);}
  expect(surface.history).toHaveLength(1);
  const built=await prepare(plan);
  const [goal,item]=built.project.gameplay;
  expect(check(built)).toContain('40.96');
  for(const patch of [{enabled:false},{optional:true},{shape:'coin'},
    {rules:[{event:'collected',action:{type:'finishGame'}}]}]) {
    built.project.gameplay=[goal,{...item,...patch}];
    expect(()=>check(built)).toThrow('required pickup');
  }
  built.project.gameplay=[{...goal,requireAll:false},item];
  expect(()=>check(built)).toThrow('required pickup');
  built.project.gameplay=[goal,{...item,position:[4.8,.76,0]}];
  expect(()=>check(built)).toThrow('final island');
  expect(built.walk.detached.size).toBe(0);
});
test('joint goal · flag unsupported requests without adding a negated objective',()=>{
  const base='Every jump shrinks the island by 20%. Land four times. ';
  for(const [request,count,bonus] of [['Collect two crystals.',2,0],['An optional star.',0,1],['Collect a gem and a coin.',2,0]]) {
    const plan=parseBrief(base+request);
    expect(plan.questions).toEqual([]);
    const {pickups}=plan.surface.required;
    expect(pickups.filter(o=>!o.optional)).toHaveLength(count);
    expect(pickups.filter(o=>o.optional)).toHaveLength(bonus);
  }
  for(const request of ['Collect two or three crystals.','One optional mandatory star.','Collect nine gems.','One required crystal. The crystal is optional.',
     'No gems. Two required gems.','Two crystals, two required and one optional.','Two gems, three of them optional.',
     'A required and optional star.', '2.5 gems.', 'No collectibles. Two required crystals.', 'One bonus star. Two bonus stars.'])
    expect(parseBrief(base+request).questions.join(' ')).toContain('up to 8');
  for (const [words,shape] of [['Kein Sieg ohne Pflichtkristall.','gem'],['No win without a coin.','coin'],
    ['Ein Pflichtobjekt.','gem'],['One mandatory item.','gem']])
    expect(parseBrief(base+words).surface.required.pickups).toEqual([{shape,optional:false}]);
  expect(parseBrief(base+'A fork with stepping stones.').questions.join(' ')).toContain('separate games');
  expect(parseBrief(base+'Sammle einen Schlüssel.').approximated.join(' ')).toContain('Kristall');
  expect(parseBrief(base+'Without a collection task.','Collect a gem.').surface.required).toEqual({kind:'shrink',value:20,count:4});
  expect(parseBrief('Every jump shrinks the island by 60%. Land four times. Collect a coin.').questions[0]).toContain('ground');
});

const shrinkFour='Each jump shrinks the island by 20%. Land safely four times. ';
const harvest='The island shrinks by 20% per jump. Land four times. Collect two required crystals and one optional star.';
const gem={shape:'gem',optional:false}, extraGem={shape:'gem',optional:true}, extraStar={shape:'star',optional:true};
for(const [idea,expected] of [
  [harvest,[gem,gem,extraStar]],
  ['Insel mit 4 sicheren Landungen, 20 % Schrumpfung, zwei geforderten Kristallen und optionalem Stern.',[gem,gem,extraStar]],
  ['Die Insel wird bei jedem Sprung um 20% kleiner. Sammle zwei Kristalle und einen Stern. Der Stern ist optional. Vier sichere Landungen.',[gem,gem,extraStar]],
  [shrinkFour+'Ein Kristall und ein weiterer als Bonus.',[gem,extraGem]],
  [shrinkFour+'Zwei Pflicht- und ein Bonuskristall.',[gem,gem,extraGem]],
  [shrinkFour+'Zwei Kristalle (einer optional).',[gem,extraGem]],
  [shrinkFour+'Two crystals and a bonus star. A star cannot replace a crystal.',[gem,gem,extraStar]],
  [shrinkFour+'A crystal and another crystal.',[gem,gem]],
  ['Bei jedem Absprung schrumpft die Insel um 20 Prozent. Vier sichere Landungen, zwei Pflichtkristalle und ein Bonusstern.',[gem,gem,extraStar]],
  ['Die Insel wird pro Sprung 20 % kleiner. Schaffe vier Landungen. Ein Stern ist freiwillig, zwei Kristalle sind Pflicht.',[gem,gem,extraStar]],
  [shrinkFour+'One required crystal and one optional crystal.',[gem,extraGem]],
  [shrinkFour+'One required and one optional crystal.',[gem,extraGem]],
  [shrinkFour+'Two crystals, one of them optional.',[gem,extraGem]],
  [shrinkFour+'Zwei gleiche Kristalle, einer ist Pflicht und einer ist freiwillig.',[gem,extraGem]],
  [shrinkFour+'Sammle zwei Kristalle. Der zweite ist optional.',[gem,extraGem]],
  [shrinkFour+'Drei Kristalle, davon zwei Pflicht.',[gem,gem,extraGem]],
  [shrinkFour+'Sammle zwei Kristalle und einen optionalen Stern. Der Stern ersetzt keinen Kristall.',[gem,gem,extraStar]],
  [shrinkFour+'Zwei Kristalle, davon einer optional.',[gem,extraGem]],
  [shrinkFour+'Optional star.',[extraStar]],
  [shrinkFour+'Collect eight crystals.',Array(8).fill(gem)],
]) test('harvest · '+idea,async()=>{
  const plan=parseBrief(idea);
  expect(plan.questions).toEqual([]);
  expect(plan.surface.required).toEqual({kind:'shrink',count:4,value:20,pickups:expected});
  const {walk,project}=await prepare(plan);
  const items=project.gameplay.filter(o=>o.type==='collectible');
  expect(items.map(o=>({shape:o.shape||'gem',optional:!!o.optional}))).toEqual(expected);
  expect(new Set(items.map(o=>o.id)).size).toBe(expected.length);
  expect(project.gameplay.find(o=>o.type==='goal').requireAll).toBe(expected.some(o=>!o.optional));
  expect(proveSurface(walk,project,plan.surface.required)).toContain('100 → 80 → 64 → 51.2 → 40.96 m²');
  expect(walk.detached.size).toBe(0);
});

test('harvest · same shape and total, wrong roles, separate IDs and unreachable bonus',async()=>{
  const {repairSurface}=await import('../src/surface-game.js');
  const request=shrinkFour+'Collect a crystal and a bonus crystal.';
  const plan=parseBrief(request,shrinkFour+'Both crystals are required.');
  const {surface}=plan;
  const first=await prepare(plan);
  let failure;
  try { proveSurface(first.walk,first.project,surface.required); } catch(error) {failure=error;}
  expect(failure?.field).toBe('pickups');
  expect(repairSurface(surface,failure)).toBe(true);
  const {walk,project}=await prepare(plan);
  const [goal,key,bonus]=project.gameplay;
  const check=(a,b)=>proveSurface(walk,{...project,gameplay:[goal,a,b]},surface.required);
  expect(check(bonus,key)).toContain('both orders');
  expect(()=>check(key,{...bonus,optional:false})).toThrow('required pickup');
  expect(()=>check(key,{...bonus,id:key.id})).toThrow('unique');
  expect(()=>check(key,{...bonus,position:key.position})).toThrow(/separate/);
  expect(()=>check(key,{...bonus,position:[-5,.76,0]})).toThrow(/final island/);
  expect(()=>check(key,{...bonus,position:[-2,6,0]})).toThrow(/accessible/);
  expect(walk.detached.size).toBe(0);
});

test('harvest · jump immediately on returning from two spokes across the radial seam',async()=>{
  const plan=parseBrief(harvest);
  const {project,walk}=await prepare(plan);
  const game=new GameSession(project.gameplay);
  const player=new WalkPlayer(walk,project.gameplay);
  const run=startSurface(plan.surface.required,walk,project.objects,game);
  const step=(x,z,jump=false)=>{
    run.step(player,1/120,x,z,jump);
    game.tick(player.position,1/120,walk,player.grounded);
  };
  // The 40 ms player frame leaves a fractional tick. W/S/A/D for 21 frames
  // each returns just off the centre seam after the star and left crystal.
  for(const [x,z,ticks] of [[0,0,48],[0,-1,100],[0,1,101],[-1,0,101],[1,0,101]])
    for(let i=0;i<ticks;i++) step(x,z);
  expect(game.requiredScore).toBe('1/2');
  expect(game.collected.size).toBe(2);
  expect(walk.support(player.position)?.triangle.isScan).toBe(true);
  expect(player.grounded).toBe(true);
  step(0,0,true);
  expect(run.jumps).toBe(1);
  expect(player.grounded).toBe(false);
  for(let i=0;i<135;i++) step(0,0,i===28);
  expect(run.jumps).toBe(1);
  expect(run.landed).toBe(1);
  expect(game.won).toBe(false);
});

test('island reply · a choice replaces one group and cannot reinterpret another goal',()=>{
  const request='Every jump makes the island 12 percent smaller. Survive five safe landings. Collect two or three coins and a bonus star.';
  const plan=parseBrief(request);
  const question=islandQuestion(plan,request);
  expect(question.label).toContain('2 or 3 coins');
  for(const wrong of ['four','3 stars','two or three','3 and add a gem','-2','2.5','two percent',''])
    expect(question.resolve(wrong)).toBeUndefined();
  const resolved=parseBrief(question.resolve('two coins please'));
  expect(resolved.questions).toEqual([]);
  expect(resolved.surface.required).toEqual({kind:'shrink',count:5,value:12,pickups:[
    {shape:'coin',optional:false},{shape:'coin',optional:false},{shape:'star',optional:true}]});
  const more=request.replace('a bonus star','one or two bonus stars');
  // Two independent choices must both stay unresolved until explicitly answered.
  const choice=islandQuestion(parseBrief(more),more);
  expect(choice.key).toBe('coin');
  const partial=choice.resolve('two');
  const pending=parseBrief(partial);
  expect(pending.questions).toHaveLength(1);
  const bonus=islandQuestion(pending,partial);
  expect(bonus.key).toBe('bonus:star');
  expect(bonus.resolve('two coins')).toBeUndefined();
  expect(parseBrief(bonus.resolve('one')).surface.required).toEqual(resolved.surface.required);
  const sameNoun=more.replace('bonus stars','coins');
  expect(parseBrief(sameNoun).questions.length).toBeGreaterThan(0);
  const repeated=islandQuestion(parseBrief(sameNoun),sameNoun);
  expect(repeated.resolve('two or three')).toBeUndefined();
  expect(repeated.resolve('four')).toBeUndefined();
  const confirmed=parseBrief(repeated.resolve('two'));
  expect(confirmed.questions).toEqual([]);
  expect(confirmed.surface.required.pickups).toEqual([{shape:'coin',optional:false},{shape:'coin',optional:false}]);
  expect(islandChange(request)).toBeUndefined();
  expect(islandChange('Shrink the island by 60% per jump.')).toBe('percent');
  expect(islandChange('The island shrinks by 60% per jump. Survive six jumps.')).toBeUndefined();
  expect(islandChange('60% or 25%')).toBeUndefined();
});

test('island reply · shrinking too far twice leaves the real request open until a safe rate',()=>{
  const full='Die Insel schrumpft bei jedem Sprung um 60 Prozent. Vier Landungen. Zwei Kristalle und ein Bonusstern.';
  const first=parseBrief(full);
  expect(first.questions[0]).toContain('2.56 m²');
  expect(first.surface.required).toMatchObject({count:4,value:60});
  const again=islandQuestion(first,full).resolve('70 %');
  const next=parseBrief(again);
  expect(next.questions).toHaveLength(1);
  expect(next.questions[0]).toContain('0.81 m²');
  expect(next.surface.required).toMatchObject({count:4,value:70});
  const question=islandQuestion(next,again);
  for(const bad of ['5 Kristalle','25 % oder 20 %','-10 %','0','101','20.5 %']) expect(question.resolve(bad)).toBeUndefined();
  const fixed=parseBrief(question.resolve('25 %'));
  expect(fixed.questions).toEqual([]);
  expect(fixed.surface.required).toEqual({kind:'shrink',count:4,value:25,pickups:[
    {shape:'gem',optional:false},{shape:'gem',optional:false},{shape:'star',optional:true}]});
  expect(parseBrief(full.split(' Vier')[0]+' Vier Landungen.').surface.required.value).toBe(60);
  expect(parseBrief('Die Insel schrumpft bei jedem Sprung um 70 Prozent. Vier Landungen.').questions[0]).toContain('1 m²');
});

test('island reply · manual positions, names, bonus roles, camera and lighting survive a single edit',async()=>{
  const {project}=await buildWorld(parseBrief('Die Insel schrumpft bei jedem Sprung um 20 Prozent. Vier sichere Landungen, zwei Kristalle und ein Bonusstern.'));
  project.gameplay[1].position[0]=2.3;
  project.gameplay[1].name='Nordlicht';
  project.presentation.exposure=1.25;
  project.editor.camera.position[1]=18;
  const old=structuredClone(project);
  const state={surface:{kind:'shrink',count:4,value:20},definitions:project.gameplay};
  for(const [text,answer] of [['zwei oder drei Kristalle','drei'],['Die Insel schrumpft bei jedem Sprung um 60 %.','25 %'],['One or two bonus stars','two stars']]) {
    const kind=islandChange(text);
    const pending=reviseIsland(text,kind,state,true);
    const fixed=reviseIsland(islandQuestion(pending,text).resolve(answer),kind,state,true);
    expect(fixed.questions).toEqual([]);
    const edited=(await buildWorld(fixed,project)).project;
    expect(project).toEqual(old);
    for(const key of ['presentation','editor','walk','version']) expect(edited[key]).toEqual(project[key]);
    expect(edited.gameplay.slice(0,4)).toEqual(old.gameplay);
    if(kind==='percent') {
      expect(edited.gameplay).toEqual(old.gameplay);
      expect(edited.objects[0].source.fileName).toBe('agc-v6-shrink-25-4.glb');
    } else {
      expect(edited.objects).toEqual(project.objects);
      expect(edited.gameplay).toHaveLength(5);
      expect(!!edited.gameplay[4].optional).toBe(answer==='two stars');
    }
  }
});

test('island sequence · independent order, one partial answer, no fallback on conflicting rates',()=>{
  for(const text of [
    'Zwei oder drei Kristalle und ein freiwilliger Stern. Vier sichere Landungen, pro Sprung 60 % weniger Fläche.',
    'Je Sprung 70 Prozent weniger Fläche. Vier sichere Landungen. Ein Bonusstern und zwei oder drei Kristalle.',
    'Each jump leaves 60% less usable ground. Land four jumps safely. One optional star and two or three crystals.',
  ]) {
    const initial=parseBrief(text);
    const choice=islandQuestion(initial,text);
    expect(choice.key).toBe('gem');
    expect(choice.resolve('20 %')).toBeUndefined();
    expect(choice.resolve('three stars')).toBeUndefined();
    const partial=choice.resolve('drei');
    expect(choice.summary(partial)).toMatch(/^3 (Kristalle|crystals)$/);
    const current=parseBrief(partial);
    expect(current.questions).toHaveLength(1);
    expect(current.surface.required.value).toBe(text.includes('70')?70:60);
    const loss=islandQuestion(current,partial);
    expect(loss.key).toBe('percent');
    for (const wrong of ['20% or 30%','three crystals','-20%','0%']) expect(loss.resolve(wrong)).toBeUndefined();
    const corrected=parseBrief(loss.resolve('20%'));
    expect(corrected.questions).toEqual([]);
    expect(corrected.surface.required).toEqual({kind:'shrink',value:20,count:4,pickups:[
      {shape:'gem',optional:false},{shape:'gem',optional:false},{shape:'gem',optional:false},{shape:'star',optional:true}]});
  }
  const conflict='Vier Landungen auf der Insel. Bei jedem Sprung 20 % oder 60 % weniger Fläche. Drei Kristalle.';
  expect(parseBrief(conflict).questions.join(' ')).toContain('einen Flächenverlust');
});

test('island sequence · an edited object and unrelated roles survive a later count change',async()=>{
  const {project}=await buildWorld(parseBrief('Each jump shrinks the island by 12%. Survive five jumps. Collect two gems, one coin and one bonus star.'));
  project.gameplay[1].position[0]=2.2;
  const state={surface:{kind:'shrink',count:5,value:12},definitions:project.gameplay};
  const idea='Two or three crystals. One optional star. Each jump leaves 60% less ground.';
  const edit=islandChange(idea,true);
  const change=text=>reviseIsland(text,edit,state,false);
  const one=islandQuestion(change(idea),idea).resolve('three');
  const resolved=change(islandQuestion(change(one),one).resolve('12%'));
  expect(resolved.questions).toEqual([]);
  const corrected=(await buildWorld(resolved,project)).project;
  expect(corrected.gameplay.slice(0,project.gameplay.length)).toEqual(project.gameplay);
  expect(corrected.gameplay).toHaveLength(project.gameplay.length+1);
  for (const request of ['Nur zwei Kristalle.','Ändere nur die Anzahl der Kristalle auf zwei.','Set the crystal count to two.']) {
    const plan=reviseIsland(request,islandChange(request,true),{...state,definitions:corrected.gameplay},false);
    expect(plan.surface.required).toMatchObject({count:5,value:12});
    expect((await buildWorld(plan,corrected)).project).toEqual(project);
  }
  expect(islandChange('Build a new island. Shrink by 25% per jump. Two gems.',true)).toBeUndefined();
});

const lossAndLandings='Die Insel schrumpft pro Sprung um 20 %. Vier sichere Landungen. ';

test('island conflict · contradicting claims require two independent answers regardless of clause order',async()=>{
  for(const input of [
    'Zwei Kristalle sind Pflicht. Sammle drei Kristalle als Pflichtziel. Die Insel schrumpft pro Sprung um 20 %, an anderer Stelle steht 25 % pro Sprung. Vier sichere Landungen und ein freiwilliger Stern.',
    'The island shrinks by 25% per jump. 20% per jump. Four safe landings. One optional star. Collect 3 mandatory gems. Two crystals are required.',
  ]) {
    const first=parseBrief(input,'The island shrinks by 20%. Four safe landings. Collect two crystals.');
    expect(first.questions).toHaveLength(2);
    expect(first.surface.candidate).toBeNull();
    const amount=islandQuestion(first,input);
    expect(amount.key).toBe('gem');
    for(const bad of ['1','two or three','3 Sterne','25%']) expect(amount.resolve(bad)).toBeUndefined();
    const chosen=amount.resolve('3');
    const next=parseBrief(chosen);
    expect(next.questions).toHaveLength(1);
    expect(next.surface.candidate).toBeNull();
    const rate=islandQuestion(next,chosen);
    expect(rate.key).toBe('percent');
    for(const bad of ['25% or 20%','-25%','30%','3']) expect(rate.resolve(bad)).toBeUndefined();
    const plan=parseBrief(rate.resolve('25 %'));
    expect(plan.questions).toEqual([]);
    expect(plan.surface.required).toEqual({kind:'shrink',count:4,value:25,pickups:[gem,gem,gem,extraStar]});
    const {walk,project}=await prepare(plan);
    expect(proveSurface(walk,project,plan.surface.required)).toContain('31.6406 m²');
    project.gameplay.splice(1,1);
    expect(()=>proveSurface(walk,project,plan.surface.required)).toThrow('required pickup');
  }
});

test('island conflict · explicit replacements have narrow scope and never hide another contradiction',()=>{
  for(const text of [
    'Zwei Kristalle. Korrektur: drei statt zwei Pflichtkristalle. Korrektur: 25 % statt 20 % pro Sprung.',
    'Zwei Kristalle sind Pflicht. Korrektur: Statt zwei Kristallen sollen es drei Kristalle sein. Korrektur: Statt 20 % jetzt 25 % pro Sprung.',
    'Two mandatory crystals. Correction: three crystals. Correction: 25% per jump.',
  ]) {
    const brief=lossAndLandings+text;
    const result=parseBrief(brief);
    expect(result.questions).toEqual([]);
    expect(result.surface.required).toEqual({kind:'shrink',count:4,value:25,pickups:[gem,gem,gem]});
    const extra=brief+' Zwei Kristalle sind Pflicht.';
    const later=parseBrief(extra);
    expect(later.questions).toHaveLength(1);
    expect(later.surface.candidate).toBeNull();
    expect(parseBrief(islandQuestion(later,extra).resolve('zwei')).surface.required)
      .toEqual({kind:'shrink',count:4,value:25,pickups:[gem,gem]});
  }
  const correction=parseBrief(lossAndLandings+'Zwei oder drei Kristalle. Korrektur: drei Kristalle.');
  expect(correction.questions).toEqual([]);
  expect(correction.surface.required.pickups).toEqual([gem,gem,gem]);
  const abbreviated=parseBrief(lossAndLandings+'Zwei Kristalle sind Pflicht. Korrektur: drei. Korrektur: Lande fünfmal.');
  expect(abbreviated.questions).toEqual([]);
  expect(abbreviated.surface.required).toEqual({kind:'shrink',count:5,value:20,pickups:[gem,gem,gem]});
  const unresolved=lossAndLandings+'Korrektur: 25 oder 20 % pro Sprung.';
  const ask=islandQuestion(parseBrief(unresolved),unresolved);
  expect(ask.key).toBe('percent');
  expect(ask.resolve('25 oder 20')).toBeUndefined();
  expect(parseBrief(ask.resolve('25')).surface.required.value).toBe(25);
});

test('island conflict · compare like quantities only, including roles, totals and residual area',()=>{
  for(const text of [
    'Zwei Kristalle sind Pflicht, ein Kristall ist freiwillig. Nach jedem Sprung bleiben 80 %. Am Ende bleiben 40,96 % der Startfläche.',
    'Nach drei Sprüngen bleiben 51,2 %. Die Helligkeit steigt um 30 %. Zwei Pflichtkristalle und ein Bonuskristall.',
    'Drei Kristalle insgesamt. Zwei Kristalle sind Pflicht und ein Kristall ist Bonus.',
    'Drei Kristalle. Davon sind zwei Pflicht und einer optional.',
    'Zwei Pflichtkristalle. Ein Bonuskristall. Zwei Pflichtkristalle. 15 % mehr Helligkeit.',
  ]) {
    const plan=parseBrief(lossAndLandings+text);
    expect(plan.questions).toEqual([]);
    expect(plan.surface.required).toEqual({kind:'shrink',count:4,value:20,pickups:[gem,gem,extraGem]});
  }
  const free=parseBrief(lossAndLandings+'Sammle zwei von drei Sternen.');
  expect(free.questions.join(' ')).toContain('Freie Auswahl');
  expect(free.surface.candidate).toBeNull();
  const mismatch=parseBrief(lossAndLandings+'Am Ende bleiben 50 % der Startfläche.');
  expect(mismatch.questions.join(' ')).toContain('Restfläche');
  expect(mismatch.surface.candidate).toBeNull();
  const total=parseBrief(lossAndLandings+'Vier Kristalle insgesamt. Zwei Pflichtkristalle und ein Bonuskristall.');
  expect(total.questions).not.toEqual([]);
  const input=lossAndLandings+'Zwei Pflichtkristalle. Ein Bonuskristall. Drei Pflichtkristalle. Fünf sichere Landungen.';
  const landings=islandQuestion(parseBrief(input),input);
  expect(landings.key).toBe('landings');
  expect(landings.resolve('drei Kristalle')).toBeUndefined();
  const partial=landings.resolve('5 Landungen');
  const quantity=islandQuestion(parseBrief(partial),partial);
  expect(quantity.key).toBe('gem');
  const plan=parseBrief(quantity.resolve('drei'));
  expect(plan.questions).toEqual([]);
  expect(plan.surface.required).toEqual({kind:'shrink',count:5,value:20,pickups:[gem,gem,gem,extraGem]});
});

const crystalIdea='Setze drei Kristalle auf die Insel. Sammle beliebige zwei davon und lande viermal sicher. Die Insel verliert pro Sprung 20 % ihrer Fläche. Der Stern ist freiwillig.';
const crystalRule={kind:'shrink',value:20,count:4,choice:{needed:2,total:3},pickups:[gem,gem,gem,extraStar]};
test('crystal choice · the requested quota is separate from the inventory, including with a wrong proposal',async()=>{
  for(const request of [crystalIdea,lossAndLandings+'Sammle zwei von drei Kristallen. Ein Bonusstern.',
    'The island shrinks by 20% per jump. Land four times. Collect any two of three crystals and one optional star.']) {
    const plan=parseBrief(request);
    expect(plan.questions).toEqual([]);
    expect(plan.surface.required).toEqual(crystalRule);
    const {walk,project}=await prepare(plan);
    expect(project.objects[0].source.fileName).toBe('agc-v6-shrink-20-4-pick-2-of-3.glb');
    expect(proveSurface(walk,project,crystalRule)).toContain('Any 2 of 3 crystals');
    expect(()=>proveSurface(walk,project,{...crystalRule,choice:{needed:1,total:3}})).toThrow('target');
    const missing={...project,gameplay:project.gameplay.filter(o=>o!==project.gameplay[2])};
    expect(()=>proveSurface(walk,missing,{...crystalRule,pickups:missing.gameplay.slice(1)})).toThrow('3 active crystals');
    expect(()=>new GameSession([...project.gameplay,project.gameplay[1]])).toThrow('unique');
    const invalid=structuredClone(project);
    invalid.gameplay[3].position=[-2,6,0];
    expect(()=>proveSurface(walk,invalid,crystalRule)).toThrow('accessible');
  }
  const plan=parseBrief(crystalIdea,shrinkFour+'Collect one crystal and an optional star.');
  const first=await prepare(plan);
  let mismatch;
  try {proveSurface(first.walk,first.project,crystalRule);} catch(e) {mismatch=e;}
  expect(mismatch?.field).toBe('pickups');
  expect(repairSurface(plan.surface,mismatch)).toBe(true);
  const {walk,project}=await prepare(plan);
  expect(proveSurface(walk,project,crystalRule)).toContain('Any 2 of 3 crystals');
});
test('crystal choice · scoped answers retain quota, roles, floor and corrected text',()=>{
  for(const suffix of [' Kristall A ist Pflicht.',' Der erste Kristall ist Pflicht.',' Darunter Kristall A.',
    ' Der dritte ist Pflicht.',' Einer davon ist Pflicht.']) {
    const bad=crystalIdea.replace('zwei davon','vier davon')+suffix;
    const draft=parseBrief(bad);
    expect(draft.surface.candidate).toBeNull();
    const count=islandQuestion(draft,bad);
    expect(count.key).toBe('quota');
    for(const bad of ['0','vier','-2','2 oder 3','20 %']) expect(count.resolve(bad)).toBeUndefined();
    const next=count.resolve('zwei');
    expect(count.summary(next)).toBe('2 von 3');
    const pending=parseBrief(next);
    expect(pending.surface.candidate).toBeNull();
    const role=islandQuestion(pending,next);
    expect(role.key).toBe('membership');
    expect(role.resolve('vielleicht')).toBeUndefined();
    const corrected=parseBrief(role.resolve('frei'));
    expect(corrected.questions).toEqual([]);
    expect(corrected.surface.required).toEqual(crystalRule);
    const fixed=parseBrief(role.resolve('alle'));
    expect(fixed.questions).toEqual([]);
    expect(fixed.surface.required.choice).toBeUndefined();
    expect(fixed.surface.required.pickups).toEqual(crystalRule.pickups);
  }
  for(const n of ['-2','0','2.5','4']) {
    const text=lossAndLandings+'Sammle '+n+' von drei Kristallen.';
    const invalid=parseBrief(text);
    expect(invalid.surface.candidate).toBeNull();
    const corrected=parseBrief(islandQuestion(invalid,text).resolve('zwei'));
    expect(corrected.questions).toEqual([]);
    expect(corrected.surface.required.choice).toEqual({needed:2,total:3});
  }
  const four=parseBrief('Each jump shrinks the island by 12%. Land five times. Collect any 3 of 4 crystals.');
  expect(four.surface.required).toEqual({kind:'shrink',count:5,value:12,choice:{needed:3,total:4},pickups:[gem,gem,gem,gem]});
});

const mixedIdea='Sammle Kristall A und zusätzlich einen beliebigen von B oder C. Lande viermal sicher. Die Insel verliert pro Sprung 20 % ihrer Fläche. Der Stern ist freiwillig.';
const mixedRule={...crystalRule,choice:{total:3,needed:2,fixed:'A'}};
test('mixed crystals · bind roles to IDs in either language, never to name, order or proposal',async()=>{
  for(const text of [mixedIdea,'Each jump shrinks the island by 20%. Land four times. Collect crystal A and either B or C. One bonus star.']) {
    const plan=parseBrief(text);
    expect(plan.questions).toEqual([]);
    expect(plan.surface.required).toEqual(mixedRule);
    const {walk,project}=await prepare(plan);
    const rule=surfaceFrom(project.objects[0].source.fileName);
    expect(rule.members).toEqual(project.gameplay.slice(1,4).map(o=>o.id));
    expect(proveSurface(walk,project,mixedRule)).toContain('A+B / A+C');
    expect(()=>proveSurface(walk,project,crystalRule)).toThrow('target');
    expect(surfaceFrom(project.objects[0].source.fileName.replace(rule.members[1],rule.members[0]))).toBeUndefined();
    project.gameplay.reverse();
    project.gameplay.forEach(o=>o.name='Same');
    for(const order of ['AB','AC','BA','CA','BBCC','BC','CB','AA']) {
      const game=new GameSession(project.gameplay);
      const run=startSurface(rule,walk,project.objects,game);
      for(const key of order) game.collected.add(rule.members['ABC'.indexOf(key)]);
      game.collected.add(project.gameplay[0].id);
      const solved=['AB','AC','BA','CA'].includes(order);
      expect(game.hasRequiredItems).toBe(solved);
      expect(game.requiredScore).toBe(solved?'2/2':'1/2');
      game.restart(); run.reset();
      expect(game.requiredScore).toBe('0/2');
    }
  }
  const plan=parseBrief(mixedIdea,'The island shrinks 20% each jump. Land four times. Collect a single crystal.');
  let {walk,project}=await prepare(plan);
  let error;
  try {proveSurface(walk,project,mixedRule);} catch(e) {error=e;}
  expect(error?.field).toBe('pickups');
  expect(repairSurface(plan.surface,error)).toBe(true);
  ({walk,project}=await prepare(plan));
  expect(proveSurface(walk,project,mixedRule)).toContain('A+B / A+C');
});

test('mixed crystals · clarify overlaps and ambiguous membership without changing the floor or bonus',()=>{
  for(const text of [mixedIdea.replace('von B','von A'),mixedIdea+' Kristall C ist Pflicht.',
    mixedIdea+' Sammle Kristall C und B oder A.',crystalIdea+' Kristall A ist Pflicht.']) {
    const plan=parseBrief(text), ask=islandQuestion(plan,text);
    expect(plan.surface.candidate).toBeNull();
    expect(ask.key).toBe('membership');
    expect(ask.resolve('A oder B')).toBeUndefined();
    for(const fixed of 'ABC') {
      const updated=ask.resolve(fixed);
      const next=parseBrief(updated);
      expect(next.questions).toEqual([]);
      expect(next.surface.required).toEqual({...mixedRule,choice:{...mixedRule.choice,fixed}});
    }
  }
});

test('mixed crystals · distinguish missing, impossible, unresolved and playable with the real controller',async()=>{
  const {walk,project}=await prepare(parseBrief(mixedIdea));
  const rule=surfaceFrom(project.objects[0].source.fileName);
  const inspect=(state,match)=>{
    const before=structuredClone(project);
    const result=crystalRoutes(walk,project,rule);
    expect(result.state,result.failure || result.detail).toBe(state);
    expect(result.failure || result.detail).toContain(match);
    expect(project).toEqual(before);
    expect(walk.detached.size).toBe(0);
    return result.routes;
  };
  const [,a,b,c]=project.gameplay;
  const routes=inspect('verified','Route verified');
  expect(new Set(routes.map(r=>r.last))).toEqual(new Set(['landing','pickup']));
  expect(new Set(routes.map(r=>r.pair))).toEqual(new Set(['AB','BA','AC','CA']));
  a.position[0]=16;
  inspect('impossible','Crystal A');
  a.position[0]=7;
  const flight=inspect('verified','Turn back in midair');
  expect(flight.map(o=>o.pair)).toEqual(['AB','AC']);
  expect(flight.every(o=>o.jump?.slot==='A' && o.jump.turnAfter<o.jump.airTicks)).toBe(true);
  a.position[0]=8.4;
  inspect('unknown','crystal A');
  a.position[0]=4.9;
  b.position[1]=20;
  const before=inspect('verified','Out of reach · B');
  expect(before.map(r=>r.last)).toEqual(['landing']);
  expect(before[0].pair).toBe('AC');
  c.position[2]=-15;
  inspect('impossible','B / C');
  c.position[2]=-2.4;
  project.gameplay.splice(2,1);
  inspect('verified','Missing · B');
  a.id='replacement';
  inspect('missing','Restore A');
  project.gameplay.shift();
  inspect('missing','finish');
});

test('mixed crystals · a flight proof expires on collision, finish or movement changes',async()=>{
  const {walk,project}=await prepare(parseBrief(mixedIdea));
  const [finish,a]=project.gameplay;
  a.position[0]=7;
  const [disc]=project.objects;
  const rule=surfaceFrom(disc.source.fileName);
  const check=(data,state)=>{
    const result=crystalRoutes(data,project,rule);
    expect(result.state,result.failure || result.detail).toBe(state);
    expect(data.detached.size).toBe(0);
    return result;
  };
  const before=structuredClone(project);
  expect(check(walk,'verified').routes[0].jump.slot).toBe('A');
  const bytes=await terrainFile(disc.source.fileName).arrayBuffer();
  const island=await new GLTFLoader().parseAsync(bytes,'');
  const wall=new Mesh(new BoxGeometry(.2,4,14));
  wall.position.set(4,2,0);
  const changed=analyzeWalk([{...disc,root:island.scene},
    {kind:'primitive',bodyType:'static',id:'wall',root:wall}],project.walk);
  changed.spawn=walk.spawn.clone();
  expect(check(changed,'unknown').failure).toContain('Route unverified');
  finish.position[2]=19;
  expect(check(walk,'impossible').failure).toContain('Finish');
  finish.position[2]=before.gameplay[0].position[2];
  // Negative control in this isolated worker. The real controller still
  // handles collision and gravity, but the input cannot trigger a jump.
  const step=WalkPlayer.prototype.step;
  try {
    WalkPlayer.prototype.step=function(dt,x,z,jump,sprint){return step.call(this,dt,x,z,false,sprint);};
    check(walk,'unknown');
  } finally { WalkPlayer.prototype.step=step; }
  check(walk,'verified');
  expect(project).toEqual(before);
});

// Inject contacts directly to separate the rule from path finding.
function observe({project,walk},map,keys,bonus,lands) {
  const defs=project.gameplay,game=new GameSession(defs),player=new WalkPlayer(walk,defs);
  const run=startSurface(surfaceFrom(project.objects[0].source.fileName),walk,project.objects,game);
  const step=jump=>{
    run.step(player,1/120,0,0,jump);
    game.tick(player.position,1/120,walk,player.grounded);
  };
  try {
    for(let i=0;i<60;i++) step(false);
    for(const key of keys+(bonus?'*':'')) {
      const id=key==='*'?map.at(-1):map['ABC'.indexOf(key)];
      const pos=new Vector3().fromArray(defs.find(o=>o.id===id).position);
      for(let i=0;i<2;i++){
        game.tick(pos,1/120,walk,true);
        game.tick(player.position,1/120,walk,true);
      }
    }
    for(let i=0;i<lands;i++){
      step(true);
      for(let t=0;t<130;t++) step(false);
    }
    expect(run.landed).toBe(lands);
    expect(game.collected.size).toBe(keys.length+Number(bonus));
    return {won:game.won,score:game.requiredScore};
  } finally { run.reset(); }
}

const quotaFloor='Die Insel schrumpft pro Sprung um 20 %. Lande viermal sicher.';
const twoOfThree='Sammle zwei von drei Kristallen.';
const mustB='Du musst Kristall B sammeln.';
const quotaGoal={...crystalRule,pickups:[gem,gem,gem]};
test('mixed crystals · named quota counts only the correct pairs, separately from landings',async({},info)=>{
  const rows=[];
  for(const [request,fixed,winning] of [
    [twoOfThree+' '+mustB,'B',['AB','BA','BC','CB']],
    ['Du musst Kristall A sammeln. '+twoOfThree,'A',['AB','BA','AC','CA']],
    [twoOfThree+' Kristall C ist Pflicht.','C',['AC','CA','BC','CB']],
    [twoOfThree+' Du musst Kristall B nicht sammeln.',null,['AB','BA','AC','CA','BC','CB']],
    ['Sammle beliebige zwei von drei Kristallen.',null,['AB','BA','AC','CA','BC','CB']],
  ]) {
    const plan=parseBrief(request+' '+quotaFloor);
    expect(plan.questions).toEqual([]);
    const choice=fixed?{...quotaGoal.choice,fixed}:quotaGoal.choice;
    expect(plan.surface.required).toEqual({...quotaGoal,choice});
    const world=await prepare(plan);
    const ids=world.project.gameplay.slice(1).map(o=>o.id);
    for(const keys of ['AB','BA','AC','CA','BC','CB']) for(const lands of [3,4]) {
      const complete=winning.includes(keys);
      const expected={won:lands===4 && complete,score:complete?'2/2':'1/2'};
      const actual=observe(world,ids,keys,false,lands);
      expect(actual,[request,keys,lands].join(' ')).toEqual(expected);
      rows.push({request,keys,lands,expected,actual});
    }
  }
  await writeFile(info.outputPath('pairs.json'),JSON.stringify(rows,null,2));
});

test('mixed crystals · named quota resolves only unambiguous obligations',()=>{
  const expected={...quotaGoal,choice:{needed:2,total:3,fixed:'B'}};
  for(const request of [twoOfThree+' '+mustB+' Kristall B ist Pflicht.',
    'Sammle zwei von drei Kristallen und du musst den Kristall B einsammeln.',
    'Collect two of three crystals. You must collect crystal B.']) {
    const plan=parseBrief(request+' '+quotaFloor);
    expect(plan.questions).toEqual([]);
    expect(plan.surface.required).toEqual(expected);
  }
  for(const request of [twoOfThree+' '+mustB+' Du musst Kristall A sammeln.',
    'Sammle beliebige zwei von drei Kristallen. '+mustB,
    twoOfThree+' '+mustB+' Kristall B ist nicht Pflicht.',
    twoOfThree+' Kristall B ist freiwillig. '+mustB,
    twoOfThree+' Du musst Kristall B oder Kristall C sammeln.']) {
    const text=request+' '+quotaFloor;
    const plan=parseBrief(text),ask=islandQuestion(plan,text);
    expect(plan.surface.candidate).toBeNull();
    expect(ask?.key,request).toBe('membership');
    expect(ask.resolve('A oder B')).toBeUndefined();
    const next=parseBrief(ask.resolve('B'));
    expect(next.questions).toEqual([]);
    expect(next.surface.required).toEqual(expected);
  }
});

test('mixed crystals · independent 112-state oracle, duplicate IDs and a wrong-role control',async({},info)=>{
  const fixed=await prepare(parseBrief(shrinkFour+'Two crystals and a bonus star.'));
  const choice=await prepare(parseBrief(crystalIdea));
  const manual=await prepare(parseBrief(mixedIdea));
  const {project}=manual;
  project.gameplay[1].name='Ruby';
  project.gameplay[1].position[0]=2.2;
  const initial=structuredClone(project);
  const slots=p=>p.gameplay.slice(1).map(o=>o.id);
  const ids=slots(initial);
  const state={surface:surfaceFrom(project.objects[0].source.fileName),definitions:project.gameplay};
  const revised=await prepare(parseBrief('Sammle Kristall B und A oder C.','',state),project);
  expect(project).toEqual(initial);
  expect(revised.project.gameplay).toEqual(initial.gameplay);
  // Freeze the allowed sets by intent, before consulting the actual role data.
  const cases=[
    ['fixed',fixed,slots(fixed.project),['AB']],
    ['any',choice,slots(choice.project),['AB','AC','BC','ABC']],
    ['change',revised,ids,['AB','BC','ABC']],
    ['restore',manual,ids,['AB','AC','ABC']],
  ];
  const rows=[];
  for(const [label,world,map,allowed] of cases) {
    const defs=world.project.gameplay;
    expect(()=>new GameSession([...defs,defs[1]])).toThrow(/unique/);
    const sets=label==='fixed'?['','A','B','AB']:['','A','B','C','AB','AC','BC','ABC'];
    for(const keys of sets) for(const bonus of [false,true]) for(const lands of [3,4]) {
      const enough=allowed.includes(keys);
      const expected={won:lands===4 && enough,score:(enough?2:keys?1:0)+'/2'};
      const actual=observe(world,map,keys,bonus,lands);
      expect(actual,[label,keys,bonus,lands].join(' ')).toEqual(expected);
      rows.push({label,keys,bonus,lands,expected,actual});
    }
  }
  expect(rows).toHaveLength(112);
  const corrupt=structuredClone(initial);
  const src=corrupt.objects[0].source;
  src.fileName=src.fileName.replace('must-A','must-B');
  const correct=rows.find(r=>r.label==='restore' && r.keys==='BC' && !r.bonus && r.lands===4);
  const wrong=observe({...manual,project:corrupt},ids,'BC',false,4);
  expect(correct.expected).toEqual({won:false,score:'1/2'});
  expect(wrong).toEqual({won:true,score:'2/2'});
  await info.attach('oracle',{body:JSON.stringify({rows,wrong}),contentType:'application/json'});
});

test('mixed crystals · role wording keeps the quota, or asks before building',async({},info)=>{
  const rows=[];
  for(const [phrase,role] of [
    ['Du musst den Kristall B holen.','B'],
    ['Kristall B musst du sammeln.','B'],
    ['Du musst Kristall B unbedingt sammeln.','B'],
    ['Kristall B darf nicht fehlen.','B'],
    ['Du musst Kristall B und Kristall C sammeln.','ask'],
    ['Du musst Kristall B sammeln. Du darfst Kristall B nicht sammeln.','ask'],
    ['Du kannst Kristall B auslassen.','free'],
    ['Du musst Kristall B sammeln, aber nicht zuerst.','B'],
    ['Du musst Kristall B sammeln um zwei von drei Kristallen zu haben.','B'],
    ['Du darfst Kristall B nicht sammeln.','ask'],
    ['Du musst Kristall B und C sammeln.','ask'],
    ['Vielleicht Kristall C.','ask'],
    ['Du musst Kristall B nicht sammeln.','free'],
    ['Crystal C must not be missing.','C'],
    ['You must collect crystal C and crystal A.','ask'],
    ['Kristall A musst du unbedingt einsammeln.','A'],
  ]) {
    const request=(phrase.includes('zwei von drei')?'':twoOfThree+' ')+phrase+' '+quotaFloor;
    const plan=parseBrief(request);
    if(role==='ask') {
      const ask=islandQuestion(plan,request);
      expect(plan.surface.candidate,request).toBeNull();
      expect(ask?.key,request).toBe('membership');
      for(const fixed of ['C','B']) {
        const next=parseBrief(ask.resolve(fixed));
        expect(next.questions,request).toEqual([]);
        expect(next.surface.required).toEqual({...quotaGoal,choice:{needed:2,total:3,fixed}});
      }
      rows.push({phrase,role,question:ask.label});
      continue;
    }
    expect(plan.questions,request).toEqual([]);
    const choice=role==='free'?quotaGoal.choice:{needed:2,total:3,fixed:role};
    expect(plan.surface.required,request).toEqual({...quotaGoal,choice});
    const world=await prepare(plan),ids=world.project.gameplay.slice(1).map(o=>o.id);
    const results={};
    for(const keys of ['A','AC','AB','BC']) {
      const win=keys.length===2 && (role==='free' || keys.includes(role));
      results[keys]=observe(world,ids,keys,false,4);
      expect(results[keys],request+' '+keys).toEqual({won:win,score:win?'2/2':'1/2'});
    }
    rows.push({phrase,role,results});
  }
  await writeFile(info.outputPath('phrases.json'),JSON.stringify(rows,null,2));
});

test('mixed crystals · role revisions preserve the inventory, ID order and manual edits',async({},info)=>{
  const {project}=await prepare(parseBrief(twoOfThree+' Kristall B ist Pflicht. '+quotaFloor));
  const state=p=>({definitions:p.gameplay,surface:surfaceFrom(p.objects[0].source.fileName)});
  const ids=state(project).surface.members;
  project.gameplay[1].position[0]=2.2;
  project.gameplay[1].name='Ruby';
  project.gameplay.reverse();
  project.presentation.exposure=1.2;
  const original=structuredClone(project);
  const rate='Die Insel schrumpft pro Sprung um 15 %. ';
  const rows=[];
  let prior=project;
  for(const [text,fixed] of [
    [rate+'Kristall B ist Pflicht.','B'],[rate+'Kristall C ist Pflicht.','C'],
    [rate+'Sammle Kristall B und A oder C.','B'],['Kristall C ist Pflicht.','C'],
    ['Du musst Kristall B unbedingt sammeln.','B'],['Kristall C darf nicht fehlen.','C'],
    ['Kristall C ist Pflicht.','C'],
  ]) {
    const before=structuredClone(prior);
    const change=islandChange(text,true);
    expect(change,text).toBe('goals');
    const plan=reviseIsland(text,change,state(prior),true);
    expect(plan.questions,text).toEqual([]);
    expect(plan.surface.required).toEqual({...quotaGoal,value:15,choice:{needed:2,total:3,fixed}});
    const next=await prepare(plan,prior);
    expect(prior).toEqual(before);
    expect(state(next.project).surface.members).toEqual(ids);
    for(const field of ['editor','presentation','gameplay','walk','version']) expect(next.project[field]).toEqual(original[field]);
    const results={};
    for(const keys of ['A','AB','AC','BC']) {
      const win=(fixed==='B'?['AB','BC']:['AC','BC']).includes(keys);
      results[keys]=observe(next,ids,keys,false,4);
      expect(results[keys],text+keys).toEqual({won:win,score:win?'2/2':'1/2'});
    }
    rows.push({text,fixed,results});
    prior=next.project;
  }
  const current=state(prior);
  const bad=rate+'Du musst Kristall B und Kristall C sammeln.';
  const pending=reviseIsland(bad,'goals',current,true);
  const question=islandQuestion(pending,bad);
  expect(question?.key).toBe('membership');
  expect(pending.surface.candidate).toBeNull();
  for(const [reply,choice] of [['B',{needed:2,total:3,fixed:'B'}],['frei',{needed:2,total:3}],['alle',undefined]]) {
    const next=reviseIsland(question.resolve(reply),'goals',current,true);
    expect(next.questions).toEqual([]);
    expect(next.surface.required.choice).toEqual(choice);
    expect((await prepare(next,prior)).project.gameplay).toEqual(original.gameplay);
  }
  expect(islandChange(rate,true)).toBe('percent');
  const pure=reviseIsland(rate,'percent',current,true);
  expect(pure.surface.required.choice).toEqual(current.surface.choice);
  expect((await prepare(pure,prior)).project.gameplay).toEqual(original.gameplay);
  const unnamed=rate+'Kristall ist Pflicht.';
  const unclear=reviseIsland(unnamed,'goals',current,true);
  expect(unclear.surface.candidate).toBeNull();
  expect(islandQuestion(unclear,unnamed)?.key).toBe('membership');
  const withStar=reviseIsland(rate+'Kristall B ist Pflicht. Ein Bonusstern.','goals',current,true);
  expect(withStar.questions).toEqual([]);
  expect(withStar.surface.required.pickups).toEqual(crystalRule.pickups);
  const fewer=reviseIsland(rate+'Ein Kristall ist Pflicht.','goals',current,true);
  expect(fewer.surface.required.pickups).toEqual([gem]);
  const repeated=reviseIsland(twoOfThree,'goals',current,true);
  expect(repeated.surface.required.choice).toEqual(current.surface.choice);
  for(const phrase of ['Sammle beliebige zwei von drei Kristallen.','Du kannst Kristall C auslassen.']) {
    expect(reviseIsland(phrase,islandChange(phrase,true),current,true).surface.required.choice).toEqual({total:3,needed:2});
  }
  const explicit=reviseIsland('Sammle einen von drei Kristallen.','goals',current,true);
  expect(explicit.surface.required.choice).toEqual({total:3,needed:1});
  expect(project).toEqual(original);
  await writeFile(info.outputPath('edits.json'),JSON.stringify(rows,null,2));
});
