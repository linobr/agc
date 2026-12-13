import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { advanced, roomFile, scanFile } from './fixture.js';
import { checkPlan, commandPlan, proposeGame } from '../src/game-prompt.js';
import { routeHint, createStarterGame } from '../src/starter-game.js';
import { GameSession } from '../src/gameplay.js';
import { analyzeWalk } from '../src/walk.js';
import { scanEntries, floorMesh } from './walk-fixtures.js';

test('commands parse DE/EN counts, reject bulk ambiguity and refuse model code', () => {
  expect(commandPlan('Setze zwei Kristalle und ein Ziel')).toMatchObject({ action:'create', gems:2, enemies:0 });
  expect(commandPlan('Erstelle ein Spiel mit fünf Münzen und zwei Wächtern')).toMatchObject({ gems:5, enemies:2, behavior:'guard' });
  expect(commandPlan('Make 2 enemies')).toMatchObject({ action:'add', enemies:2 });
  expect(commandPlan('Add a patrolling enemy')).toMatchObject({ action:'add', enemies:1, behavior:'patrol' });
  expect(commandPlan('Die Gegner sollen mich schnell verfolgen')).toMatchObject({ action:'tune', behavior:'chase', pace:'fast' });
  expect(commandPlan('Remove all enemies')).toMatchObject({ action:'remove' });
  for (const text of ['6 gems', '0 gems', '5 enemies', '1.5 crystals', 'Remove one guard', 'Make a spaceship', '3 gems and -1 enemy'])
    expect(() => checkPlan(commandPlan(text))).toThrow();
  const plan = commandPlan('Remove all enemies');
  expect(() => proposeGame(plan, {}, 'Lösche einen Gegner')).toThrow(/every enemy/);
  for (const bad of [{ script: 'doSomething()' }, { action:'run' }, { gems:1 }, { enemies:1 }, { pace:'toString' }, { behavior:'sleep' }])
    expect(() => checkPlan({ ...plan, ...bad })).toThrow();
});

test('disabled goals or gems never receive route hints', () => {
  const walk = analyzeWalk(scanEntries(floorMesh()));
  const { definitions, route } = createStarterGame(walk);
  const session = new GameSession(definitions);
  session.enabled.set(definitions[0].id, false);
  expect(routeHint(route, session, walk.spawn)).toBe('');
  session.collected.add(definitions[0].id);
  session.enabled.set(definitions[1].id, false);
  expect(routeHint(route, session, walk.spawn)).toBe('');
});

const endpoint = '**/api/game-prompt';
async function openRoom(page) {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#promptPanel')).toBeVisible();
}
async function commands(page) {
  await page.route(endpoint, route => route.fulfill({ json:{ available:false } }));
  await openRoom(page);
}
async function preview(page, text) {
  await page.locator('#gamePrompt').fill(text);
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#applyPrompt')).toBeVisible();
}
async function apply(page, text) {
  await preview(page, text);
  await page.locator('#applyPrompt').click();
  await expect(page.locator('#previewBadge')).toBeHidden();
}
async function save(page) {
  const download = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  return JSON.parse(await readFile(await (await download).path(), 'utf8'));
}

test('command preview is isolated, discard restores the scene, undo protects later edits', async ({page}) => {
  await commands(page);
  await preview(page, 'Setze zwei Kristalle und ein Ziel');
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await expect(page.locator('#previewBadge')).toBeVisible();
  expect(await page.evaluate(() => window.agcDebug.gameplay.editor.previewGroup.children.length)).toBe(4);
  const before = await save(page);
  await expect(page.locator('#projectStatus')).toContainText('Only applied changes are saved');
  expect(before.version).toBe(5);
  expect(before.gameplay).toEqual([]);
  await page.locator('#cancelPrompt').click();
  await expect(page.locator('#previewBadge')).toBeHidden();
  expect(await page.evaluate(() => window.agcDebug.gameplay.editor.previewGroup.children.length)).toBe(0);
  await apply(page, '2 gems and a guard');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const first = await save(page);
  expect(first.version).toBe(6);
  expect(first.gameplay.map(o => o.type)).toEqual(['collectible','collectible','goal','enemy']);
  await preview(page, '3 gems');
  await expect(page.locator('#applyPrompt')).toHaveText('Replace gameplay');
  await page.locator('#applyPrompt').click();
  await page.locator('#undoPrompt').click();
  const restored = await save(page);
  expect(restored.gameplay).toEqual(first.gameplay);
  expect(restored.route).toEqual(first.route);
  await apply(page, 'Make all enemies chase me slowly');
  const tuned = await save(page);
  expect(tuned.gameplay.at(-1)).toMatchObject({ behavior:'chase', speed:0.65, radius:5 });
  await apply(page, 'Mach die Gegner schneller');
  expect((await save(page)).gameplay.at(-1)).toMatchObject({ behavior:'chase', speed:2.4 });
  await apply(page, 'Entferne alle Gegner');
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  await preview(page, 'Add 2 enemies');
  await advanced(page, 'gamePanel');
  await page.locator('#addTrigger').click();
  await page.click('#promptTab');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#undoPrompt')).toBeHidden();
  expect((await save(page)).gameplay.at(-1).type).toBe('trigger');
});

