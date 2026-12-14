import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { planWalkBuild } from '../src/walk-build.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function primitive({ position, scale }) {
  const root = new Mesh(new BoxGeometry());
  root.position.fromArray(position);
  root.scale.fromArray(scale);
  return { root, kind: 'primitive' };
}

function scene(entries, spawn) {
  const walk = analyzeWalk(entries);
  if (spawn) walk.spawn = new Vector3(...spawn);
  return { entries, walk };
}

async function pineIsland() {
  const file = await readFile(new URL('../public/examples/pine-island.glb', import.meta.url));
  const project = JSON.parse(await readFile(new URL('../public/examples/pine-island.agc', import.meta.url), 'utf8'));
  const model = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  const box = primitive({ position: [0, .5, 0], scale: [1, 1, 1] });
  return { ...scene([{ root: model.scene, kind: 'model' }, box], project.walk.spawn), definitions: project.gameplay };
}

test('a bridge touches Pine Island and a new island, with a complete trip on foot in both directions', async () => {
  const state = await pineIsland();
  const start = state.walk.spawn.clone();
  const plan = planWalkBuild({ kind: 'island' }, state);
  expect(state.entries).toHaveLength(2);
  expect(state.walk.spawn.equals(start)).toBe(true);
  expect(plan.startKey).toBe('S');
  const [deck, island] = plan.parts;
  expect(deck.position[2] - deck.scale[2] / 2).toBeLessThan(6.15);
  expect(deck.position[2] + deck.scale[2] / 2).toBeCloseTo(island.position[2] - island.scale[2] / 2, 6);
  expect(deck.position[1] + deck.scale[1] / 2).toBeCloseTo(island.position[1] + island.scale[1] / 2, 6);
  const result = analyzeWalk(state.entries.concat(plan.parts.map(primitive)));
  result.spawn = start;
  const player = new WalkPlayer(result);
  for (let i = 0; i < 50; i++) player.step(1 / 120);
  for (let i = 0; i < 500; i++) player.step(1 / 120, 0, 1);
  expect(Math.abs(player.position.z - island.position[2])).toBeLessThan(.8);
  expect(player.position.y).toBeCloseTo(2, 2);
  for (let i = 0; i < 500; i++) player.step(1 / 120, 0, -1);
  expect(player.position.distanceTo(start)).toBeLessThan(.2);
  expect(player.respawnVersion).toBe(1);
});

test('occupied edges get another approach and placed props stay intact', async () => {
  const state = await pineIsland();
  state.scenery = [{ kind: 'tree', scale: 1, position: [0, 2, 5.5] }];
  const before = structuredClone(state.scenery);
  const next = planWalkBuild({ kind: 'island' }, state);
  expect(next.direction).toBe('front');
  expect(state.scenery).toEqual(before);
  state.walk.spawn = state.walk.autoSpawn.clone();
  expect(planWalkBuild({ kind: 'platform' }, state).parts.length).toBeGreaterThanOrEqual(2);
});

test('an offset path reaches both sides of an island with angled shores', async () => {
  const state = await pineIsland();
  for (const direction of ['left', 'right']) {
    const plan = planWalkBuild({ kind: 'platform', direction }, state);
    expect(plan.direction).toBe(direction);
    expect(plan.summary).toContain(direction === 'left' ? 'then A' : 'then D');
  }
});

test('real opposing banks take precedence over a new landing, even off the default axis', () => {
  const state = scene(scanEntries(floorMesh(8, 8, 17, 5, -18), floorMesh(6, 6, 30, 5, -18)), [17, 5.04, -18]);
  for (const existing of [true, false]) {
    const plan = planWalkBuild({ kind: 'bridge', existing }, state);
    expect(plan.startKey).toBe('D');
    expect(plan.summary).toContain('existing banks');
    const [deck] = plan.parts;
    expect(deck.position[0] - deck.scale[0] / 2).toBeLessThan(21);
    expect(deck.position[0] + deck.scale[0] / 2).toBeGreaterThan(27);
    expect(plan.parts.some(p => p.name === 'Platform')).toBe(false);
  }
  expect(() => planWalkBuild({ kind: 'bridge', existing: true, direction: 'left' }, state)).toThrow(/level banks/);
});

test('directions follow the map, piers terminate freely and platforms have a solid landing', () => {
  const state = scene(scanEntries(floorMesh()));
  for (const [direction, key] of Object.entries({ left: 'A', back: 'S', right: 'D', front: 'W' })) {
    const plan = planWalkBuild({ kind: 'platform', direction }, state);
    expect(plan.startKey).toBe(key);
    expect(plan.parts[1].name).toBe('Platform');
  }
  const pier = planWalkBuild({ kind: 'pier' }, state);
  expect(pier.parts[0].name).toBe('Pier deck');
  expect(pier.parts.some(part => part.name === 'Platform')).toBe(false);
  expect(planWalkBuild({ kind: 'bridge' }, state).summary).toContain('new platform');
});

