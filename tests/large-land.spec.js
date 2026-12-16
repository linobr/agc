import { test, expect } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { design, frame, planWalkBuild } from '../src/walk-build.js';
import { portalBuild } from '../src/portal-build.js';
import { placeOnLanding } from '../src/landing-scenery.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const request = { kind: 'island', large: true, direction: 'back' };

function scene(...meshes) {
  const entries = scanEntries(...meshes);
  return { entries, walk: analyzeWalk(entries), walkSettings: { spawnMode: 'auto' } };
}

function walkBothWays(plan) {
  const { checkedWalk, forward, portal } = plan;
  const player = new WalkPlayer(checkedWalk);
  const meadow = plan.parts.find(p => p.name === 'Island meadow');
  const position = new Vector3(...meadow.position);
  position.y += meadow.scale[1] / 2;
  for (const [destination, sign, crossings] of [[position, 1, 1], [checkedWalk.spawn, -1, 2]]) {
    for (let i = 0; i < 1200 && destination.distanceTo(player.position) > .1; i++)
      player.step(1 / 120, sign * forward.x, sign * forward.z);
    expect(player.position.distanceTo(destination)).toBeLessThan(.1);
    expect(player.grounded).toBe(true);
    expect(player.respawnVersion).toBe(1);
    expect(player.portalVersion).toBe(portal ? crossings : 0);
  }
}

test('a large island preserves the automatic start of a smaller scan on every side', () => {
  const state = scene(floorMesh(3, 3));
  const spawn = state.walk.spawn.clone();
  for (const [direction, key] of Object.entries({ left: 'A', right: 'D', front: 'W', back: 'S' })) {
    const plan = planWalkBuild({ ...request, direction }, state);
    expect(plan.startKey).toBe(key);
    expect(plan.summary).toContain('12 × 12 m');
    expect(plan.checkedWalk.autoSpawn).toEqual(spawn);
    const [deck, meadow] = plan.parts;
    expect(meadow.scale).toEqual([12, .18, 12]);
    const axis = plan.forward.x ? 0 : 2;
    expect(Math.abs(meadow.position[axis] - deck.position[axis])).toBeCloseTo(deck.scale[axis] / 2 + 6, 6);
    walkBothWays(plan);
  }
  expect(state.walk.spawn).toEqual(spawn);
  expect(state.entries).toHaveLength(1);
});

test('the meadow clears a lower floor beyond the shore, including on a mirrored axis', () => {
  for (const sign of [1, -1]) {
    const state = scene(floorMesh(4, 4, 8, 0, 0), floorMesh(1, 2, 8 + 10 * sign, -5, 0));
    const plan = planWalkBuild({ ...request, direction: sign === 1 ? 'right' : 'left' }, state);
    const [deck, meadow] = plan.parts;
    expect((meadow.position[0] - 8) * sign - 6).toBeGreaterThan(10.5);
    expect(deck.scale[0]).toBeGreaterThan(8.5);
    walkBothWays(plan);
  }
});

test('reserved space on the outer lawn rules out a direction even when the deck is clear', () => {
  const state = scene(floorMesh(3, 3));
  state.scenery = [{ kind: 'tree', scale: 1, position: [4.4, 0, 15] }];
  expect(() => planWalkBuild(request, state)).toThrow(/No open/);
  const alternate = planWalkBuild({ ...request, direction: 'auto' }, state);
  expect(alternate.direction).not.toBe('back');
  expect(state.scenery[0].position).toEqual([4.4, 0, 15]);
});

test('requested models have a level lawn, and functional parts fit even with only two free slots', () => {
  const state = scene(floorMesh(3, 3));
  state.groups = [{ kind: 'asset', assetId: 'kenney-nature-kit-tree-default-v1', count: 4,
    placement: 'auto', color: null, scale: 1, parts: [] }];
  const plan = planWalkBuild(request, state);
  expect(plan.parts.some(p => ['Trunk', 'Boulder', 'Grassy rise'].includes(p.name))).toBe(false);
  const trees = placeOnLanding(state.groups, plan);
  expect(trees).toHaveLength(4);
  for (const tree of trees) expect(tree.position[1]).toBeCloseTo(-.001, 5);
  const path = frame(state.walk.spawn, 'back', 0);
  for (const slots of [2, 4, 18, 26, 46]) {
    const limited = design(path, { near: 2, y: 0, overlap: .1 }, 'island', slots, false, true);
    expect(limited.parts.length).toBeLessThanOrEqual(slots);
    expect(limited.parts.slice(0, 2).map(p => p.name)).toEqual(['Bridge deck', 'Island meadow']);
    expect(limited.parts[1].scale[0]).toBe(12);
  }
});

test('a narrow closed room fits a portal one metre away and checks the full outside island', () => {
  const wall = (x, z, width, depth) => {
    const mesh = new Mesh(new BoxGeometry(width, 2, depth));
    mesh.position.set(x, 1, z);
    return mesh;
  };
  const state = scene(floorMesh(3.3, 3.3), wall(0, 1.65, 3.3, .08), wall(0, -1.65, 3.3, .08),
    wall(-1.65, 0, .08, 3.3), wall(1.65, 0, .08, 3.3));
  state.walkSettings.spawnMode = 'manual';
  state.walk.spawn = new Vector3(0, .04, 0);
  expect(() => planWalkBuild(request, state)).toThrow(/No open/);
  const plan = portalBuild(request, state);
  expect(plan.summary).toContain('12 × 12 m');
  expect(plan.parts.find(p => p.name === 'Portal · Room').position[2]).toBe(1);
  expect(plan.parts[1].scale).toEqual([12, .18, 12]);
  walkBothWays(plan);
  state.scenery = [{ kind: 'tree', scale: 1, position: [5.7, 0, plan.parts[1].position[2]] }];
  expect(portalBuild(request, state)).toBeUndefined();
});
