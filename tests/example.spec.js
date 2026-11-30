import { expect, test } from '@playwright/test';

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
