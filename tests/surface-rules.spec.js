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
