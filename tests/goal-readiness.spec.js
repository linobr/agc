import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { inspectGameReadiness } from '../src/game-readiness.js';
import { GameSession } from '../src/gameplay.js';
import { createEnemy } from '../src/enemies.js';
import { createStarterGame } from '../src/starter-game.js';
import { analyzeWalk } from '../src/walk.js';
import { advanced, roomFile } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

test('spawn checks distinguish locked returns, reachable instant wins and rules', () => {
  const walkData = analyzeWalk(scanEntries(floorMesh()));
  const options = { hasScan: true, hasWalkData: true, hasSpawn: true, walkData };
  const [gem, goal] = createStarterGame(walkData).definitions;
  const notes = objects => inspectGameReadiness(objects, options).notes;
  expect(notes([gem, goal])).toEqual([]);
  // A goal requiring zero items is already unlocked.
  expect(notes([goal])).toEqual([{ objectId: goal.id, message: expect.stringContaining('ends the game immediately') }]);
  const trigger = { ...gem, id: 'start', type: 'trigger', position: goal.position,
    rules: [{ event: 'leave', action: { type: 'finishGame' } }] };
  expect(notes([trigger])).toEqual([]);
  trigger.rules[0].event = 'enter';
  expect(notes([trigger])[0].objectId).toBe('start');
  const session = new GameSession([trigger]);
  session.tick(walkData.spawn);
  expect(session.finishedBy).toBe('start');
  session.restart();
  expect(session.finishedBy).toBeNull();

  // The first tick activates the gem, the second picks it up and unlocks the goal.
  trigger.rules = [{ event: 'enter', action: { type: 'activate', targetId: gem.id } }];
  const hidden = { ...gem, enabled: false, position: goal.position };
  expect(notes([trigger, hidden, goal])[0].objectId).toBe(goal.id);
  expect(hidden.enabled).toBe(false);
  trigger.rules.push({ event: 'enter', action: { type: 'deactivate', targetId: goal.id } });
  expect(notes([trigger, hidden, goal])).toEqual([]);
});

test('active guards and moving enemies at spawn warn only on real contact', () => {
  const walkData = analyzeWalk(scanEntries(floorMesh()));
  const options = { hasScan: true, hasWalkData: true, hasSpawn: true, walkData };
  const { x, y, z } = walkData.spawn;
  const game = createStarterGame(walkData);
  for (const behavior of ['guard', 'chase', 'patrol']) {
    const enemy = createEnemy([x, y + 0.6, z], behavior);
    const definitions = [...game.definitions, enemy];
    expect(new GameSession(definitions).tick(walkData.spawn, 0, walkData)).toBe('caught');
    expect(inspectGameReadiness(definitions, options)).toEqual({
      blockers: [], notes: [{ objectId: enemy.id, message: expect.stringContaining('touches the player at spawn') }],
    });
    enemy.enabled = false;
    expect(inspectGameReadiness(definitions, options).notes).toEqual([]);
    enemy.enabled = true;
    enemy.position[0] += 1;
    expect(inspectGameReadiness(definitions, options).notes).toEqual([]);
  }
});

test('required switch chains warn on missing support but respect alternative activations and finishes', () => {
  const walkData = analyzeWalk(scanEntries(floorMesh()));
  const options = { hasScan: true, hasWalkData: true, hasSpawn: true, walkData };
  const [gem, goal] = createStarterGame(walkData).definitions;
  gem.enabled = false;
  const activate = targetId => ({ event: 'enter', action: { type: 'activate', targetId } });
  const relay = { ...gem, type: 'trigger', id: 'relay', name: 'Relay', rules: [activate(gem.id)] };
  const remote = { ...relay, enabled: true, id: 'remote', name: 'Remote switch',
    position: [100, 100, 100], rules: [activate(relay.id)] };
  const alternative = { ...remote, id: 'near', name: 'Near switch', position: goal.position };
  const check = (...extra) => inspectGameReadiness([gem, goal, relay, remote, ...extra], options);
  expect(check()).toEqual({ blockers: [], notes: [
    { objectId: remote.id, message: expect.stringMatching(/Remote switch.*No standing position/) },
  ] });
  expect(check(alternative).notes).toEqual([]);
  alternative.rules = [activate(gem.id)];
  expect(check(alternative).notes).toEqual([]);
  alternative.rules = [{ event: 'leave', action: { type: 'finishGame' } }];
  expect(check(alternative).notes).toEqual([]);
  // A dependency cycle with just one way in still needs the remote switch.
  gem.rules = [{ event: 'collected', action: { type: 'activate', targetId: relay.id } }];
  expect(check().notes.map(note => note.objectId)).toEqual([remote.id]);
  // A collectible can also be the sole switch used to open a non-collecting goal.
  const key = { ...gem, enabled: true, position: remote.position,
    rules: [{ event: 'collected', action: { type: 'activate', targetId: goal.id } }] };
  const exit = { ...goal, enabled: false, requireAll: false };
  expect(inspectGameReadiness([key, exit], options).notes.map(note => note.objectId)).toEqual([key.id]);
});

