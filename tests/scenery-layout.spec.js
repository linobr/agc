import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Box3, BoxGeometry, Color, Mesh, Scene, Vector3 } from 'three';
import { createSceneryLayer } from '../src/scenery-layer.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { commandPlan, proposeGame } from '../src/game-prompt.js';
import { createEnemy, routeGap } from '../src/enemies.js';
import { detectLandmarks } from '../src/landmarks.js';
import { sceneryKinds, sceneryShapes } from '../src/prompt-plan.mjs';
import { makeScenery, placeScenery, sceneryHitsObject, sceneryHitsRoute, sceneryHitsScenery, scenerySupported } from '../src/scenery.js';
import { createStarterGame } from '../src/starter-game.js';
import { designMission, missions } from '../src/missions.js';
import { analyzeWalk } from '../src/walk.js';
import { roomFile } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const group = (kind, count = 1, placement = 'auto') => ({ kind, count, placement, scale: 1, color: null, parts: [] });
const gap = ([x,,z], [a,,b]) => Math.hypot(x-a,z-b);
function room(...floors) {
  const walk = analyzeWalk(scanEntries(...floors));
  walk.spawn = new Vector3(0,.04,0);
  return { walk, definitions: [], scenery: [] };
}

test('all built-ins produce independent, grounded low-poly meshes with the requested accent', () => {
  const state = room(floorMesh(12,12));
  for (const kind of sceneryKinds.filter(k => k !== 'custom')) {
    const [item] = placeScenery([{ ...group(kind), color: '#0088ff' }],state);
    const root = makeScenery(item), mesh = root.children[0];
    expect(root.isGroup).toBe(true);
    expect(root.children).toHaveLength(1);
    expect(new Box3().setFromObject(root).min.y,kind).toBeCloseTo(0,2);
    const { position, color, normal } = mesh.geometry.attributes;
    expect(position.count/3).toBeLessThan(700);
    expect([position,color,normal].every(attr => attr.array.every(Number.isFinite))).toBe(true);
    expect(Array.from({ length: color.count },(_,i) => new Color().fromBufferAttribute(color,i).getHexString()),kind).toContain('0088ff');
    const copy = makeScenery(item).children[0];
    expect(copy.geometry).not.toBe(mesh.geometry);
    expect(copy.material).not.toBe(mesh.material);
    expect(copy.material.map).toBeNull();
  }
});

test('custom primitives use full dimensions, ground-relative centres and one group transform', () => {
  for (const shape of sceneryShapes) {
    const parts = [{ shape, x: .3, y: .75, z: -.1, width: .8, height: 1.5, depth: .4, color: '#ff7040' }];
    const [item] = placeScenery([{ ...group('custom'), parts }], room(floorMesh()));
    expect(item.parts).toEqual(parts);
    expect(item.parts[0]).not.toBe(parts[0]);
    const root = makeScenery({ ...item, position: [2,1,3], scale: 2, yaw: Math.PI/2 });
    const box = new Box3().setFromObject(root);
    expect(box.getSize(new Vector3()).distanceTo(new Vector3(.8,3,1.6))).toBeLessThan(.0001);
    expect(box.getCenter(new Vector3()).distanceTo(new Vector3(1.8,2.5,2.4))).toBeLessThan(.0001);
  }
});

