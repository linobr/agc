import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { GameSession, simpleGameHint } from '../src/gameplay.js';
import { createStarterGame, matchesRoute, routeHint } from '../src/starter-game.js';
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

const inputs = { W: [0, -1], A: [-1, 0], S: [0, 1], D: [1, 0] };
function playHints(walk, { definitions, route }, interval) {
  const player = new WalkPlayer(walk);
  const game = new GameSession(definitions);
  let keys = '';
  for (let i = 0; i < 1500 && !game.won; i++) {
    if (i % interval === 0) {
      const hint = routeHint(route, game, player.position);
      const key = hint.match(/^Press ([WASD]) /)?.[1];
      if (!key) throw new Error(`Missing direction at ${player.position.toArray()}: ${hint}`);
      if (key !== keys.at(-1)) keys += key;
    }
    player.step(1 / 120, ...inputs[keys.at(-1)]);
    game.tick(player.position);
  }
  expect(game.collected.size).toBe(game.total);
  expect(game.won).toBe(true);
  expect(routeHint(route, game, player.position)).toBe('');
  game.restart();
  expect(routeHint(route, game, walk.spawn)).toContain(`Press ${keys[0]}`);
  return keys;
}

test('a corner routes the player along a supported corridor both ways', () => {
  // A direct line from start to gem would pass over empty space.
  const walk = analyzeWalk(scanEntries(
    floorMesh(1.5, 1.5), floorMesh(1.5, 1.5, 0, 0, -1.5),
    floorMesh(1.5, 1.5, 1.5, 0, -1.5), floorMesh(1.5, 1.5, 3, 0, -1.5),
  ));
  walk.spawn = new Vector3(0, 0.04, 0);
  const game = createStarterGame(walk);
  expect(game.route.map(([x, , z]) => [x, z])).toEqual([
    [0, 0], [0, -1.5], [2.25, -1.5], [0, -1.5], [0, 0],
  ]);
  expect(matchesRoute(game.route, walk.spawn, game.definitions)).toBe(true);
  expect(playHints(walk, game, 12)).toBe('WDAS');
  expect(createStarterGame(walk, 5)).toBeNull();
});

test('one to five pickups and bends survive serialization, delayed turns and restart', () => {
  const walk = room();
  for (let count = 1; count <= 5; count++) {
    const game = JSON.parse(JSON.stringify(createStarterGame(walk, count)));
    const { definitions, route } = game;
    expect(definitions).toHaveLength(count + 1);
    expect(matchesRoute(route, walk.spawn, definitions)).toBe(true);
    expect(route.length).toBeLessThanOrEqual(128);
    expect(route[0]).toEqual(walk.spawn.toArray());
    expect(route).toEqual([...route].reverse());
    for (const gem of definitions.filter(o => o.type === 'collectible')) {
      expect(route.some(p => p[0] === gem.position[0] && p[2] === gem.position[2])).toBe(true);
    }
    for (const interval of [1, 12, 16, 24]) playHints(walk, game, interval);
  }
});

test('invalid counts are rejected and missing routes do not generate directions', () => {
  const walk = room();
  for (const count of [0, 6, 1.5, NaN, '2']) expect(createStarterGame(walk, count)).toBeNull();
  const game = createStarterGame(walk, 2);
  const session = new GameSession(game.definitions);
  expect(routeHint(null, session, walk.spawn)).toBe('');
  expect(routeHint(game.route, session, { x: 20, z: 20 })).toContain('Off route');
});

test('saved guidance accepts small spawn rounding and rejects incompatible edits', () => {
  const walk = room();
  const { route, definitions } = createStarterGame(walk, 5);
  const copy = JSON.parse(JSON.stringify({ route, definitions }));
  const spawn = walk.spawn.clone();
  spawn.y += 1e-5;
  expect(matchesRoute(copy.route, spawn, copy.definitions)).toBe(true);
  expect(matchesRoute(copy.route, spawn.toArray(), [...copy.definitions, { type: 'enemy' }])).toBe(true);
  expect(matchesRoute(copy.route, spawn.setX(0.1), copy.definitions)).toBe(false);
  for (const edit of [
    objects => objects.reverse(),
    objects => objects[0].position[0] += 0.2,
    objects => objects[1].enabled = false,
    objects => objects.at(-1).position[1] += 1,
    objects => objects.at(-1).requireAll = false,
    objects => objects.at(-1).size[0] *= 2,
    objects => objects.pop(),
  ]) {
    const changed = structuredClone(definitions);
    edit(changed);
    expect(matchesRoute(route, walk.spawn, changed)).toBe(false);
  }
  const tiny = createStarterGame(walk);
  tiny.route[1][2] = tiny.definitions[0].position[2] = -0.75;
  expect(matchesRoute(tiny.route, walk.spawn, tiny.definitions)).toBe(false);
  const asymmetric = structuredClone(route);
  asymmetric.at(-2)[0] += 1;
  const diagonal = structuredClone(route);
  diagonal[2][0] = diagonal.at(-3)[0] = 0.75;
  for (const invalid of [null, [], [route[0]], route.slice(1), asymmetric, diagonal]) {
    expect(matchesRoute(invalid, walk.spawn, definitions)).toBe(false);
  }
});
