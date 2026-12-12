import { expect, test } from '@playwright/test';
import { inspectGameReadiness } from '../src/game-readiness.js';
import { GameSession } from '../src/gameplay.js';
import { createEnemy } from '../src/enemies.js';
import { createStarterGame } from '../src/starter-game.js';
import { analyzeWalk } from '../src/walk.js';
import { roomFile } from './fixture.js';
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

async function loadRoom(page) {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
}

test('a first manual goal is placed off spawn and moving it back produces a selectable warning', async ({ page }) => {
  await loadRoom(page);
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
