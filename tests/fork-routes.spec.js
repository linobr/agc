import {test,expect} from '@playwright/test';
import {Mesh,BoxGeometry} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {parseBrief,parseRevision} from '../src/game-brief.js';
import {buildWorld,bridgeRevision,proveCrossing} from '../src/brief-world.js';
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

test('step edit · change a mirrored shortcut in metres and centimetres without moving the bridge',async()=>{
  const plan=parseBrief('Desert fork. Bridge on the right. Stepping stones on the left. One checkpoint.');
  expect(plan.fork.side).toBe('right');
  const {project,compute}=await scene(plan);
  for(const [command,gap] of [
    ['Set the gap between the stepping stones to 1.4 metres.',1.4],
    ['Verringere den Abstand der Trittsteine um 20 cm.',1.2],
    ['Setze den Abstand der Trittsteine auf 1,05 m.',1.05],
    ['Move the stepping stones farther apart.',1.2],
  ]) {
    const {resizeDeck}=bridgeRevision(project,parseRevision(command));
    expect(resizeDeck.objects.map(o=>o.name)).toEqual(['Stepping stone 1','Stepping stone 3']);
    project.objects=project.objects.map(o=>resizeDeck.objects.find(s=>s.id===o.id)||o);
    const [first,middle,last]=project.objects.filter(o=>o.name.startsWith('Stepping stone')).map(o=>o.transform);
    expect(first.position[2]-middle.position[2]-first.scale[2]).toBeCloseTo(gap);
    expect(middle.position[2]-last.position[2]-last.scale[2]).toBeCloseTo(gap);
    expect(proveCrossing(compute(),project,plan.fork).map(r=>r.launches)).toEqual([0,2]);
  }
});

test('step edit · reject unsafe distances and preserve hand-positioned stones',async()=>{
  const {project}=await buildWorld(parseBrief('Forest fork. One checkpoint.'));
  const change=text=>bridgeRevision(project,parseRevision(text));
  expect(parseRevision('Do not change the spacing of the stepping stones.')).toEqual({});
  expect(parseRevision('Lass den Abstand der Trittsteine unverändert.')).toEqual({});
  for(const amount of ['0 m','-1.2 m','12 m','1400 cm','5 feet']) {
    expect(()=>change('Set the stepping stone gap to '+amount)).toThrow(/1.00 to 1.40 m/);
  }
  project.objects.find(o=>o.name==='Stepping stone 2').transform.position[0]+=1;
  const manual=structuredClone(project);
  expect(()=>change('Move the stepping stones closer.')).toThrow(/aligned/);
  expect(project).toEqual(manual);
});

test('joint goal · a required wayside item is not a bonus on either path',async()=>{
  const plan=parseBrief('A forest fork with a safe bridge and stepping stones. Collect one required crystal off the trail. Reach the checkpoint. No gate.',
    'Give the player an optional coin and an open exit.');
  expect(plan).toMatchObject({bonus:[],shapes:['gem'],checkpoints:1,gate:false,questions:[]});
  const {walk,project}=await scene(plan);
  const item=project.gameplay.find(o=>o.type==='collectible');
  const finish=project.gameplay.find(o=>o.type==='goal');
  expect(item.position[0]).toBeGreaterThan(1);
  expect(finish).toMatchObject({requireAll:true,requireCheckpoints:true});
  for(const run of proveCrossing(walk,project,plan.fork)) expect(run.items).toEqual([item.id]);
  finish.requireAll=false;
  expect(()=>proveCrossing(walk,project,plan.fork)).toThrow('mandatory pickup');
  finish.requireAll=true;
  item.position[0]=120;
  expect(()=>proveCrossing(walk,project,plan.fork)).toThrow(/Crystal/);
});

test('harvest · a bonus can be part of the stated total on either branch',async()=>{
  for(const idea of ['Wald mit zwei Wegen. Zwei Kristalle, einer davon optional. Ein Kontrollpunkt.',
    'A forest fork. Two crystals, one of them optional. One checkpoint.']) {
    const plan=parseBrief(idea);
    expect(plan.questions).toEqual([]);
    expect(plan.shapes).toEqual(['gem','gem']);
    expect(plan.bonus).toEqual([1]);
    const {project,walk}=await scene(plan);
    const items=project.gameplay.filter(o=>o.type==='collectible');
    expect(items).toHaveLength(2);
    const key=items.find(o=>!o.optional),bonus=items.find(o=>o.optional);
    expect(key.optional).toBeFalsy();
    expect(bonus.optional).toBe(true);
    expect(key.id).not.toEqual(bonus.id);
    const paths=proveCrossing(walk,project,plan.fork);
    expect(paths).toHaveLength(2);
    for(const path of paths) expect(path.items).toEqual([key.id]);
  }
});
