import { expect, test } from '@playwright/test';
import { advanced, roomFile } from './fixture.js';

test('compact editor keeps import and inspector controls reachable without external fonts', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const appOrigin = new URL(baseURL).origin;
  const foreignRequests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== appOrigin) foreignRequests.push(url.href);
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Open Project' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Import 3D model' })).toBeInViewport();
  for (const id of ['firstIdea', 'ideaPlus', 'sendIdea', 'tryIslandBtn'])
    await expect(page.locator('#' + id)).toBeInViewport({ ratio: 1 });
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#gamePrompt')).toBeInViewport({ ratio: 1 });
  await page.locator('#walkBtn').scrollIntoViewIfNeeded();
  await expect(page.locator('#walkBtn')).toBeInViewport();
  await expect(page.locator('#fileButton')).toBeVisible();
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBe(clientWidth);
  expect(foreignRequests).toEqual([]);
});

test('help restores keyboard focus and its Escape does not exit Walk Test', async ({ page }) => {
  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#toast')).toContainText('Imported generated-scan.glb');
  await page.locator('#walkBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('WALK TEST');

  const help = page.getByRole('button', { name: 'Help', exact: true });
  await help.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'From scan to test' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close help' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
  await expect(page.locator('#sceneStatus')).toHaveText('WALK TEST');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
});

test('typing F in an editor field leaves the scene camera in place', async ({ page }) => {
  await page.goto('/');
  await page.locator('#addBoxBtn').click();
  await page.evaluate(() => window.agcDebug.camera.position.set(30, 20, 40));
  const cameraDistance = () => page.evaluate(() => window.agcDebug.camera.position.length());
  await advanced(page, 'objectPanel');
  const name = page.locator('#objectName');
  // The End key scrolls the page on macOS. Place the caret explicitly.
  await name.focus();
  await name.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
  await page.keyboard.type('f');
  await expect(name).toHaveValue('Test box 1f');
  expect(await cameraDistance()).toBeGreaterThan(30);

  await page.locator('#addBoxBtn').focus();
  await page.keyboard.press('f');
  expect(await cameraDistance()).toBeLessThan(10);
});
