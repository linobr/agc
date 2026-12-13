import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { createEnemy } from '../src/enemies.js';
import { inspectGameReadiness } from '../src/game-readiness.js';
import { GameSession } from '../src/gameplay.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { advanced, scanFile } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const object = (type, x) => ({
  type, id: type, name: type, position: [x, .8, 0], size: [1, 1.6, 1], enabled: true, rules: [],
});
const exit = x => ({ ...object('goal', x), requireAll: false });
const finish = { event: 'enter', action: { type: 'finishGame' } };
const dt = 1 / 120;

test('landing on a low goal or finish trigger after a catch or fall requires a real return', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(14, 14)));
  walk.spawn = new Vector3(-2, .04, 0);
  for (const trigger of [false, true]) for (const recovery of ['start', 'flag', 'fall']) {
    const at = recovery === 'start' ? -2 : 0;
    const target = trigger ? { ...object('trigger', at), enabled: false, rules: [finish] }
      : { ...exit(at), requireAll: true };
    target.size = [1, .2, 1];
    target.position[1] = .1;
    const gem = object('collectible', 2);
    if (trigger) gem.rules.push({ event: 'collected', action: { type: 'activate', targetId: target.id } });
    const objects = [target, gem];
    if (recovery !== 'start') objects.push(object('checkpoint', at));
    if (recovery !== 'fall') objects.push(createEnemy([4, .6, 0], 'guard'));
    const session = new GameSession(objects), player = new WalkPlayer(walk);
    const step = direction => {
      player.step(dt, direction);
      return session.tick(player.position, dt, walk, player.grounded);
    };
    for (let i = 0; i < 45; i++) step(0);
    for (let i = 0; i < 170; i++) step(1);
    expect(session.collected.size).toBe(1);
    expect(!!session.checkpoint).toBe(recovery !== 'start');
    if (recovery === 'fall') {
      const before = player.respawnVersion;
      for (let i = 0; i < 600 && player.respawnVersion === before; i++) {
        player.step(dt, 1);
        if (player.respawnVersion === before) session.tick(player.position, dt, walk, player.grounded);
      }
      expect(player.respawnVersion).toBe(before + 1);
      session.returnToSpawn(session.checkpoint, true);
    } else {
      let result;
      for (let i = 0; i < 80 && !result; i++) result = step(1);
      expect(result).toBe('caught');
    }
    player.respawn(session.checkpoint || walk.spawn);
    for (let i = 0; i < 300; i++) step(0);
    expect(session.won, recovery + ' at ' + target.type).toBe(false);
    expect(session.message).toContain('step back in');
    for (let i = 0; i < 50; i++) step(-1);
    for (let i = 0; i < 55; i++) step(1);
    expect(session.finishedBy).toBe(target.id);
  }
});

function blockers(definitions, timeLimit = 10) {
  return inspectGameReadiness(definitions, {
    hasScan: true, hasWalkData: true, hasSpawn: true, walkData: { spawn: new Vector3() }, timeLimit,
  }).blockers;
}

test('the timer uses the nearest contact edge and allows Classic and longer times', () => {
  const far = exit(40);
  expect(blockers([far])).toEqual([expect.stringMatching(/10 s.*14 s.*Classic/)]);
  expect(blockers([far], 14)).toEqual([]);
  expect(blockers([far], 0)).toEqual([]);
  expect(blockers([{ ...far, size: [20, 2, 1] }])).toEqual([]);
  expect(blockers([{ ...far, position: [24, 1, 24] }])).toHaveLength(1);
});

test('time checks account for mandatory items and possible shortcuts back to the goal', () => {
  const home = { ...exit(0), requireAll: true };
  const key = object('collectible', 20);
  expect(blockers([key, home])).toHaveLength(1);
  expect(blockers([key, home, object('checkpoint', 1)])).toEqual([]);
  expect(blockers([key, home, createEnemy([21, .6, 0], 'guard')])).toEqual([]);
  expect(blockers([object('collectible', 40), home, object('checkpoint', 1)])).toHaveLength(1);
  expect(blockers([key, home, { ...exit(2), id: 'early' }])).toEqual([]);
});

test('a timely alternative must have a reachable finish rule or activation chain', () => {
  const far = exit(40);
  const shortcut = { ...object('trigger', 1), rules: [finish] };
  expect(blockers([far, shortcut])).toEqual([]);
  const dormant = { ...shortcut, enabled: false };
  const key = { ...object('collectible', 38), rules: [
    { event: 'collected', action: { type: 'activate', targetId: dormant.id } },
  ] };
  expect(blockers([far, dormant, key])).toHaveLength(1);
  expect(blockers([far, dormant, { ...key, position: [3, 1, 0] }])).toEqual([]);
});

test('changing the time limit refreshes readiness and the ZIP export button', async ({ page }) => {
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  await page.setInputFiles('#fileInput', scanFile([-50,0,-8, -50,0,8, 50,0,8, 50,0,-8], [0,1,2,0,2,3]));
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
  await advanced(page, 'gamePanel');
  await page.click('#addGoal');
  const spawn = await page.evaluate(() => window.agcDebug.walk.data.spawn.toArray());
  for (const [axis, value] of [['x', spawn[0] + (spawn[0] > 0 ? -40 : 40)], ['z', spawn[2]]]) {
    const field = page.locator('#game-position-' + axis);
    await field.fill(String(value));
    await field.press('Tab');
  }
  const button = page.locator('#exportPlayableBtn');
  await expect(button).toBeEnabled();
  await page.click('#promptTab');
  await page.fill('#gamePrompt', 'Set the timer to 10 seconds');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  await expect(page.locator('#gameReadinessMessages')).toContainText('10 s');
  await expect(button).toBeDisabled();
  await page.selectOption('#gameMode', '30');
  await expect(button).toBeEnabled();
  await page.selectOption('#gameMode', '10');
  await expect(button).toBeDisabled();
  await page.selectOption('#gameMode', '0');
  await expect(button).toBeEnabled();

  // Simulate a stale button. Export must recheck the actual mode on click.
  await page.locator('#gameMode').evaluate(menu => { menu.value = '10'; });
  await button.click();
  await expect(page.locator('#projectStatus')).toContainText('10 s is too short');
  await expect(button).toBeDisabled();
});
