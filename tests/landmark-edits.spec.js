import { expect, test } from '@playwright/test';
import { Vector3, BoxGeometry, Mesh } from 'three';
import { challengePreview, challengeRequest } from '../src/challenges.js';
import { createEnemy, routeGap } from '../src/enemies.js';
import { GameSession, validateGameplay } from '../src/gameplay.js';
import { landmarkPreview, landmarkRequest } from '../src/landmark-edits.js';
import { detectLandmarks } from '../src/landmarks.js';
import { createStarterGame, matchesRoute } from '../src/starter-game.js';
import { analyzeWalk } from '../src/walk.js';
import { scanFile } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const point = (x, z = 0) => new Vector3(x, .04, z);
const place = (kind, name, x, z) => ({ kind, name, point: point(x, z), source: 'label' });
function scene(...places) {
  const walk = analyzeWalk(scanEntries(floorMesh(18, 18)));
  walk.spawn = point(0);
  walk.landmarks = places;
  return { walk, definitions: [], timeLimit: 45 };
}
function preview(text, state) {
  const request = landmarkRequest(text, state);
  expect(request, text).toBeTruthy();
  return landmarkPreview(request, state);
}

test('landmark parsing leaves ordinary commands untouched and defers all geometry work', () => {
  const state = { definitions: [], walk: { get landmarks() { throw new Error('Do not probe while typing'); } } };
  for (const text of ['Add a checkpoint', 'Turn this into a race', 'Create a game with two stars',
    'Remove the guard near the bridge', 'Do not add a star by the tower',
    'When I collect the gem, disable the guard by the door']) {
    expect(landmarkRequest(text, state), text).toBeNull();
  }
  expect(landmarkRequest('Add a checkpoint at the bridge', state)).toBeTruthy();
  expect(landmarkRequest('Place a guard by the door', state)).toBeTruthy();
});

test('the detected bridge can start a playable round with a checkpoint and a return goal', () => {
  const floor = floorMesh(14, 14);
  floor.name = 'North_Footbridge_2';
  const entries = scanEntries(floor);
  const walk = analyzeWalk(entries);
  walk.spawn = point(0, 4);
  walk.landmarks = detectLandmarks(entries, walk);
  const state = { walk, definitions: [] };
  const result = preview('Could you add a checkpoint at the bridge?', state);
  expect(result.definitions.map(o => o.type)).toEqual(['collectible', 'goal', 'checkpoint']);
  expect(matchesRoute(result.route, walk.spawn, result.definitions)).toBe(true);
  expect(result.summary).toContain('North Footbridge 2');
  const game = new GameSession(result.definitions);
  game.tick(point(0), .01, walk);
  expect(game.checkpointId).toBe(result.definitions.at(-1).id);
  expect(state.definitions).toEqual([]);
});

test('a kind, full scan name and one-based landmark number never silently pick the wrong place', () => {
  const state = scene(place('door', 'West Door', -4), place('door', 'East Door', 4));
  expect(() => preview('Place a guard by the door', state)).toThrow(/Several landmarks.*landmark 1/);
  for (const text of ['Place a guard by East Door', 'Put a guard near “East Door”', 'Add a guard at landmark 2']) {
    const result = preview(text, state);
    const guard = result.definitions.at(-1);
    expect(guard).toMatchObject({ type: 'enemy', name: 'Enemy 1', behavior: 'guard' });
    expect(guard.position[0]).toBeCloseTo(4);
    expect(routeGap(guard.position[0], guard.position[2], result.route)).toBeGreaterThanOrEqual(.8);
    expect(result.summary).toContain('East Door');
  }
  for (const suffix of ['landmark 0', 'landmark 3', 'the red door', 'the door and remove all enemies'])
    expect(() => preview('Add a guard by ' + suffix, state)).toThrow(/landmark/);
  expect(state.walk.landmarks[1].point).toEqual(point(4));
});

test('a placed item becomes the first objective and preserves all existing rules on later edits', () => {
  const state = scene(place('bridge', 'West Bridge', -4), place('tower', 'Clock Tower', 5));
  for (const shape of ['coin', 'star', 'gem']) {
    const result = preview('Add a ' + shape + ' at the tower', state);
    const game = new GameSession(result.definitions);
    expect(game.total).toBe(1);
    const item = result.definitions.find(o => o.type === 'collectible');
    expect(item.shape ?? 'gem').toBe(shape);
    game.tick(state.walk.spawn);
    expect(game.won).toBe(false);
    game.tick(point(5));
    game.tick(state.walk.spawn);
    expect(game.won).toBe(true);
  }
  const existing = { ...state, ...createStarterGame(state.walk) };
  existing.definitions[0].rules.push({ event: 'collected', action: { type: 'showMessage', text: 'Keep this' } });
  const before = structuredClone(existing.definitions);
  const edit = preview('Place one star on the bridge', existing);
  expect(edit.route).toBeNull();
  expect(edit.definitions.slice(0, -1)).toEqual(before);
  expect(existing.definitions).toEqual(before);
  expect(edit.definitions.at(-1).position[0]).toBe(-4);
  expect(validateGameplay(edit.definitions)).toHaveLength(3);
});