test('a wall, a patrol route and a closed room cannot be bridged through', () => {
  const floor = floorMesh();
  const walls = [[0, 4, 8, .05], [0, -4, 8, .05], [4, 0, .05, 8], [-4, 0, .05, 8]]
    .map(([x, z, w, d]) => primitive({ position: [x, 1, z], scale: [w, 2, d] }));
  const state = scene(scanEntries(floor), [0, .04, 0]);
  state.definitions = [{ behavior: 'patrol', axis: 'x', radius: 5, position: [4, .5, 7], size: [.6, 1, .6] }];
  const request = { kind: 'island', direction: 'back' };
  // Offset a bridge around the patrol if possible. If the patrol covers
  // the entire south bank, do not silently build on another side.
  const rerouted = planWalkBuild(request, state);
  expect(rerouted.direction).toBe('back');
  expect(rerouted.parts[0].position[0]).toBeLessThan(-2);
  state.definitions[0].radius = 9;
  expect(() => planWalkBuild(request, state)).toThrow(/open, reachable/);
  const closed = scene([...state.entries, ...walls], [0, .04, 0]);
  expect(() => planWalkBuild({ kind: 'pier' }, closed)).toThrow(/open, reachable/);
  const blocked = scene([...state.entries, primitive({ position: [0, .4, 8], scale: [6, 2, .02] })], [0, .04, 0]);
  expect(() => planWalkBuild(request, blocked)).toThrow(/open, reachable/);
});

test('invalid directions, absent starts and exhausted scene budgets do not produce partial builds', () => {
  const state = scene(scanEntries(floorMesh()));
  expect(() => planWalkBuild({ kind: 'island', direction: '__proto__' }, state)).toThrow(/direction/);
  expect(() => planWalkBuild({ kind: 'island' }, { ...state, walk: null })).toThrow(/valid player start/);
  expect(() => planWalkBuild({ kind: 'island' }, { ...state, entries: Array(499) })).toThrow(/No room/);
});

test('a dense off-centre map checks nearby banks before a long approach exhausts the budget', () => {
  const state = scene(scanEntries(floorMesh(14.257, 23.813, 521.228, 1.2, -311.75, 150, 150)));
  const plan = planWalkBuild({ kind: 'island' }, state);
  expect(plan.parts.map(part => part.name)).toContain('Island meadow');
});

test('a narrow exit beyond an offset doorway requires two actual turns in both directions', () => {
  const wall = (x, z, w, d) => primitive({ position: [x, 1.1, z], scale: [w, 2.2, d] });
  const entries = [
    ...scanEntries(floorMesh(6, 6, 0, 0, 2)),
    wall(0, -1, 6, .2), wall(0, 5, 6, .2), wall(-3, 2, .2, 6),
    wall(3, 1.05, .2, 4.1), wall(3, 4.7, .2, .6),
    wall(-2.75, 1.6, .5, .2), wall(.75, 1.6, 4.5, .2),
  ];
  const state = scene(entries, [0, .04, 0]);
  const plan = planWalkBuild({ kind: 'island' }, state);
  expect(plan.startKey).toBe('A');
  expect(plan.direction).toBe('right');
  expect(plan.waypoints).toHaveLength(4);
  expect(plan.parts[0].scale[2]).toBeLessThan(1.3);
  expect(plan.checkedWalk.validateSpawn(state.walk.spawn).valid).toBe(true);
  const player = new WalkPlayer(plan.checkedWalk);
  for (let i = 0; i < 60; i++) player.step(1 / 120);
  for (const [x, z, steps] of [[-1, 0, 80], [0, 1, 150], [1, 0, 575]]) {
    for (let i = 0; i < steps; i++) player.step(1 / 120, x, z);
  }
  expect(player.position.x).toBeGreaterThan(12);
  expect(player.grounded).toBe(true);
  for (const [x, z, steps] of [[-1, 0, 575], [0, -1, 150], [1, 0, 80]]) {
    for (let i = 0; i < steps; i++) player.step(1 / 120, x, z);
  }
  expect(player.position.distanceTo(state.walk.spawn)).toBeLessThan(.1);
  expect(player.respawnVersion).toBe(1);
  const closed = scene([...entries, wall(3, 3.75, .2, 1.3)], [0, .04, 0]);
  expect(() => planWalkBuild({ kind: 'island' }, closed)).toThrow();
});
