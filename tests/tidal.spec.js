import { test,expect } from '@playwright/test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { parseBrief } from '../src/game-brief.js';
import { buildWorld } from '../src/brief-world.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { GameSession } from '../src/gameplay.js';
import { startSurface, supportArea, proveSurface } from '../src/surface-game.js';
import { tidalScene } from '../src/tidal-scene.js';
import { auditTide } from '../src/tidal-check.js';
import { detailLevel } from '../src/coastal-climate.js';
import { maskHalos } from '../src/coastal-lights.js';
import { makePlayer } from '../src/player-model.js';
import { validatePresentation } from '../src/scan-cleanup.js';

const pier='Cross eight wooden planks that collapse behind me at sunset. Reach the lighthouse.';
async function world(prompt,level='medium',reduced=false) {
  const plan=parseBrief(prompt);
  expect(plan.questions).toEqual([]);
  const {project,bytes}=await buildWorld(plan);
  const objects=[];
  for(const o of project.objects) {
    const root=o.kind==='model'?(await new GLTFLoader().parseAsync(bytes,'')).scene:
      new T.Group().add(new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial({color:o.color})));
    root.position.fromArray(o.transform.position);
    root.scale.fromArray(o.transform.scale);
    objects.push({...o,root});
  }
  const rule=plan.surface.required, quality=detailLevel(level,false,false);
  const walk=analyzeWalk(objects,project.walk);
  walk.spawn=new T.Vector3().fromArray(project.walk.spawn);
  const proof=proveSurface(walk,project,{...rule,lighthouse:plan.lighthouse});
  const game=new GameSession(project.gameplay,()=>0),player=new WalkPlayer(walk,project.gameplay);
  const run=startSurface(rule,walk,objects,game);
  const scene=tidalScene({objects,goals:project.gameplay,scenery:project.scenery||[],rule,quality,
    presentation:project.presentation,reduced,clean:()=>{}});
  const tick=(jump=false,z=0)=>{
    run.step(player,1/120,0,z,jump);
    if(!run.lost) game.tick(player.position,1/120,walk,player.grounded);
    scene.update(1/120,run,player,game.won);
  };
  for(let i=0;i<120 && !player.grounded;i++) tick();
  expect(player.grounded).toBe(true);
  return {proof,project,scene,rule,run,game,walk,player,tick,find:name=>scene.group.getObjectByName(name)};
}

// Sum the drawn top faces independently of the player support grid and HUD.
function visibleArea(g) {
  const p=g.attributes.position;
  const vertex=k=>new T.Vector3().fromBufferAttribute(p,k);
  let area=0;
  for(let i=0;i<g.drawRange.count;i+=3)
    area+=new T.Triangle(vertex(i),vertex(i+1),vertex(i+2)).getArea();
  return area;
}
for(const [text,count,rate] of [
  ['Windige Grasinsel bei Sonnenuntergang. Bei jedem Absprung 20 Prozent kleiner. Sieg nach vier sicheren Landungen.',4,20],
  ['Every jump makes the island 12 percent smaller. Survive five safe landings at night.',5,12],
  ['Spiele auf einer Insel. Sie schrumpft bei jedem Absprung um 12 %. Gewinne nach vier Landungen.',4,12],
  ['Jump five times. Every jump shrinks the island by 20 percent.',5,20],
]) test('tidal · '+text,async()=>{
  const {scene,run,game,tick,walk,player,find,rule}=await world(text);
  expect(rule).toEqual({kind:'shrink',count,value:rate});
  const turf=find('Tidal turf'), uv=turf.geometry.attributes.uv.array.slice();
  const area=[];
  const measure=k=>{
    const expected=100*(1-rate/100)**k;
    area.push(supportArea(walk));
    expect(area.at(-1)).toBeCloseTo(expected,3);
    expect(visibleArea(turf.geometry)).toBeCloseTo(expected,3);
  };
  measure(0);
  for(let i=1;i<=count;i++){
    tick(true);
    measure(i);
    expect(player.grounded).toBe(false);
    expect(game.won).toBe(false);
    expect(find('Sod and spray').count).toBeGreaterThan(0);
    for(let k=0;k<160 && !player.grounded;k++) tick(k!==16);
    expect(player.grounded).toBe(true);
    expect(game.won).toBe(i===count);
    for(let k=0;k<8;k++) tick(true);
    expect(run.jumps).toBe(i);
    tick();
  }
  console.log('Support m²',area.map(v=>+v.toFixed(5)));
  const rim=find('Tidal rim');
  expect(scene.settling).toBe(true);
  const color=rim.material.color.clone();
  scene.update(0,run,player,true);
  expect(rim.material.color).toEqual(color);
  scene.update(.3,run,player,true);
  expect(rim.material.color).not.toEqual(color);
  for(let i=0;i<25;i++) scene.update(.04,run,player,true);
  expect(scene.settling).toBe(false);
  expect(turf.geometry.attributes.uv.array).toEqual(uv);
  expect(find('Tidal lighthouse')).toBeUndefined();
  game.restart();run.reset();player.respawn();tick();
  measure(0);
  expect(find('Sod and spray').count).toBe(0);
  scene.dispose();
});

