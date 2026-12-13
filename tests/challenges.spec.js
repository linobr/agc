import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { challengePreview, challengeRequest, createCheckpoint } from '../src/challenges.js';
import { parseProject, projectVersion } from '../src/project.js';
import { GameSession } from '../src/gameplay.js';
import { createEnemy } from '../src/enemies.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';
import { advanced, roomFile } from './fixture.js';

const island = JSON.parse(readFileSync(new URL('../public/examples/pine-island.agc', import.meta.url), 'utf8'));
const scene = () => ({ walk: analyzeWalk(scanEntries(floorMesh(24, 24))), definitions: [], timeLimit: 0 });

test('English time trials bind the whole instruction and require a bounded duration', () => {
  for (const [command, seconds] of [
    ['Turn this into a timed race', 60], ['Make it a 45-second race.', 45],
    ['Turn this game into a 45-second race', 45], ['Make this game a time trial', 60],
    ['Could you please set the timer to 2 minutes?', 120], ['Create a 30s time trial', 30],
    ['Switch to classic mode', 0], ['Remove the timer', 0],
  ]) expect(challengeRequest(command), command).toEqual({ timeLimit: seconds });
  for (const command of ['Make it a 5-second race', 'Set the timer to 601 seconds', 'Set timer to 12.5 seconds',
    "Don't add a checkpoint", 'Remove the timer and add a guard', 'Make a 1-hour race'])
    expect(() => challengeRequest(command), command).toThrow();
  expect(challengeRequest('Make the guard chase me')).toBeNull();
});

test('a fresh scan gets a playable objective and existing rules survive mode changes', () => {
  const state = scene();
  const reset = challengePreview(challengeRequest('Disable the timer'), { ...state, timeLimit: 60 });
  expect(reset).toMatchObject({ definitions: [], timeLimit: 0 });
  const race = challengePreview(challengeRequest('Make it a timed race'), state);
  expect(race.definitions.map(o => o.type)).toEqual(['collectible', 'goal']);
  expect(race.route.length).toBeGreaterThanOrEqual(3);
  const flag = challengePreview(challengeRequest('Add a checkpoint'), { ...state, ...race });
  expect(flag.definitions.at(-1).type).toBe('checkpoint');
  expect(flag.route).toEqual(race.route);
  expect(race.definitions).toHaveLength(2);
  const classic = challengePreview(challengeRequest('Remove the timer'), { ...state, ...race, ...flag });
  expect(classic.definitions).toEqual(flag.definitions);
  expect(classic.timeLimit).toBe(0);
  expect(() => challengePreview(challengeRequest('Add a checkpoint at the bridge'), state)).toThrow(/landmark/);
});

test('v8 saves only authored defaults and rejects malformed or downgraded challenge features', () => {
  const parse = fields => parseProject(JSON.stringify({ ...island, version: 8, ...fields }));
  const gameplay = [...island.gameplay, createCheckpoint(scene()).object];
  expect(projectVersion(island.gameplay)).toBe(5);
  expect(projectVersion(island.gameplay, null, null, 45)).toBe(8);
  expect(projectVersion(gameplay)).toBe(8);
  expect(parse({ gameplay }).gameplay).toEqual(gameplay);
  expect(parse({ timeLimit: 45 }).timeLimit).toBe(45);
  for (const timeLimit of [0, 9, 10.1, '10', 601, null, false, undefined]) expect(() => parse({ timeLimit })).toThrow();
  for (const version of [1, 2, 3, 4, 5, 6, 7]) {
    expect(() => parse({ version, timeLimit: 60 })).toThrow(/require version 8/);
    expect(() => parse({ version, gameplay })).toThrow(/require version 8/);
  }
  for (const patch of [{ saved: true }, { rules: [{ event: 'enter', action: { type: 'finishGame' } }] }])
    expect(() => parse({ gameplay: [{ ...gameplay.at(-1), ...patch }] })).toThrow();
});

test('only safe, grounded contacts set a checkpoint, catches retain progress, restart clears it', () => {
  const state = scene(), walk = state.walk;
  const flag = createCheckpoint(state).object;
  const foot = new Vector3().fromArray(flag.position);
  foot.y -= .8;
  const pickup = { ...island.gameplay[0], position: flag.position };
  const enemy = createEnemy([foot.x + 2, foot.y + .6, foot.z], 'guard');
  const session = new GameSession([pickup, flag, enemy]);
  session.tick(foot, .01, walk, false);
  expect(session.checkpoint).toBeNull();
  session.tick(foot, .01, { ...walk, validateSpawn: () => ({ valid: false }) });
  expect(session.checkpoint).toBeNull();
  foot.x += .05;
  session.tick(foot, .01, walk);
  expect(session.checkpoint).toEqual(foot);
  expect(session.checkpoint).not.toBe(foot);
  foot.x += 2;
  expect(session.tick(foot, .01, walk)).toBe('caught');
  expect(session.respawnPoint.x).toBeCloseTo(foot.x - 2);
  expect(session.message).toContain('checkpoint');
  expect(session.collected.size).toBe(1);
  session.restart();
  expect(session.checkpoint).toBeNull();
  expect(session.collected.size).toBe(0);
});

