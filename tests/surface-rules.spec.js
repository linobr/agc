import {test,expect} from '@playwright/test';
import {BoxGeometry,Mesh,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {buildWorld} from '../src/brief-world.js';
import {parseBrief} from '../src/game-brief.js';
import {analyzeWalk} from '../src/walk.js';
import {proveSurface} from '../src/surface-game.js';
import {terrainFile} from '../src/brief-terrain.js';

async function prepare(plan) {
  const {project,bytes}=await buildWorld(plan);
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
  for (const extra of [' Collect three coins.',' With a double jump.',' Each jump lasts 5 seconds.'])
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
