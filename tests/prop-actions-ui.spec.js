import { test, expect } from '@playwright/test';
import { scanFile } from './fixture.js';

async function preview(page, text) {
  await page.fill('#gamePrompt', text);
  await page.press('#gamePrompt', 'Enter');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
}
const state = page => page.evaluate(() => ({
  items: window.agcDebug.scenery.items,
  actions: window.agcDebug.gameplay.editor.definitions,
}));

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', scanFile([-12,0,-12,-12,0,12,12,0,12,12,0,-12], [0,1,2,0,2,3]));
  await expect(page.locator('#playState')).toHaveText('Walk ready');
});

test('a model action is a preview, preserves the current draft and follows removal and undo', async ({ page }) => {
  await preview(page, 'Add a lighthouse');
  await page.click('#applyPrompt');
  const before = await state(page);
  const draft = 'Add a palm tree';
  await page.fill('#gamePrompt', draft);
  await page.selectOption('#propAction', 'launchpad');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(await state(page)).toEqual(before);
  await page.click('#applyPrompt');
  await expect(page.locator('#gamePrompt')).toHaveValue(draft);
  await expect(page.locator('#propAction')).toHaveValue('launchpad');
  const changed = await state(page);
  expect(changed).toMatchObject({ items: before.items, actions: [{ type: 'launchpad', surface: true }] });
  await page.click('#sceneryRemove');
  expect(await state(page)).toEqual({ items: [], actions: [] });
  await page.click('#undoPrompt');
  expect(await state(page)).toEqual(changed);
  await preview(page, 'Mach den Turm zum Ziel');
  await page.click('#applyPrompt');
  expect((await state(page)).actions).toMatchObject([{ type: 'goal' }]);
  await page.click('#undoPrompt');
  expect(await state(page)).toEqual(changed);
});

test('creation and a role assigned in one prompt also undo together', async ({ page }) => {
  const before = await state(page);
  for (const text of ['Add a lighthouse and make it a checkpoint', 'Füge einen Leuchtturm als Checkpoint hinzu']) {
    await preview(page, text);
    expect(await state(page)).toEqual(before);
    await page.click('#applyPrompt');
    expect(await state(page)).toMatchObject({ items: [{ assetId: 'lighthouse-small-v1' }], actions: [{ type: 'checkpoint' }] });
    await page.click('#undoPrompt');
    expect(await state(page)).toEqual(before);
  }
});
