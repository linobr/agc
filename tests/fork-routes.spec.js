import {test,expect} from '@playwright/test';
import {Mesh,BoxGeometry} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {parseBrief,parseRevision} from '../src/game-brief.js';
import {buildWorld,proveCrossing} from '../src/brief-world.js';
import {analyzeWalk} from '../src/walk.js';
import {GameSession} from '../src/gameplay.js';
import {parseProject} from '../src/project.js';
import {inspectGameReadiness} from '../src/game-readiness.js';

async function scene(plan) {
  const {project,bytes}=await buildWorld(plan);
  const model=(await new GLTFLoader().parseAsync(bytes,'')).scene;
  const compute=()=>analyzeWalk(project.objects.map(o=>{
    const root=o.kind==='model'?model:new Mesh(new BoxGeometry(1,1,1));
    root.position.fromArray(o.transform.position);
    root.scale.fromArray(o.transform.scale);
    return {...o,root};
  }),project.walk);
  return {project,walk:compute(),compute};
}

test('a late route and a mixed collection contract work with both physical crossings',async()=>{
  const text='I want a mountain trail at night. Let me fly. '+ 'The player should explore on foot and see the scenery. '.repeat(12)+
    'Past a fork take the brigde on the right or the stepping stones. Checkponts 3 then 1 then 2. Two required crystals and one bonus crystal. Two optional coins. Reach the lighthouse.';
  const plan=parseBrief(text,'Forest. Left bridge. Optional gems. Checkpoints 1 then 2.');
  expect(plan).toMatchObject({world:'mountain',mood:'night',fork:{side:'right'},order:[3,1,2],
    shapes:['gem','gem','gem','coin','coin'],bonus:[2,3,4],lighthouse:true,questions:[]});
  expect(plan.open.join(' ')).toContain('Flight');
  const {project,walk}=await scene(plan);
  const [safe,short]=proveCrossing(walk,project,plan.fork);
  expect(safe.launches).toBe(0);
  expect(short.launches).toBe(2);
  expect(short.seconds).toBeLessThan(safe.seconds);
  for (const run of [safe,short]) {
    expect(run.flags).toEqual(project.gameplay.filter(o=>o.type==='checkpoint').map(o=>o.id));
    expect(run.items).toEqual(project.gameplay.filter(o=>o.type==='collectible'&&!o.optional).map(o=>o.id));
    expect(run.goal).toBe(project.gameplay.find(o=>o.name==='Lighthouse').id);
  }
});

test('optional items never satisfy a required count, and a missing flag cannot open a checkpoint gate',async()=>{
  const plan=parseBrief('Wald mit zwei Wegen, zwei Kristalle und ein Bonuskristall. Ein Kontrollpunkt.');
  const {walk,project}=await scene(plan);
  const flag=project.gameplay.find(o=>o.type==='checkpoint');
  const bonus=project.gameplay.find(o=>o.optional);
  const gate=project.gameplay.find(o=>o.gate);
  const session=new GameSession(project.gameplay);
  session.visited.add(flag.id);
  session.collected.add(bonus.id);
  session.collected.add(session.requiredItems[0].id);
  expect(session.gateOpen(gate)).toBe(false);
  session.gateBlocked=true;
  expect(session.message).toContain('1/2');
  session.collected.add(session.requiredItems[1].id);
  expect(session.gateOpen(gate)).toBe(true);
  session.restart();
  expect(session.gateOpen(gate)).toBe(false);
  flag.enabled=false;
  const incomplete=new GameSession(project.gameplay);
  for (const item of incomplete.requiredItems) incomplete.collected.add(item.id);
  expect(incomplete.gateOpen(gate)).toBe(false);
  expect(()=>proveCrossing(walk,project,plan.fork)).toThrow(/active checkpoint/);
  const {blockers}=inspectGameReadiness(project.gameplay,{hasScan:true,hasWalkData:true,hasSpawn:true});
  expect(blockers).toContain('Add or enable a checkpoint to unlock the gate.');
});

test('v15 resume accepts only ordered verified IDs and refuses older schema or a running timer',async()=>{
  const {project}=await buildWorld(parseBrief('A forest fork. Checkpoints 2 then 1. Optional coin.'));
  const [first,second]=project.gameplay.filter(o=>o.type==='checkpoint').map(o=>o.id);
  const bonus=project.gameplay.find(o=>o.optional).id;
  const read=changes=>parseProject(JSON.stringify({...project,...changes}));
  expect(read({resume:[bonus,first]}).resume).toEqual([bonus,first]);
  for(const resume of [[second],[second,first],[first,first],[bonus,bonus],['unknown'],[[1,0,0]]])
    expect(()=>read({resume})).toThrow(/resume/);
  expect(()=>read({version:14})).toThrow(/version 15/);
  expect(()=>read({resume:[first],timeLimit:60})).toThrow(/resume/);
});

test('preserve explicit requirements against hints, negation and over-limit bonuses',()=>{
  expect(parseBrief('Forest fork with two gems.','One optional gem.')).toMatchObject({bonus:[],collectibles:2});
  expect(parseBrief('Mountain fork with two flags. Checkpoints in reverse order.','Checkpoints 1 then 2 then 3.').order).toEqual([2,1]);
  expect(parseBrief('Mountain with a bridge but no fork.').fork).toBeUndefined();
  expect(parseBrief('Forest fork, no gems.',{unexpected:true}).collectibles).toBe(0);
  const plan=parseBrief('Two trails and twenty optional stars.');
  expect(plan.bonus).toHaveLength(4);
  expect(plan.approximated.join(' ')).toContain('4');
  expect(parseRevision('Mach es Nacht und verbreitere nur die Brücke.')).toEqual({mood:'night',width:'wider'});
});

test('shared approach precedes either branch, a real obstacle blocks only the bridge',async()=>{
  const plan=parseBrief('Collect two coins before the fork. After the crossing take one star, then find a checkpoint. A mountain trail.');
  const {project,walk,compute}=await scene(plan);
  const coins=project.gameplay.filter(o=>o.shape==='coin');
  expect(coins).toHaveLength(2);
  expect(coins.every(o=>o.position[2]>=plan.fork.split)).toBe(true);
  expect(project.gameplay.find(o=>o.shape==='star').position[2]).toBeLessThan(plan.fork.merge);
  const proofs=proveCrossing(walk,project,plan.fork);
  expect(proofs.map(p=>p.items.slice(0,2))).toEqual([coins.map(o=>o.id),coins.map(o=>o.id)]);
  const deck=project.objects.find(o=>o.name==='Bridge deck');
  const [x,,z]=deck.transform.position;
  const block={...deck,name:'Rock wall',id:'wall',transform:{...deck.transform,position:[x,1,z],scale:[2,2,1]}};
  project.objects.push(block);
  const blocked=compute();
  expect(()=>proveCrossing(blocked,project,plan.fork)).toThrow(/Bridge blocked/);
});