async function pineIsland() {
  const read = name => readFile(new URL('../public/examples/pine-island.'+name,import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(await read('glb')).buffer,'');
  const project = JSON.parse(await read('agc'));
  const entries = scanEntries(scene), walk = analyzeWalk(entries);
  walk.spawn = new Vector3(...project.walk.spawn);
  walk.landmarks = detectLandmarks(entries,walk);
  return { walk, definitions: project.gameplay, project };
}

test('Pine Island fits two trees and a bench beside the bridge and preserves a three-gem patrol route', async () => {
  const { walk, project } = await pineIsland();
  const text = 'Create a game with 3 gems and a patrol';
  const game = proposeGame(commandPlan(text),{ walk, definitions: project.gameplay },text);
  const original = structuredClone(game);
  for (const layout of [{ definitions: project.gameplay }, game]) {
    for (const placement of ['auto','bridge']) {
      const props = placeScenery([group('tree',2,placement),group('bench',1,placement)],{ walk,...layout });
      expect(props.map(p => p.kind)).toEqual(['tree','tree','bench']);
      expect(new Set(props.map(p => p.id)).size).toBe(3);
      for (const prop of props) {
        const [x,y,z] = prop.position;
        expect(walk.support(new Vector3(x,y+.04,z)).height).toBeCloseTo(y);
        if (placement === 'bridge') expect(gap(prop.position,walk.landmarks[0].point.toArray())).toBeLessThan(3.41);
        if (layout.route) expect(routeGap(x,z,layout.route)).toBeGreaterThan(1);
        for (const other of props) if (other !== prop) expect(gap(prop.position,other.position)).toBeGreaterThan(1.5);
        for (const object of layout.definitions) expect(gap(prop.position,object.position)).toBeGreaterThan(1);
      }
    }
  }
  expect(game).toEqual(original);
  expect(walk.spawn.toArray()).toEqual(project.walk.spawn);
});

test('placements honour sides and goal, and keep earlier props clear', () => {
  const state = room(floorMesh(16,16));
  const goal = { type: 'goal', enabled: true, position: [0,1,-5], size: [2,2,2] };
  state.definitions.push(goal);
  state.scenery = placeScenery([group('tree',2),group('bench')],state);
  const [left,right,nearGoal,start] = placeScenery([group('sign',1,'left'),group('barrel',1,'right'),
    group('lamp',1,'goal'),group('crate',1,'spawn')],state);
  expect(left.position[0]).toBeLessThan(0);
  expect(right.position[0]).toBeGreaterThan(0);
  expect(gap(nearGoal.position,goal.position)).toBeLessThan(3.41);
  expect(gap(start.position,state.walk.spawn.toArray())).toBeLessThan(3.41);
  for (const prop of [left,right,nearGoal,start]) for (const old of state.scenery)
    expect(gap(prop.position,old.position)).toBeGreaterThan(1.2);
  expect(state.scenery).toHaveLength(3);
});

test('eight props in a scanned room clear the wall that divides its continuous floor', async () => {
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(roomFile().buffer).buffer,'');
  const walk = analyzeWalk(scanEntries(scene));
  const items = placeScenery([group('tree',7),group('bench')],{ walk });
  expect(items).toHaveLength(8);
  for (const item of items) {
    const bounds = new Box3().setFromObject(makeScenery(item),true);
    expect(bounds.max.x).toBeLessThan(0);
    expect(bounds.min.y).toBeCloseTo(2);
  }
});

test('missing targets, separated floors and low ceilings fail without partial edits', () => {
  const state = room(floorMesh(),floorMesh(8,8,0,2.38,0));
  expect(() => placeScenery([group('lamp',1,'bridge')],state)).toThrow(/bridge/);
  expect(() => placeScenery([group('lamp',1,'goal')],state)).toThrow(/goal/);
  expect(() => placeScenery([group('rock'),group('tree')],state)).toThrow(/space/);
  expect(state.scenery).toEqual([]);
  const split = room(floorMesh(1.5,1.5),floorMesh(6,6,5,0,0));
  expect(() => placeScenery([group('bench',1,'right')],split)).toThrow(/space/);
  expect(() => placeScenery([group('bench')],{})).toThrow(/start/);
});

function expectClear(game, scenery) {
  expect(game?.route?.length).toBeGreaterThan(2);
  for (const prop of scenery) {
    expect(sceneryHitsRoute(prop,game.route),prop.kind).toBe(false);
    expect(game.definitions.filter(o => sceneryHitsObject(prop,o)),prop.kind).toEqual([]);
  }
}