test('all required pickup actions run before goal checks, including competing writes to one target', () => {
  const walkData = analyzeWalk(scanEntries(floorMesh()));
  const options = { hasScan: true, hasWalkData: true, hasSpawn: true };
  const [gem, goal] = createStarterGame(walkData).definitions;
  const rule = type => ({ event: 'collected', action: { type, targetId: goal.id } });
  const check = (...defs) => inspectGameReadiness(defs, options).blockers;
  const wins = defs => {
    const game = new GameSession(defs);
    game.tick(new Vector3().fromArray(gem.position));
    game.tick(walkData.spawn);
    return game.won;
  };
  for (const rules of [[rule('deactivate')], [rule('activate'), rule('deactivate')]]) {
    gem.rules = rules;
    expect(wins([gem, goal])).toBe(false);
    expect(check(gem, goal)).toEqual([expect.stringMatching(/Gold gem.*disables.*Return goal/)]);
    expect(check(gem, goal, { ...goal, id: 'exit' })).toEqual([]);
    expect(check(gem, { ...goal, requireAll: false })).toEqual([]);
    const finish = { event: 'collected', action: { type: 'finishGame' } };
    expect(check({ ...gem, rules: [...rules, finish] }, goal)).toEqual([]);
  }
  gem.rules = [rule('deactivate'), rule('activate')];
  expect(wins([gem, goal])).toBe(true);
  expect(check(gem, goal)).toEqual([]);
});

test('alternative pickups and reachable trigger chains can restore a mandatory goal', () => {
  const walkData = analyzeWalk(scanEntries(floorMesh(12, 12)));
  const options = { hasScan: true, hasWalkData: true, hasSpawn: true, walkData };
  const [off, on, goal] = createStarterGame(walkData, 2).definitions;
  const activate = (targetId, event = 'collected') => ({ event, action: { type: 'activate', targetId } });
  off.rules = [{ event: 'collected', action: { type: 'deactivate', targetId: goal.id } }];
  on.rules = [activate(goal.id)];
  const check = (...defs) => inspectGameReadiness(defs, options);
  expect(check(off, on, goal)).toEqual({ blockers: [], notes: [] });
  const game = new GameSession([off, on, goal]);
  for (const pickup of [off, on]) game.tick(new Vector3().fromArray(pickup.position));
  game.tick(walkData.spawn);
  expect(game.won).toBe(true);

  const relay = { ...on, type: 'trigger', name: 'Relay', enabled: false, rules: [activate(goal.id, 'leave')] };
  expect(check(off, relay, goal).blockers).toHaveLength(1);
  off.rules.push(activate(relay.id));
  expect(check(off, relay, goal)).toEqual({ blockers: [], notes: [] });
  const remote = { ...relay, position: [100, 100, 100] };
  expect(check(off, remote, goal)).toEqual({ blockers: [], notes: [
    { objectId: remote.id, message: expect.stringContaining('Relay') },
  ] });
  const bypass = { ...relay, id: 'bypass', enabled: true };
  expect(check(off, remote, goal, bypass)).toEqual({ blockers: [], notes: [] });
});

