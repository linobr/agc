import { expect, test } from '@playwright/test';
import { Group, Mesh, PlaneGeometry, Vector3 } from 'three';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { scanAction } from '../src/scan-actions.js';
import { GameSession } from '../src/gameplay.js';

function room(height, table=false, width=12) {
  const root = new Group();
  function plane(width,y,flip=false) {
    const mesh=new Mesh(new PlaneGeometry(width,width));
    mesh.rotation.x=flip ? Math.PI/2 : -Math.PI/2;
    mesh.position.y=y;
    root.add(mesh);
  }
  plane(width,0);
  if(height) plane(width,height,true);
  if(table) plane(1,.75);
  const walk=analyzeWalk([{kind:'model',root}]);
  walk.spawn=new Vector3(0,.04,width/3);
  expect(walk.validateSpawn(walk.spawn).valid).toBe(true);
  return {walk,definitions:[],scenery:[]};
}

function play(state, change, reaction) {
  const spawn = new Vector3().fromArray(change.spawnChange.spawn);
  const walk = {...state.walk,spawn};
  expect(walk.validateSpawn(spawn).valid).toBe(true);
  const player = new WalkPlayer(walk,change.definitions);
  const game = new GameSession(change.definitions,()=>0);
  const pad = change.definitions[0];
  const heading = new Vector3().fromArray(pad.position).sub(spawn).setY(0).normalize();
  let picked;
  // Begin walking on the first tick, as when holding a key while Game Test opens.
  for (let step=0;step<700 && !game.won;step++) {
    const sign = picked!==undefined && step>=picked+reaction ? -1 : 1;
    player.step(1/120,heading.x*sign,heading.z*sign);
    game.tick(player.position,1/120,walk,player.grounded);
    if (picked===undefined && game.collected.size) {
      expect(player.grounded).toBe(false);
      expect(player.launchVersion).toBe(1);
      picked=step;
    }
  }
  expect(game.won).toBe(true);
  expect(player.launchVersion).toBe(1);
  expect(player.respawnVersion).toBe(1);
}

test('a room keeps its star above head height and below the ceiling, open air keeps a tall jump',()=>{
  for (const height of [2.4,2.76,undefined]) {
    const state=room(height), original=state.walk.spawn.clone();
    const change=scanAction(state,{point:new Vector3(),label:'Spinner'},'challenge');
    expect(state.walk.spawn).toEqual(original);
    expect(state.definitions).toEqual([]);
    const star=change.definitions[1];
    expect(star.position[1]-star.size[1]/2).toBeGreaterThan(1.8);
    if (height) expect(star.position[1]+star.size[1]/2).toBeLessThan(height);
    else expect(star.position[1]).toBeCloseTo(3.65);
    for (const reaction of [0,36]) play(state,change,reaction);
  }
});

test('a blocked first choice beside a tabletop item falls back to a playable nearby site',()=>{
  const state=room(2.76,true);
  // The nearest available floor sample at z=.8 overlaps the decoration.
  state.scenery.push({kind:'flower',scale:.5,position:[0,0,1]});
  const change=scanAction(state,{point:new Vector3(0,.75,0),label:'Spinner'},'challenge');
  const [x,y,z]=change.definitions[0].position;
  expect(Math.hypot(x,z)).toBeLessThanOrEqual(1.151);
  expect(z).toBeLessThan(.8);
  expect(y).toBeCloseTo(.12);
  expect(change.summary).toContain('Trigger moved');
  play(state,change,20);
});

test('no challenge is offered with too little headroom or no safe start',()=>{
  for (const state of [room(2.24),room(2.76,false,2)]) {
    const original=state.walk.spawn.clone();
    expect(()=>scanAction(state,{point:new Vector3(),label:'Spinner'},'challenge')).toThrow(/No clear jump/);
    expect(state.walk.spawn).toEqual(original);
    expect(state.definitions).toEqual([]);
  }
});

test('a high door marker chooses ground on the visible side and respects intervening walls',()=>{
  const state=room(2.76);
  const pick={label:'Door',point:new Vector3(0,1.7,0),normal:new Vector3(0,0,1)};
  const change=scanAction(state,pick,'checkpoint');
  const [x,y,z]=change.definitions[0].position;
  expect(z).toBeGreaterThan(0);
  expect(y).toBeLessThan(1);
  expect(Math.hypot(x,z)).toBeLessThan(.46);
  expect(change.summary).toContain('Trigger moved');
  state.walk.cameraClearance=()=>0;
  expect(()=>scanAction(state,pick,'checkpoint')).toThrow(/No clear standing/);
});