test('a large car leaves space for a detour, a starter game and all three offline missions', async () => {
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(roomFile().buffer).buffer,'');
  const walk = analyzeWalk(scanEntries(scene));
  const scenery = placeScenery([{ ...group('car'), scale: 1.5 }],{ walk });
  const state = { walk, scenery, definitions: [] };
  const text = 'Create a game with two gems';
  expectClear(proposeGame(commandPlan(text),state,text),scenery);
  expectClear(createStarterGame(walk,2,null,scenery),scenery);
  for (const { plan } of missions) expectClear(designMission(plan,state),scenery);
  const blocked = [{ ...scenery[0],position: walk.spawn.toArray() }];
  expect(createStarterGame(walk,2,null,blocked)).toBeNull();
});

test('Pine Island keeps the route, four gems, return goal and two guards clear of six crates', async () => {
  const state = await pineIsland();
  const scenery = placeScenery([group('crate',6)], state);
  const text = 'Create a game with four gems and two guards';
  const game = proposeGame(commandPlan(text),{ ...state, scenery },text);
  expect(game.definitions).toHaveLength(7);
  expectClear(game,scenery);
});

test('Pine Island fits every distinct preset pair in both orders and suggests a smaller oversized house', async () => {
  const state = await pineIsland();
  const presets = sceneryKinds.filter(kind => kind !== 'custom');
  for (const first of presets) {
    for (const second of presets) {
      if (first === second) continue;
      const kinds = [first, second];
      const scenery = placeScenery(kinds.map(k => group(k)), state);
      expect(scenery.map(o => o.kind)).toEqual(kinds);
      for (const item of scenery) expect(scenerySupported(item, state.walk), kinds.join(' + ')).toBe(true);
    }
  }
  expect(() => placeScenery([{ ...group('house'), scale: 1.5 }],state)).toThrow(/Add a small house/);
  expect(placeScenery([{ ...group('house'), scale: .7 }],state)[0].scale).toBe(.7);
});

test('manual resize and rotation test the tent corners even with no player start', () => {
  const { walk } = room(floorMesh(2.2,2.2));
  walk.spawn = null;
  const tent = { ...group('tent'),position: [0,0,0],yaw: 0 };
  expect(scenerySupported(tent,walk)).toBe(true);
  expect(scenerySupported({ ...tent,yaw: Math.PI/4 },walk)).toBe(false);
  expect(scenerySupported({ ...tent,scale: 1.5 },walk)).toBe(false);
  expect(scenerySupported(tent,null)).toBe(false);
});

test('a patrol reserves its path, without blocking separate floors above or below', () => {
  const item = { ...group('crate'), position: [1.9,0,0] };
  const guard = { position: [0,.6,0], size: [.7,1.2,.7], behavior: 'guard', axis: 'x', radius: 1.5 };
  expect(sceneryHitsObject(item,guard)).toBe(false);
  expect(sceneryHitsObject(item,{ ...guard,behavior: 'patrol' })).toBe(true);
  expect(sceneryHitsRoute(item,[[0,0,0],[4,0,0]])).toBe(true);
  expect(sceneryHitsRoute(item,[[0,3,0],[4,3,0]])).toBe(false);
});

test('an elevated ledge cannot cut through the treetop or overhanging roof', () => {
  for (const [kind,x,z] of [['tree',.42,0],['house',1.36,1.14]]) {
    const { walk } = room(floorMesh(),floorMesh(.18,.18,x,2.1,z));
    const item = { ...group(kind),position: [0,0,0],yaw: 0 };
    expect(scenerySupported(item,walk),kind).toBe(false);
    expect(scenerySupported({ ...item,scale: .5 },walk),kind).toBe(true);
  }
});