async function open(page) {
  const posts = [];
  await page.route('**/api/**', route => {
    if (route.request().method() === 'POST') posts.push(route.request().url());
    return route.fulfill({ json: { available: true } });
  });
  await page.goto('./');
  return posts;
}
async function apply(page, text) {
  await page.fill('#gamePrompt', text);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Local edit');
  await page.click('#applyPrompt');
}
async function save(page) {
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  return JSON.parse(readFileSync(await (await download).path(), 'utf8'));
}

test('a timed island round supports checkpoint recovery, pauses, restart and reopening', async ({ page }) => {
  const posts = await open(page);
  await page.click('#tryIslandBtn');
  await apply(page, 'Turn this into a 45-second race');
  await expect(page.locator('#gameMode')).toHaveValue('45');
  await page.click('#undoPrompt');
  await expect(page.locator('#gameMode')).toHaveValue('0');
  await page.click('#redoPrompt');
  await apply(page, 'Add a checkpoint');
  const project = await save(page);
  expect(project).toMatchObject({ version: 8, timeLimit: 45 });
  expect(project.gameplay.at(-1).type).toBe('checkpoint');
  await page.reload();
  await page.setInputFiles('#projectInput', { name:'race.agc', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(project)) });
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.setInputFiles('#projectScanInput', 'public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await expect(page.locator('#gameMode')).toHaveValue('45');
  await page.click('#gameBtn');
  await expect(page.locator('#gameHudTime')).toContainText('s left');
  await page.keyboard.down('w');
  try {
    // Software rendering can take longer than ten seconds to reach the flag.
    // Keep the actual 45-second deadline and checkpoint assertions intact.
    await expect(page.locator('#gameCheckpoint')).toContainText('Checkpoint 1', { timeout: 30000 });
    await expect(page.locator('#gameHudCount')).toContainText('1 / 1');
  } finally {
    await page.keyboard.up('w');
  }
  const before = await page.evaluate(() => {
    const { gameplay, walk } = window.agcDebug;
    walk.player.position.y = walk.data.spawn.y - 21;
    return { z: gameplay.session.checkpoint.z, started: gameplay.session.started };
  });
  await expect(page.locator('#gameMessage')).toContainText('You fell');
  const after = await page.evaluate(() => ({
    z: window.agcDebug.walk.player.position.z, started: window.agcDebug.gameplay.session.started,
  }));
  expect(after).toEqual(before);
  await expect(page.locator('#gameHudCount')).toContainText('1 / 1');
  await page.keyboard.press('p');
  await page.click('#gameResume');
  await page.keyboard.press('r');
  await expect(page.locator('#gameCheckpoint')).toBeHidden();
  await expect(page.locator('#gameHudCount')).toContainText('0 / 1');
  await page.evaluate(() => { window.agcDebug.gameplay.session.started -= 46000; });
  await expect(page.locator('#gameResult')).toHaveText('Time’s up!');
  await page.click('#gameWinExit');
  await apply(page, 'Disable the timer');
  expect((await save(page)).timeLimit).toBeUndefined();
  expect(posts).toEqual([]);
});

test('named checkpoint and manual flags stay local, retain the guided route and reject ambiguous landmarks', async ({ page }) => {
  const posts = await open(page);
  await page.setInputFiles('#fileInput', roomFile());
  await apply(page, 'Create a game with a coin and two stars');
  const original = await save(page);
  await apply(page, 'Add a checkpoint at Star 2');
  const added = await save(page);
  expect(added.route).toEqual(original.route);
  expect(added.gameplay.at(-1).position[2]).toBe(added.gameplay[1].position[2]);
  expect(added.gameplay.at(-1).position[0]).toBe(added.gameplay[1].position[0]);
  await page.fill('#gamePrompt', 'Add a checkpoint at the bridge');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('landmark');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await advanced(page, 'gamePanel');
  await page.click('#addCheckpoint');
  await expect(page.locator('#gameName')).toHaveValue('Checkpoint 2');
  await expect(page.locator('#gameRuleSection')).toBeHidden();
  await page.click('#gameDelete');
  expect((await save(page)).gameplay).toEqual(added.gameplay);
  expect(posts).toEqual([]);
});
