import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { advanced, roomFile, scanFile } from './fixture.js';

async function importRoom(page) {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#starterBtn')).toBeVisible();
}

async function holdUntil(page, key, assertion) {
  await page.keyboard.down(key);
  try { await assertion(); }
  finally { await page.keyboard.up(key); }
}

test('an imported scan can become a game, win, save, reopen and undo safely', async ({ page }) => {
  await importRoom(page);
  await expect(page.locator('#starterBtn')).toBeInViewport();
  await page.locator('#starterBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('GAME TEST');
  await expect(page.locator('#gameMessage')).toContainText('Press W');
  await holdUntil(page, 'w', () => expect(page.locator('#gameHudCount')).toHaveText('Collectibles: 1 / 1'));
  await holdUntil(page, 's', () => expect(page.locator('#gameWin')).toBeVisible());
  await page.keyboard.press('Escape');
  await expect(page.locator('#starterBtn')).toBeHidden();
  const download = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const buffer = await readFile(await (await download).path());
  const project = JSON.parse(buffer);
  expect(project.gameplay.map(o => o.type)).toEqual(['collectible', 'goal']);
  expect(project.gameplay[1].requireAll).toBe(true);
  await page.locator('#undoStarterBtn').click();
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await expect(page.locator('#starterBtn')).toBeVisible();
  await page.locator('#projectInput').setInputFiles({ name:'saved.agc', mimeType:'application/json', buffer });
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(page.locator('#unsavedDialog')).toBeVisible();
  await page.locator('#discardChange').click();
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await expect(page.locator('#undoStarterBtn')).toBeHidden();
  await expect(page.locator('#starterBtn')).toBeHidden();
  await page.locator('#gameBtn').click();
  await expect(page.locator('#gameHudCount')).toHaveText('Collectibles: 0 / 1');
  await expect(page.locator('#gameMessage')).toContainText('Press W');
});

test('manual changes cannot be discarded by starter undo, and a new scene asks first', async ({ page }) => {
  await importRoom(page);
  await page.locator('#starterBtn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#undoStarterBtn')).toBeVisible();
  await advanced(page, 'gamePanel');
  await page.locator('#addTrigger').click();
  await page.click('#promptTab');
  await expect(page.locator('#undoStarterBtn')).toBeHidden();
  page.once('dialog', d => d.dismiss());
  await page.locator('#newSceneBtn').click();
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  page.once('dialog', d => d.accept());
  await page.locator('#newSceneBtn').click();
  await expect(page.locator('#emptyState')).toBeVisible();
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await expect(page.locator('#objectCount')).toHaveText('0');
  await expect(page.locator('#importEmptyBtn')).toBeVisible();
  await expect(page.locator('#firstIdea')).toBeFocused();
  await page.keyboard.type('Forest race');
  await expect(page.locator('#firstIdea')).toHaveValue('Forest race');
});

test('a short floor keeps the editor intact and explains why no game was made', async ({ page }) => {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(scanFile([-1,0,-1,-1,0,1,1,0,1,1,0,-1],[0,1,2,0,2,3]));
  await page.locator('#starterBtn').click();
  await expect(page.locator('#stepHint')).toContainText('No clear 2.25 m route');
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await advanced(page, 'gamePanel');
  await page.locator('#addGoal').click();
  await page.click('#promptTab');
  await expect(page.locator('#gameCount')).toHaveText('1/100');
  await expect(page.locator('#starterBtn')).toBeHidden();
});

