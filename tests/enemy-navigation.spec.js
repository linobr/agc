import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { createEnemy } from '../src/enemies.js';
import { GameSession } from '../src/gameplay.js';
import { analyzeWalk } from '../src/walk.js';
import { portalBuild } from '../src/portal-build.js';
import { planWalkBuild } from '../src/walk-build.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const dt = 1 / 120;
const farAway = new Vector3(40, 0, 0);

function room(depth, segments = 1) {
  const wall = new Mesh(new BoxGeometry(.08, 3, depth));
  wall.position.set(0, 1.5, 0);
  const walk = analyzeWalk(scanEntries(floorMesh(8, 8, 0, 0, 0, segments, segments), wall));
  walk.spawn = new Vector3(-3, .04, 0);
  return walk;
}

// After contact, move the player out of range. Observe the actual session's
// positions at physics rate, including any discontinuous portal crossings.
function roundTrip(walk, home, target) {
  const enemy = createEnemy(home, 'chase', 3, 20);
  const game = new GameSession([enemy]);
  const { position } = game.enemies.get(enemy.id);
  let caught = false, minWallDistance = Infinity, maxSide = 0;
  const crossings = [];
  for (let i = 0; i < 15 / dt; i++) {
    const old = position.clone();
    if (game.tick(caught ? farAway : target, dt, walk) === 'caught') caught = true;
    const stride = Math.hypot(old.x - position.x, old.z - position.z);
    if (stride > enemy.speed * dt + 1e-6) crossings.push([old, position.clone()]);
    maxSide = Math.max(maxSide, Math.abs(position.z));
    if (Math.abs(position.z) <= 1) minWallDistance = Math.min(minWallDistance, Math.abs(position.x));
    if (caught && Math.hypot(position.x - home[0], position.z - home[2]) < .01) break;
  }
  expect(caught).toBe(true);
  expect(position.distanceTo(new Vector3(...home))).toBeLessThan(.02);
  expect(game.definitions[0]).toEqual(enemy);
  game.restart();
  expect(game.enemies.get(enemy.id).position.toArray()).toEqual(home);
  return { crossings, maxSide, minWallDistance };
}

test('a blocked chaser detours around a wall and returns home at its configured speed', () => {
  const trip = roundTrip(room(2), [-2, .6, 0], new Vector3(2, 0, 0));
  expect(trip.crossings).toEqual([]);
  expect(trip.maxSide).toBeGreaterThan(1.35);
  expect(trip.minWallDistance).toBeGreaterThanOrEqual(.39 - 1e-6);
});

test('a sealed wall has a bounded search, then a moving player can restart pursuit', () => {
  const walk = room(8, 72);
  const enemy = createEnemy([-1, .6, 0], 'chase', 3, 5);
  const game = new GameSession([enemy]);
  const { position } = game.enemies.get(enemy.id);
  const support = walk.support;
  let calls = 0, peak = 0, maxX = -Infinity;
  walk.support = (...args) => { calls++; return support(...args); };
  const behind = new Vector3(1, 0, 0);
  for (let i = 0; i < 12 / dt; i++) {
    const before = calls;
    game.tick(behind, dt, walk);
    peak = Math.max(peak, calls - before);
    maxX = Math.max(maxX, position.x);
  }
  expect(maxX).toBeLessThan(-.35);
  expect(peak).toBeLessThanOrEqual(2);
  expect(calls).toBeLessThan(1000);
  const stopped = calls;
  game.tick(behind, 1, walk);
  expect(calls).toBe(stopped);
  const reachable = new Vector3(-2, 0, 1);
  let caught = false;
  for (let i = 0; i < 2 / dt; i++) if (game.tick(reachable, dt, walk) === 'caught') caught = true;
  expect(caught).toBe(true);
});

test('leaving the chase radius during a search cancels it and returns the chaser home', () => {
  const walk = room(6);
  const enemy = createEnemy([-1, .6, 0], 'chase', 2, 3);
  const game = new GameSession([enemy]);
  game.tick(new Vector3(1, 0, 0), .4, walk);
  expect(game.enemies.get(enemy.id).position.x).toBeGreaterThan(-.8);
  game.tick(farAway, 1, walk);
  expect(game.enemies.get(enemy.id).position.x).toBeCloseTo(-1);
  expect(game.enemies.get(enemy.id).position.z).toBeCloseTo(0);
});

function island(build) {
  const entries = scanEntries(floorMesh(6, 6)), walkSettings = { spawnMode: 'manual' };
  const walk = analyzeWalk(entries, walkSettings);
  walk.spawn = new Vector3(0, .04, 0);
  const plan = build({ kind: 'island', direction: 'front' }, { entries, walk, walkSettings });
  plan.checkedWalk.bridgePath = plan.waypoints;
  return plan.checkedWalk;
}

test('a chaser crosses a generated bridge and takes only a verified room portal both ways', () => {
  for (const build of [planWalkBuild, portalBuild]) {
    const walk = island(build);
    // An off-centre goal forces a detour around the deck rails.
    const target = new Vector3(...walk.bridgePath.at(-1)).setX(-.8);
    const { crossings } = roundTrip(walk, [.8, .6, 0], target);
    if (build === planWalkBuild) {
      expect(crossings).toHaveLength(0);
      continue;
    }
    expect(crossings).toHaveLength(2);
    const [room, outside] = walk.portals[0].map(p => p.clone().setY(p.y + .605));
    for (const [i, expected] of [[0, [room, outside]], [1, [outside, room]]])
      for (const end of [0, 1]) expect(crossings[i][end].distanceTo(expected[end])).toBeLessThan(.02);
  }
});

test('stale portal waypoints and an obstructed exit cannot move a chaser across a gap', () => {
  for (const stale of [true, false]) {
    const walk = island(portalBuild);
    const outside = walk.portals[0][1];
    if (stale) walk.bridgePath[1][0] += .5;
    else {
      // Simulate a newly invalid exit underneath the wider sentry.
      const support = walk.support;
      walk.support = (p, ...args) => p.distanceTo(outside) < .3 ? null : support(p, ...args);
    }
    const enemy = createEnemy([0, .6, 0], 'chase', 4, 20);
    const game = new GameSession([enemy]);
    game.tick(new Vector3(...walk.bridgePath.at(-1)), 8, walk);
    expect(game.enemies.get(enemy.id).position.z).toBeGreaterThanOrEqual(-3);
  }
});
