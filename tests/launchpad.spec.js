import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseProject } from '../src/project.js';
import { scanFile } from './fixture.js';

const brief = 'Platziere einen Leuchtturm und der fidgedspinner soll mich anch oben ktapultieren';
const floor = () => scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]);
const authored = page => page.evaluate(() => ({
  scenery: window.agcDebug.scenery.items,
  gameplay: window.agcDebug.gameplay.editor.definitions,
}));
const empty = { scenery: [], gameplay: [] };

async function openFloor(page) {
  const posts = [];
  await page.route('**/api/**', route => {
    if (route.request().method() === 'POST') posts.push(route.request().url());
    return route.fulfill({ json: { available: false } });
  });
  await page.goto('./');
  await page.setInputFiles('#fileInput', floor());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  return posts;
}

async function clickFloor(page, x, z) {
  const point = await page.locator('#sceneCanvas').evaluate((canvas, [x, z]) => {
    const { camera, THREE } = window.agcDebug;
    camera.updateMatrixWorld(true);
    const p = new THREE.Vector3(x, 0, z).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (1 + p.x) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
  }, [x, z]);
  await page.mouse.click(point.x, point.y);
}

test('a lighthouse and a scanned spinner are picked, committed and restored as one local edit', async ({ page }) => {
  const posts = await openFloor(page);
  const input = page.locator('#gamePrompt'), apply = page.locator('#applyPrompt');
  const tip = page.locator('#launchTip');
  await input.fill(brief);
  await input.press('Enter');
  await expect(tip).toBeVisible();
  await expect(apply).toBeDisabled();
  expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(1);
  expect(await authored(page)).toEqual(empty);
  await clickFloor(page, 3, 3);
  await expect(apply).toBeEnabled();
  await page.click('#pickLaunchpad');
  await expect(tip).toBeVisible();
  await clickFloor(page, 3, -2);
  await expect(apply).toBeEnabled();
  expect(await authored(page)).toEqual(empty);
  await apply.click();
  await expect(tip).toBeHidden();
  const result = await authored(page);
  expect(result.scenery).toMatchObject([{ kind: 'asset', assetId: 'lighthouse-small-v1' }]);
  expect(result.gameplay).toMatchObject([{ type: 'launchpad', surface: true, enabled: true }]);
  const [pad] = result.gameplay;
  expect(pad.name).toMatch(/spinner/i);
  expect(pad.position[0]).toBeCloseTo(3, 0);
  expect(pad.position[1]).toBeCloseTo(.12, 2);
  expect(pad.position[2]).toBeCloseTo(-2, 0);
  await page.click('#undoPrompt');
  expect(await authored(page)).toEqual(empty);
  await page.click('#redoPrompt');
  expect(await authored(page)).toEqual(result);

  const downloading = page.waitForEvent('download');
  await page.click('#exportBtn');
  const contents = await readFile(await (await downloading).path(), 'utf8');
  expect(parseProject(contents)).toMatchObject({ version: 11, ...result });
  expect(contents).not.toContain(brief);
  await page.reload();
  await page.setInputFiles('#projectInput', { name: 'spinner.agc', mimeType: 'application/json', buffer: Buffer.from(contents) });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', floor());
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  expect(await authored(page)).toEqual(result);
  expect(posts).toEqual([]);
});

test('discard clears both previews and an automatic jump pad works in Walk Test without a goal', async ({ page }) => {
  const posts = await openFloor(page);
  const input = page.locator('#gamePrompt');
  await input.fill(brief);
  await input.press('Enter');
  await expect(page.locator('#launchTip')).toBeVisible();
  await clickFloor(page, 3, 3);
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  await page.click('#cancelPrompt');
  await expect(page.locator('#launchTip')).toBeHidden();
  await expect(page.locator('#pickLaunchpad')).toBeHidden();
  expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(0);
  expect(await authored(page)).toEqual(empty);

  await input.fill('Add a jump pad');
  await input.press('Enter');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  await expect(page.locator('#launchTip')).toBeHidden();
  await page.click('#applyPrompt');
  expect(await authored(page)).toMatchObject({ scenery: [], gameplay: [{ type: 'launchpad' }] });
  await expect(page.locator('#gameBtn')).toBeDisabled();
  await page.click('#walkBtn');
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  await page.keyboard.down('w');
  try {
    await expect.poll(() => page.evaluate(() => window.agcDebug.walk.player.launchVersion)).toBe(1);
  } finally {
    await page.keyboard.up('w');
  }
  expect(posts).toEqual([]);
});
