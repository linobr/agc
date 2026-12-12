import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { GameSession, simpleGameHint } from '../src/gameplay.js';
import { createStarterGame } from '../src/starter-game.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function wall(x, z) {
  const mesh = new Mesh(new BoxGeometry(x ? 0.1 : 8, 3, z ? 0.1 : 8));
  mesh.position.set(x, 1.5, z);
  return mesh;
}

function room(...obstacles) {
  const walk = analyzeWalk(scanEntries(floorMesh(), ...obstacles));
  walk.spawn = new Vector3(0, 0.04, 0);
  return walk;
}

test('a starter game is editable gameplay that can be won by following the hint', () => {
  const walk = room();
  const before = walk.spawn.clone();
  const { definitions, hint } = createStarterGame(walk);
  expect(walk.spawn).toEqual(before);
  expect(hint).toMatch(/W .* S /);
  expect(definitions).toHaveLength(2);
  expect(definitions[0]).toMatchObject({ type: 'collectible', enabled: true });
  expect(definitions[1]).toMatchObject({ type: 'goal', requireAll: true, enabled: true });
  const game = new GameSession(definitions);
  const player = new WalkPlayer(walk);
  const hold = z => {
    for (let i = 0; i < 95; i++) {
      player.step(1 / 120, 0, z);
      game.tick(player.position);
    }
  };
  hold(0);
  expect(game.collected.size).toBe(0);
  hold(-1);
  expect(game.collected.size).toBe(1);
  expect(simpleGameHint(game, player.position)).toContain('Press S');
  expect(simpleGameHint(game, {x:0, z:3})).toContain('Press W');
  expect(game.won).toBe(false);
  hold(1);
  expect(game.won).toBe(true);
});

test('the starter route respects walls between supported floor positions', () => {
  const walls = [wall(0, -1), wall(1, 0), wall(-1, 0), wall(0, 1)];
  expect(createStarterGame(room(...walls.slice(0, 1))).hint).toMatch(/D .* A /);
  expect(createStarterGame(room(...walls.slice(0, 2))).hint).toMatch(/A .* D /);
  expect(createStarterGame(room(...walls.slice(0, 3))).hint).toMatch(/S .* W /);
  expect(createStarterGame(room(...walls))).toBeNull();
});

test('no starter route for missing walk data, invalid spawns or isolated floor patches', () => {
  expect(createStarterGame()).toBeNull();
  expect(createStarterGame({ spawn: null })).toBeNull();
  const walk = room();
  walk.spawn.x = 20;
  expect(createStarterGame(walk)).toBeNull();
  const islands = analyzeWalk(scanEntries(floorMesh(1.5, 1.5), floorMesh(1.5, 1.5, 0, 0, -2.25)));
  islands.spawn = new Vector3(0, 0.04, 0);
  expect(islands.validateSpawn(islands.spawn).valid).toBe(true);
  expect(createStarterGame(islands)).toBeNull();
});

test('a side path connecting two platforms does not make a gap safe to cross', () => {
  const walk = analyzeWalk(scanEntries(
    floorMesh(3, 1.5, 0, 0, -0.25, 3),
    floorMesh(3, 1.5, 0, 0, -1.85, 3),
    floorMesh(1, 0.1, 1, 0, -1.05),
  ));
  walk.spawn = new Vector3(0, 0.04, 0);
  expect(walk.regions).toHaveLength(1);
  expect(walk.validateSpawn(new Vector3(0, 0.04, -2.25)).valid).toBe(true);
  expect(createStarterGame(walk)).toBeNull();
});

test('an overhead ceiling does not hide the route on the floor below it', () => {
  const ceiling = floorMesh(8, 8, 0, 2.21);
  ceiling.rotation.x = Math.PI / 2;
  const starter = createStarterGame(room(ceiling));
  expect(starter.definitions[0].position[1]).toBeCloseTo(0.74);
});
