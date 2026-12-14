import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { GameSession } from '../src/gameplay.js';
import { nextDirection } from '../src/route-guidance.js';
import { createStarterGame } from '../src/starter-game.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function room() {
  const walk = analyzeWalk(scanEntries(floorMesh(16, 16)));
  walk.spawn = new Vector3(0, .04, 0);
  return walk;
}

const pad = {
  id: 'pad', type: 'launchpad', name: 'Jump pad', enabled: true, rules: [],
  position: [0, .12, -2.2], size: [1.6, .24, 1.6],
};

function playRoundTrip(walk, { definitions, route }, pads) {
  const session = new GameSession([...definitions, ...pads]);
  const player = new WalkPlayer(walk, pads);
  for (let i = 0; i < 1500 && !session.won; i++) {
    const { x, z } = nextDirection(route, session, player.position);
    player.step(1 / 120, x, z);
    session.tick(player.position);
  }
  expect(session.won).toBe(true);
  expect(player.launchVersion).toBe(0);
}

test('a starter route avoids pads on the way to the gems and back to the goal', () => {
  const walk = room();
  for (const obstacle of [pad, { ...pad, surface: true, position: [0, .12, -1.5], size: [.2, .24, .2] }]) {
    const game = createStarterGame(walk, 2, null, [], [obstacle]);
    expect(game.definitions.map(o => o.type)).toEqual(['collectible', 'collectible', 'goal']);
    expect(game.route[1][0]).toBe(2.25);
    playRoundTrip(walk, game, [obstacle]);
  }
  expect(createStarterGame(walk, 1, null, [], [{ ...pad, position: [0, .12, -1.4] }])).toBeNull();
});

test('disabled pads, other floors and unrelated gameplay leave a starter route unchanged', () => {
  const walk = room();
  const route = createStarterGame(walk).route;
  for (const obstacle of [{ ...pad, enabled: false }, { ...pad, position: [0, 3.12, -2.2] }]) {
    const game = createStarterGame(walk, 1, null, [], [obstacle]);
    expect(game.route).toEqual(route);
    playRoundTrip(walk, game, [obstacle]);
  }
  expect(createStarterGame(walk, 1, null, [], [{ ...pad, type: 'trigger' }]).route).toEqual(route);
});

test('extending a saved route preserves its first pickup and checks pads on every leg', () => {
  const walk = room();
  const previous = createStarterGame(walk);
  const ahead = { ...pad, position: [0, .12, -4] };
  previous.definitions.push(ahead);
  const extended = createStarterGame(walk, 2, previous);
  expect(extended.route[1]).toEqual(previous.route[1]);
  expect(extended.route[2][0]).toBe(1.5);
  playRoundTrip(walk, extended, [ahead]);
  previous.definitions[2] = pad;
  expect(createStarterGame(walk, 2, previous)).toBeNull();
});