test('existing collectible names and ambiguous references keep priority over landmark labels', () => {
  const state = scene(place('bridge', 'West Bridge', 5), place('building', 'Gem 2', -5));
  const { definitions } = createStarterGame(state.walk);
  state.definitions = definitions;
  const gem = definitions[0];
  gem.name = 'West Bridge';
  const text = 'Add a checkpoint at West Bridge';
  expect(landmarkRequest(text, state)).toBeNull();
  const atGem = challengePreview(challengeRequest(text), state).definitions.at(-1);
  expect(atGem.position[0]).toBe(gem.position[0]);
  expect(preview('Add a checkpoint at landmark 1', state).definitions.at(-1).position[0]).toBe(5);
  gem.name = 'Gold gem 2';
  expect(preview('Add a checkpoint at Gem 2', state).definitions.at(-1).position[0]).toBe(gem.position[0]);
  gem.name = 'West Bridge';
  definitions.push({ ...gem, id: 'duplicate' });
  expect(landmarkRequest(text, state)).toBeNull();
  expect(() => challengePreview(challengeRequest(text), state)).toThrow(/Several matches/);
});

test('unsafe, occupied, obscured and missing places cannot silently fall back to the start', () => {
  const state = scene(place('door', 'Door', 0), place('gate', 'Gate', 40));
  expect(() => preview('Place a guard by the door', state)).toThrow(/too close/);
  expect(() => preview('Add a checkpoint at the gate', state)).toThrow(/safe approach/);
  expect(() => preview('Add a star at the tower', state)).toThrow(/landmark/);
  const wall = new Mesh(new BoxGeometry(.2, 3, 8));
  wall.position.set(2, 1.5, 0);
  state.walk = analyzeWalk(scanEntries(floorMesh(16, 16), wall));
  state.walk.spawn = point(0);
  state.walk.landmarks = [place('bridge', 'Bridge', 4), place('door', 'Door', -4)];
  expect(() => preview('Add a checkpoint at the bridge', state)).toThrow(/safe approach/);
  state.definitions = [createEnemy([-4, .6, 0], 'guard')];
  expect(() => preview('Add a coin by the door', state)).toThrow(/too close/);
  state.definitions = Array.from({ length: 8 }, (_, i) => createEnemy([i, .6, 3]));
  expect(() => preview('Place a guard by the door', state)).toThrow(/8 enemies/);
});

test('a guard at a geometric doorway stays local with a connected provider and can be undone', async ({ page }) => {
  // An unlabelled GLB with a flat floor, two walls and a lintel.
  const scan = scanFile([
    -7,0,-7, -7,0,7, 7,0,7, 7,0,-7,
    -4,0,0, -.6,0,0, -.6,3,0, -4,3,0,
    .6,0,0, 4,0,0, 4,3,0, .6,3,0,
    -.6,2.4,0, .6,2.4,0, .6,3,0, -.6,3,0,
  ], [0,1,2, 0,2,3, 4,5,6, 4,6,7, 8,9,10, 8,10,11, 12,13,14, 12,14,15]);
  const prompts = [];
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: req.url().endsWith('/openai') } });
    const body = req.postDataJSON();
    if (body.key) return route.fulfill({ json: { token: 'landmark-test-only' } });
    if (body.disconnect) return route.fulfill({ json: {} });
    prompts.push(body.prompt);
    return route.abort();
  });
  await page.goto('./');
  await page.setInputFiles('#fileInput', scan);
  await expect(page.locator('#landmarkPlace')).toContainText('Possible doorway');
  await page.click('#aiSettings');
  await page.fill('#aiKey', 'sk-' + 'synthetic-only-'.repeat(2));
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await expect(page.locator('#promptMode')).toHaveText('OpenAI');
  await page.fill('#gamePrompt', 'Place a guard by the door');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Possible doorway');
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await page.click('#applyPrompt');
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  await page.click('#undoPrompt');
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  expect(prompts).toEqual([]);
});