test('wall checks allow local detours, low rails, wide goals and enforce a shared probe budget', () => {
  const goal = { type: 'goal', id: 'exit', name: 'Exit', enabled: true, position: [2, 1, 0],
    requireAll: false, size: [1, 2, 1], rules: [] };
  function room(length, height = 3) {
    const barrier = new Mesh(new BoxGeometry(0.1, height, length));
    barrier.position.y = height / 2;
    const walkData = analyzeWalk(scanEntries(floorMesh(16, 16), barrier));
    walkData.spawn = new Vector3(-2, 0.04, 0);
    return { hasScan: true, hasWalkData: true, hasSpawn: true, walkData };
  }
  const partition = room(16);
  expect(inspectGameReadiness([goal], partition)).toEqual({ blockers: [], notes: [
    { objectId: goal.id, message: expect.stringMatching(/Exit.*wall.*direct path/) },
  ] });
  for (const open of [room(1), room(16, 0.55)])
    expect(inspectGameReadiness([goal], open)).toEqual({ blockers: [], notes: [] });
  expect(inspectGameReadiness([{ ...goal, size: [6, 2, 2] }], partition).notes).toEqual([]);

  const { walkData } = partition;
  const seen = new Set(), between = walkData.wallBetween;
  walkData.wallBetween = (from, to, budget) => {
    seen.add(budget);
    return between(from, to, budget);
  };
  const many = Array.from({ length: 100 }, (_, i) => ({ ...goal, id: String(i), position: [2, 1, 0.01 * i] }));
  expect(inspectGameReadiness(many, partition).blockers).toEqual([]);
  expect(seen.size).toBe(1);
  expect([...seen][0].cells).toBeGreaterThanOrEqual(0);
  expect([...seen][0].cells).toBeLessThan(2048);
  const target = new Vector3(2, 0.04, 0);
  expect(between(walkData.spawn, target, { cells: 1, contacts: 0 })).toBe(false);
  expect(between(walkData.spawn, target, { cells: 0, contacts: 100 })).toBe(false);
});

test('a thin dividing wall on one floor gets a selectable advisory and keeps the ZIP available', async ({ page }) => {
  await loadRoom(page);
  await advanced(page, 'gamePanel');
  await page.locator('#addGoal').click();
  for (const axis of ['x', 'z']) {
    const input = page.locator('#game-position-' + axis);
    await input.fill('2');
    await input.press('Tab');
  }
  const warning = page.getByRole('button', { name: /Goal 1.*wall.*direct path/ });
  await expect(page.locator('#playState')).toHaveText('Review game');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  await warning.click();
  await expect(page.locator('#gameObjectSelect')).toBeFocused();
  await page.locator('#game-position-x').fill('-4');
  await page.locator('#game-position-x').press('Tab');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
});

async function loadRoom(page) {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
}

test('a first manual goal is placed off spawn and moving it back produces a selectable warning', async ({ page }) => {
  await loadRoom(page);
  await advanced(page, 'gamePanel');
  await page.locator('#addGoal').click();
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const spawn = await page.evaluate(() => window.agcDebug.walk.data.spawn.toArray());
  for (const [axis, value] of [['x', spawn[0]], ['z', spawn[2]]]) {
    const input = page.locator('#game-position-' + axis);
    await input.fill(String(value));
    await input.press('Tab');
  }
  await expect(page.locator('#playState')).toHaveText('Review game');
  const warning = page.getByRole('button', { name: /Goal 1.*ends the game immediately at spawn/ });
  await warning.click();
  await expect(page.locator('#gameObjectSelect')).toBeFocused();
});

test('a new goal after a manual collectible stays locked until the pickup', async ({ page }) => {
  await loadRoom(page);
  await advanced(page, 'gamePanel');
  await page.locator('#addCollectible').click();
  await page.locator('#addGoal').click();
  await expect(page.locator('#gameRequireAll')).toBeChecked();
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.locator('#gameBtn').click();
  await expect.poll(() => page.evaluate(() => window.agcDebug.gameplay.session?.goalLocked)).toBe(true);
  await expect(page.locator('#gameHudCount')).toHaveText('Collectibles: 0 / 1');
  await expect(page.locator('#gameWin')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.locator('#gameRequireAll').uncheck();
  await expect(page.locator('#gameReadinessMessages')).toContainText('ends the game immediately at spawn');
});

test('only checkpoints needed by an attainable goal require floor support', () => {
  const walkData = analyzeWalk(scanEntries(floorMesh()));
  const options = { hasScan: true, hasWalkData: true, hasSpawn: true, walkData };
  const [gem, goal] = createStarterGame(walkData).definitions;
  const flag = { id: 'flag', type: 'checkpoint', name: 'Remote flag', enabled: true,
    position: [100, 1, 0], size: [1, 2, 1], rules: [] };
  const review = () => inspectGameReadiness([gem, flag, goal], options);
  expect(review()).toEqual({ blockers: [], notes: [] });
  goal.requireCheckpoints = true;
  expect(review()).toEqual({ blockers: [], notes: [
    { objectId: flag.id, message: expect.stringMatching(/Remote flag.*No standing position/) },
  ] });
  flag.enabled = false;
  expect(review()).toEqual({ blockers: [], notes: [] });
});