test('tidal · fail closed after two narrow repairs and never silently substitute a new goal',async()=>{
  const {scene,rule,find,project}=await world(pier,'high');
  const before=JSON.stringify(project.gameplay);
  const lamp=find('Guide lamp'),owner=lamp.parent, history=[];
  const input={...scene,rule};
  lamp.position.x=0;
  const light=scene.group.getObjectByProperty('isPointLight',true);
  light.intensity=50;
  expect(auditTide(input,history)).toBe(true);
  expect(light.intensity).toBe(3);
  expect(history).toHaveLength(2);
  expect(Math.abs(lamp.position.x)).toBeGreaterThan(.78);
  lamp.position.z=1;
  expect(()=>auditTide(input,history)).toThrow('Draft unchanged');
  scene.group.add(lamp);
  expect(()=>auditTide(input)).toThrow('Unattached guide lamp');
  owner.add(lamp);lamp.position.z=0;
  const slab=find('Worn timber');
  slab.material.map=null;
  expect(()=>auditTide(input)).toThrow('Missing wooden surface');
  expect(JSON.stringify(project.gameplay)).toBe(before);
  scene.dispose();
});

test('tidal · water responds at impact, removed planks carry the fittings and cannot cast a landing shadow',async()=>{
  const {scene,rule,run,tick,player,walk,game,find}=await world(pier);
  expect(rule.count).toBe(8);
  expect(scene.boards.size).toBe(8);
  const board=find('Guide lamp').parent;
  for(let i=0;i<220 && board.rotation.x===0;i++) tick(false,-1);
  expect(board.rotation.x).toBeLessThan(0);
  expect(find('Sod and spray').count).toBe(0);
  const pos=board.position.clone();
  scene.update(0,run,player);
  expect(board.position).toEqual(pos);
  expect(walk.support(new T.Vector3(0,.04,pos.z),.05,.1)).toBeFalsy();
  for(let i=0;i<68;i++) tick(false,-1);
  expect(find('Sod and spray').count).toBeGreaterThan(0);
  for(let i=0;i<36;i++) tick(false,-1);
  expect(board.visible).toBe(false);
  expect(find('Landing shadow').visible).toBe(true);
  tick(true,1);
  expect(find('Landing shadow').visible).toBe(false);
  for(let i=0;i<3;i++){
    game.restart();run.reset();player.respawn();tick();
    expect(board.visible).toBe(true);
    expect(board.position.y).toBeCloseTo(-.1);
    expect(board.rotation.x).toBe(0);
    expect(find('Sod and spray').count).toBe(0);
    expect(run.released.size).toBe(0);
  }
  scene.dispose();
});

test('tidal · hide a real guide halo behind a post, wall or player, also when the quad is wider',async()=>{
  const {scene,find}=await world(pier);
  scene.group.updateMatrixWorld(true);
  const halo=find('Guide halo'),pos=halo.getWorldPosition(new T.Vector3());
  const cam=new T.PerspectiveCamera();
  cam.position.copy(pos).z+=4;
  const block=w=>new T.Mesh(new T.BoxGeometry(w,2,.1));
  for (const o of [block(.04),block(3),makePlayer()]) {
    const blockers=[];
    o.traverse(m=>{if(m.isMesh)blockers.push(m);});
    o.position.copy(pos).z+=2;
    o.updateMatrixWorld(true);
    maskHalos([halo],cam,blockers);
    expect(halo.visible).toBe(false);
    o.position.x+=5;
    o.updateMatrixWorld(true);
    maskHalos([halo],cam,blockers);
    expect(halo.visible).toBe(true);
  }
  expect(halo.material.depthTest).toBe(true);
  scene.dispose();
});

test('tidal · low motion, no glow, validated preferences and legacy opt-out',async()=>{
  const {scene,find,tick}=await world(pier+' Without glow. Less decoration.','low',true);
  expect(find('Guide halo')).toBeUndefined();
  expect(find('Beacon halo')).toBeUndefined();
  expect(find('Salt-worn plaster')).toBeDefined();
  for(let i=0;i<200;i++) tick(false,-1);
  expect(find('Guide lamp').parent.visible).toBe(false);
  expect(find('Sod and spray').count).toBe(0);
  const base={lighting:'studio',exposure:1,background:'light'};
  expect(validatePresentation(base)).toEqual(base);
  expect(()=>validatePresentation({...base,coastStyle:'arbitrary'})).toThrow('island atmosphere');
  scene.dispose();
});