test('rotated physics uses local body offsets and leaves walk data available after stop', async ({ page }) => {
  await importRoom(page);
  await advanced(page, 'objectPanel');
  const rotation = page.locator('[data-vector=rotation][data-axis=z]');
  await rotation.fill('10');
  await rotation.press('Tab');
  await expect(page.locator('#walkStatus')).toContainText('Scene changed');
  await page.click('#promptTab');
  // Returning to the prompt rebuilds the rotated surfaces automatically.
  await expect(page.locator('#repairBtn')).toBeHidden();
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
  // Ground changes the tilted scan in place, without navigating back through the tab.
  await page.click('#groundBtn');
  await expect(page.locator('#walkStatus')).toContainText('Scene changed');
  const repair = page.locator('#repairBtn');
  await expect(repair).toHaveText('Recalculate surfaces');
  await expect(repair).toBeInViewport();
  await repair.click();
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
  await expect(repair).toBeHidden();
  await advanced(page, 'objectPanel');
  await page.locator('[data-body=dynamic]').click();
  await page.locator('#testBtn').click();
  const alignment = await page.evaluate(() => {
    const {body, overlay} = window.agcDebug.selected;
    const center = body.pointToWorldFrame(body.shapeOffsets[0]);
    return Math.hypot(center.x-overlay.position.x,center.y-overlay.position.y,center.z-overlay.position.z);
  });
  expect(alignment).toBeLessThan(1e-5);
  await page.locator('#testBtn').click();
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
  await page.locator('#walkBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('WALK TEST');
});

test.describe('phone playtest', () => {
  test.use({ viewport:{ width:375, height:667 }, hasTouch:true, isMobile:true });
  test('pointer movement stops on release and touch jump works', async ({ page }) => {
    await importRoom(page);
    await page.locator('#walkBtn').click();
    await expect(page.locator('#walkTelemetry')).toContainText('grounded');
    const forward = page.getByRole('button', { name: 'Move forward' });
    await expect(forward).toBeInViewport();
    const rect = await forward.boundingBox();
    const z = () => page.evaluate(() => window.agcDebug.walk.player.position.z);
    const start = await z();
    await page.mouse.move(rect.x+10, rect.y+10);
    await page.mouse.down();
    await expect.poll(z).toBeLessThan(start-0.2);
    await page.mouse.up();
    const stopped = await z();
    await page.locator('[data-key=jump]').tap();
    await expect.poll(() => page.evaluate(() => window.agcDebug.walk.player.position.y)).toBeGreaterThan(0.2);
    await expect(page.locator('#walkTelemetry')).toContainText('grounded');
    expect(await z()).toBeCloseTo(stopped, 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  });
});

test('replacing the island keeps, clears or cancels only as chosen, including failed imports', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', {name:'Try example'}).click();
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  const scan = page.locator('#fileInput');
  const dialog = page.getByRole('dialog', {name:'Replace the scan?'});
  await scan.setInputFiles(roomFile());
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(scan).toHaveValue('');
  await expect(page.locator('#projectName')).toHaveText('Pine Island');
  await scan.setInputFiles({...roomFile(),buffer:Buffer.from('bad')});
  await dialog.getByRole('button', {name:'Start fresh'}).click();
  await expect(page.locator('#toast')).toContainText('decode failed');
  await expect(page.locator('#projectName')).toHaveText('Pine Island');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await scan.setInputFiles(roomFile());
  await dialog.getByText('Keep objects and rules').click();
  await expect(page.locator('#projectName')).toHaveText('generated-scan');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await scan.setInputFiles({...roomFile(),name:'new.glb'});
  await dialog.getByRole('button', {name:'Start fresh'}).click();
  await expect(page.locator('#projectName')).toHaveText('new');
  await expect(page.locator('#starterBtn')).toBeVisible();
  await expect(page.locator('#gameCount')).toHaveText('0/100');
});

test('a manual change that breaks a generated route exposes the repair action', async ({ page }) => {
  await page.goto('./');
  await page.fill('#firstIdea', 'A forest race with two checkpoints and a 45 second timer.');
  await page.click('#sendIdea');
  await expect(page.locator('#playCreated')).toBeFocused();
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await advanced(page, 'gamePanel');
  await page.selectOption('#gameObjectSelect', { index: 1 });
  const x = page.locator('#game-position-x');
  const original = await x.inputValue();
  await x.fill('200');
  await x.press('Tab');
  await expect(page.locator('#playState')).toHaveText('Review game');
  await page.click('#promptTab');
  const repair = page.locator('#repairBtn');
  await expect(page.locator('#createdGame')).toBeHidden();
  await expect(page.locator('#stepHint')).toContainText('Checkpoint 1');
  await expect(repair).toHaveText('Review gameplay');
  await expect(repair).toBeInViewport();
  await repair.click();
  await expect(page.locator('#gamePanel')).toBeVisible();
  await expect(x).toHaveValue('200');
  await x.fill(original);
  await x.press('Tab');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#promptTab');
  await expect(repair).toBeHidden();
});