test('route and enemies survive v6 reopen and an unchanged walk rebuild but not a moved checkpoint', async ({page}) => {
  await commands(page);
  await apply(page, '5 gems and a guard');
  const game = await save(page);
  expect(game.route.length).toBeGreaterThan(11);
  expect(JSON.stringify(game)).not.toContain('5 gems and a guard');
  await page.reload();
  await page.locator('#projectInput').setInputFiles({ name:'game.agc', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(game)) });
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await advanced(page, 'walkPanel');
  await page.locator('#walkRebuild').click();
  const restored = await save(page);
  expect(restored.route).toEqual(game.route);
  expect(restored.gameplay).toEqual(game.gameplay);
  await page.locator('#gameBtn').click();
  await expect(page.locator('#gameMessage')).toContainText('gem 1 of 5');
  await page.keyboard.press('Escape');
  await advanced(page, 'gamePanel');
  await page.locator('#gameObjectSelect').selectOption(game.gameplay[0].id);
  const x = page.locator('#game-position-x');
  await x.fill('0.25');
  await x.press('Tab');
  expect((await save(page)).route).toBeUndefined();
});

test('model sees only the prompt, late responses cannot overwrite intervening edits', async ({page}) => {
  let resolveRequest, release;
  const started = new Promise(resolve => { resolveRequest = resolve; });
  const finish = new Promise(resolve => { release = resolve; });
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json:{ available:true } });
    resolveRequest(route.request().postDataJSON());
    await finish;
    await route.fulfill({ json:commandPlan('2 gems') }).catch(() => {});
  });
  await openRoom(page);
  await expect(page.locator('#promptMode')).toHaveText('On-device AI');
  await page.locator('#gamePrompt').fill('Zwei Kristalle');
  await page.locator('#previewPrompt').click();
  expect(await started).toEqual({ prompt:'Zwei Kristalle' });
  await advanced(page, 'gamePanel');
  await page.locator('#addGoal').click();
  await page.click('#promptTab');
  release();
  await expect(page.locator('#promptStatus')).toContainText('Scene changed');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#gameCount')).toHaveText('1/100');
});

test('tiny scan can be scaled and restored without altering its GLB or start settings', async ({page}) => {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(scanFile([-.4,0,-.4,-.4,0,.4,.4,0,.4,.4,0,-.4],[0,1,2,0,2,3]));
  await page.click('#undoFitBtn');
  await expect(page.locator('#fitScanBtn')).toBeVisible();
  const before = await save(page);
  await page.locator('#fitScanBtn').click();
  const fitted = await save(page);
  expect(fitted.objects[0].transform.scale[0]).toBeCloseTo(50,3);
  expect(fitted.objects[0].source).toEqual(before.objects[0].source);
  await page.locator('#starterCount').selectOption('5');
  await page.locator('#starterBtn').click();
  await expect(page.locator('#gameHudCount')).toContainText('0 / 5');
  await page.keyboard.press('Escape');
  await page.locator('#undoStarterBtn').click();
  await page.locator('#undoFitBtn').click();
  const restored = await save(page);
  expect(restored.objects).toEqual(before.objects);
  expect(restored.walk).toEqual(before.walk);
});
