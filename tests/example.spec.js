import { expect, test } from '@playwright/test';
import { roomFile } from './fixture.js';

test('the bundled example opens and is playable from the toolbar', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await page.getByRole('button', { name: 'Game Test' }).click();
  await expect(page.locator('#gameHudCount')).toHaveText('Collectibles: 0 / 1');

  await page.keyboard.down('w');
  try { await expect(page.locator('#gameHudCount')).toHaveText('Collectibles: 1 / 1'); }
  finally { await page.keyboard.up('w'); }
  await page.keyboard.down('s');
  try { await expect(page.getByRole('heading', { name: 'Game complete!' })).toBeVisible(); }
  finally { await page.keyboard.up('s'); }
});

test('Game Test moves keyboard focus from the inspector to the game and back', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#projectStatus')).toContainText('Project opened');

  const gameButton = page.locator('#gameBtn');
  const canvas = page.locator('#sceneCanvas');
  const count = page.locator('#gameHudCount');
  const restart = page.locator('#gameWinRestart');
  await page.locator('#objectList .object-chip').click();
  const inspectorInput = page.locator('#objectName');
  const objectName = await inspectorInput.inputValue();
  await inspectorInput.focus();
  await expect(inspectorInput).toBeFocused();
  // Cover button activation without implicit pointer focus (a click need not focus its target).
  await gameButton.evaluate(button => {
    button.addEventListener('mousedown', event => event.preventDefault(), { once: true });
  });
  await gameButton.click();
  await expect(count).toBeVisible();
  await expect(canvas).toBeFocused();

  await page.keyboard.down('w');
  try { await expect(count).toHaveText('Collectibles: 1 / 1'); }
  finally { await page.keyboard.up('w'); }
  await expect(inspectorInput).toHaveValue(objectName);
  await page.keyboard.down('s');
  try { await expect(restart).toBeFocused(); }
  finally { await page.keyboard.up('s'); }

  await page.keyboard.press('Enter');
  await expect(count).toHaveText('Collectibles: 0 / 1');
  await expect(canvas).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(gameButton).toBeFocused();
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
});

test('cancelling or failing to download the example preserves the current scene', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');

  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');

  await page.route('**/examples/generated-scan.glb', route => route.fulfill({ status: 404 }));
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
    await page.getByRole('button', { name: 'Cancel analysis' }).click();
    await expect(page.locator('#toast')).toContainText('Scan analysis cancelled');
    await expect(page.locator('#loadingOverlay')).toBeHidden();
    await expect(page.locator('#selectionLabel')).toHaveText('Test box 1');
  } finally {
    finish();
    await page.unroute(workerURL);
  }
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#toast')).toContainText('Imported generated-scan.glb');
  await expect(page.locator('#selectionLabel')).toHaveText('generated-scan');
});
