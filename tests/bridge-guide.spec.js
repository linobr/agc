import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { bridgeGuide } from '../src/bridge-guide.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function course() {
  const wall = new Mesh(new BoxGeometry(2, 2, .2));
  wall.position.set(0, 1, 1.5);
  const walk = analyzeWalk(scanEntries(floorMesh(12, 12), wall));
  walk.spawn = new Vector3(0, .04, 0);
  return walk;
}

function follow(player, next) {
  const turns = [];
  for (let tick = 0; tick < 2000; tick++) {
    const input = next(player);
    if (!input) return turns;
    const { x, z } = input;
    const direction = x ? (x > 0 ? 'D' : 'A') : z ? (z > 0 ? 'S' : 'W') : null;
    if (direction && turns.at(-1) !== direction) turns.push(direction);
    player.step(1 / 120, x, z);
  }
  throw new Error('Guide did not terminate.');
}

test('the guide walks around a wall and back using the physical controller', () => {
  const player = new WalkPlayer(course());
  // The second turn records a small lateral drift at a doorway. It must
  // not be mistaken for a diagonal move or change the return approach.
  const path = [[0, 0, 0], [-2, 0, 0], [-2.08, 0, 3.75], [3, 0, 3.75]];
  const original = structuredClone(path);
  const out = bridgeGuide(path);
  expect(follow(player, out)).toEqual(['A', 'S', 'D']);
  expect(out(player)).toBeNull();
  expect(player.position.distanceTo(new Vector3(...path.at(-1)))).toBeLessThan(.03);
  expect(follow(player, bridgeGuide(path, true))).toEqual(['A', 'W', 'D']);
  expect(player.position.length()).toBeLessThan(.03);
  expect(player.grounded).toBe(true);
  expect(player.respawnVersion).toBe(1);
  expect(path).toEqual(original);
});

test('blockages, failed landings and stale routes stop without repositioning the player', () => {
  const player = new WalkPlayer(course());
  const blocked = [[0, 0, 0], [0, 0, 3]];
  expect(() => follow(player, bridgeGuide(blocked, true))).toThrow(/left the path/);
  expect(() => follow(player, bridgeGuide(blocked))).toThrow(/blocked/);
  expect(player.position.z).toBeLessThan(1.5);
  expect(player.respawnVersion).toBe(1);
  expect(() => bridgeGuide([[0, 0, 0]])).toThrow(/walkable/);
  expect(() => bridgeGuide([[0, 0, 0], [NaN, 0, 3]])).toThrow(/walkable/);
  const falling = new WalkPlayer(course());
  expect(() => follow(falling, bridgeGuide([[0, 0, 0], [0, 0, -8]]))).toThrow(/blocked/);
});

test('portals, launch pads and player resets cannot complete a walk on foot', () => {
  const path = [[0, 0, 0], [3, 0, 0]];
  const walk = course();
  walk.portals = [[new Vector3(1, 0, 0), new Vector3(3, 0, 0)]];
  const teleported = new WalkPlayer(walk);
  expect(() => follow(teleported, bridgeGuide(path))).toThrow(/left the path/);
  expect(teleported.portalVersion).toBe(1);
  const launched = new WalkPlayer(course(), [
    { id: 'pad', type: 'launchpad', enabled: true, position: [1, .1, 0], size: [1, .2, 1] },
  ]);
  expect(() => follow(launched, bridgeGuide(path))).toThrow(/left the path/);
  expect(launched.launchVersion).toBe(1);
  const guide = bridgeGuide(path);
  const reset = new WalkPlayer(course());
  expect(guide(reset)).toEqual({ x: 0, z: 0 });
  reset.respawn();
  expect(() => guide(reset)).toThrow(/left the path/);
});