test('changing a guard to a patrol cannot sweep through a prop or alter the existing guard', () => {
  const state = room(floorMesh());
  state.scenery = [{ ...group('crate'), position: [1.9,0,-2] }];
  state.definitions = [createEnemy([0,.6,-2],'guard')];
  const text = 'Make the guard patrol';
  expect(() => proposeGame(commandPlan(text),state,text)).toThrow(/patrol path/);
  expect(state.definitions[0].behavior).toBe('guard');
});

test('off-centre custom parts clear ledges and raised walls after rotation and scaling', () => {
  const beam = { ...group('custom'), position:[0,0,0], yaw:0, parts:[
    { shape:'box', x:0, y:1, z:0, width:.2, height:2, depth:.2, color:'#ffeedd' },
    { shape:'box', x:.8, y:2, z:0, width:1.6, height:.2, depth:.2, color:'#ee0000' },
  ] };
  const wall = new Mesh(new BoxGeometry(.1,.5,2));
  wall.position.set(1,2,0);
  for (const obstacle of [wall, floorMesh(.3,.3,1,2,0)]) {
    const { walk } = room(floorMesh(), obstacle);
    const before = walk.triangles.map(t => t.clone());
    expect(scenerySupported(beam,walk)).toBe(false);
    expect(scenerySupported({ ...beam, yaw:Math.PI/2 },walk)).toBe(true);
    expect(scenerySupported({ ...beam, scale:.5 },walk)).toBe(true);
    expect(walk.triangles.every((t,i) => t.equals(before[i]))).toBe(true);
  }
});

test('an invisible trigger and an upstairs goal do not reserve an entire room below them', () => {
  const state = room(floorMesh(),floorMesh(8,8,0,3,0));
  const trigger = { type:'trigger', enabled:true, size:[8,1,8], position:[0,.5,0] };
  const upper = { ...trigger, type:'goal', position:[0,3.5,0] };
  state.definitions = [trigger,upper];
  const [crate] = placeScenery([group('crate')],state);
  const stacked = { ...crate, position:[crate.position[0],3,crate.position[2]] };
  expect(sceneryHitsScenery(crate,stacked)).toBe(false);
  expect(sceneryHitsScenery(crate,{ ...crate })).toBe(true);
  expect(placeScenery([group('crate')],{ ...state, scenery:[stacked] })[0].position).toEqual(crate.position);
  expect(() => placeScenery([group('crate')],{ ...state, definitions:[{ ...trigger, type:'goal' }] })).toThrow(/space/);
});

test('the lower edge of a ramp can cross a prop even if the closest point is above it', () => {
  const crate = { ...group('crate'), position:[2,0,0] };
  const ramp = [[0,0,0],[4,2,0]];
  expect(sceneryHitsRoute(crate,ramp)).toBe(true);
  expect(sceneryHitsRoute(crate,ramp.toReversed())).toBe(true);
  expect(sceneryHitsRoute({ ...crate, position:[3,0,0] },ramp)).toBe(false);
});

test('editing a prop retains its neighbours and reopening never reuses stale geometry by ID', () => {
  const disposed = [];
  const layer = createSceneryLayer(new Scene(), node => disposed.push(node));
  const tree = { ...group('tree'), id:'a', position:[0,0,0], yaw:0 };
  const rock = { ...group('rock'), id:'b', position:[2,0,0], yaw:0 };
  layer.load([tree, rock]);
  const first = layer.rootFor('a'), second = layer.rootFor('b');
  layer.load([rock, {...tree,yaw:1}]);
  expect(layer.rootFor('b')).toBe(second);
  expect(layer.rootFor('a').rotation.y).toBe(1);
  expect(disposed).toEqual([first]);
  const edited = layer.rootFor('a');
  layer.load([{...tree,kind:'car'}]);
  expect(layer.rootFor('a').name).toBe('car');
  expect(layer.rootFor('b')).toBeUndefined();
  expect(disposed).toEqual([first,second,edited]);
  layer.load([]);
  expect(disposed).toHaveLength(4);
});
