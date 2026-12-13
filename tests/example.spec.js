import { expect, test } from '@playwright/test';
import { roomFile } from './fixture.js';

test('Pine Island opens from the welcome screen with a playable route', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await expect(page.locator('#projectName')).toHaveText('Pine Island');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await expect(page.locator('#gameBtn')).toBeInViewport();
  await page.getByRole('button', { name: 'Game Test' }).click();
  await expect(page.locator('.inspector')).toBeHidden();
  await expect(page.locator('#gameHudCount')).toHaveText('Collectibles: 0 / 1');

  // Simulation time per frame is capped. Wait for touchdown, then observe
  // each leg on animation frames so a slow runner can release the key on time.
  await page.waitForFunction(() => window.agcDebug.walk.player?.grounded);
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 1 / 1');
  } finally { await page.keyboard.up('w'); }
  await page.keyboard.down('s');
  try {
    await expect(page.getByRole('heading', { name: 'Game complete!' })).toBeVisible({ timeout: 30_000 });
  } finally { await page.keyboard.up('s'); }
  await page.locator('#gameWinExit').click();
  await expect(page.locator('.inspector')).toBeVisible();
  await expect(page.locator('#exportPlayableBtn')).toBeInViewport();
});

test('cancelling or failing to download the example preserves the current scene', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');

  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');

  await page.route('**/examples/pine-island.glb', route => route.fulfill({ status: 404 }));
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#projectStatus')).toContainText('Could not download the example');
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');
});

test('an oversized scan is rejected before reading and leaves the editor usable', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await page.evaluate(async () => {
    await window.agcDebug.importFile({
      name: 'oversized.glb', size: 250 * 1024 * 1024 + 1,
    });
  });
  await expect(page.locator('#toast')).toContainText('up to 250 MB');
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');
  await expect(page.locator('#loadingOverlay')).toBeHidden();
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 2');
});

test('cancelling background analysis preserves the current scene and permits a retry', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  const workerURL = '**/scan-analysis.worker.js**';
  let finish;
  let started;
  const workerRequested = new Promise(resolve => { started = resolve; });
  const waitForCancellation = new Promise(resolve => { finish = resolve; });
  await page.route(workerURL, async route => {
    started();
    await waitForCancellation;
    await route.abort().catch(() => {});
  });
  try {
    await Promise.all([page.locator('#fileInput').setInputFiles(roomFile()), workerRequested]);
    await expect(page.locator('.inspector')).toHaveJSProperty('inert', true);
    await page.getByRole('button', { name: 'Cancel analysis' }).click();
    await expect(page.locator('#toast')).toContainText('Scan analysis cancelled');
    await expect(page.locator('#loadingOverlay')).toBeHidden();
    await expect(page.locator('.inspector')).toHaveJSProperty('inert', false);
    await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');
  } finally {
    finish();
    await page.unroute(workerURL);
  }
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#toast')).toContainText('Imported generated-scan.glb');
  await expect(page.locator('#selectionLabel')).toHaveText('generated-scan');
});
