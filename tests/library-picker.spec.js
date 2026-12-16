import { expect, test } from '@playwright/test';
import { ALL_MODELS, LIBRARY } from '../src/asset-catalog.mjs';

async function openPicker(page, draft = '') {
  await page.route('**/api/**', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  if (draft) await page.fill('#firstIdea', draft);
  await page.click('#ideaPlus');
  await page.click('#openLibrary');
  await expect(page.locator('#librarySearch')).toBeFocused();
}

test('filtering, paging and resetting preserve a removable selection without fetching library GLBs', async ({ page }) => {
  const requests = [];
  page.on('request', req => { if (/\/(kenney|cozy|library)\/.*\.glb$/.test(req.url()) || req.method() === 'POST') requests.push(req.url()); });
  await openPicker(page);
  const filter = page.locator('#libraryCollection');
  const cards = page.locator('#modelCards button');
  await filter.selectOption('Grab3D');
  const grab = LIBRARY.filter(model => /^(library|cozy)\//.test(model.file));
  await expect(page.locator('#libraryCount')).toHaveText('1–24 of ' + grab.length + ' models');
  await cards.first().click();
  await page.click('#libraryNext');
  await expect(page.locator('#libraryCount')).toContainText('25–48');
  await cards.first().click();
  await filter.selectOption('Kenney');
  await expect(page.locator('#libraryCount')).toContainText('1–24');
  await filter.selectOption('furniture-kit');
  await page.fill('#librarySearch', 'desk chair');
  const chair = page.locator('#modelCards [data-model="kenney-furniture-kit-chairdesk-v1"]');
  await expect(chair).toHaveAccessibleName('Desk chair, Kenney · Furniture Kit');
  await chair.click();
  await page.fill('#librarySearch', 'unknownmodelname');
  await page.click('#libraryReset');
  await expect(filter).toHaveValue('');
  await expect(page.locator('#libraryTotal')).toHaveText('3 of 8');
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#libraryPicks button').first().press('Enter');
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#libraryPicks button').first()).toBeFocused();
  await page.click('#libraryClear');
  await expect(page.locator('#librarySearch')).toBeFocused();
  await expect(page.locator('#libraryTray')).toBeHidden();
  await expect(page.locator('#insertModels')).toBeDisabled();
  expect(requests).toEqual([]);
});

test('duplicate names retain both chosen variants across visits and insertion', async ({ page }) => {
  await openPicker(page);
  const variants = ['kenney-space-kit-desk-chair-v1', 'kenney-furniture-kit-chairdesk-v1'];
  for (const [index, id] of variants.entries()) {
    if (index) {
      await page.click('#ideaPlus');
      await page.click('#openLibrary');
    }
    await page.fill('#librarySearch', 'desk chair');
    await page.click('#modelCards [data-model="' + id + '"]');
    await page.click('#insertModels');
  }
  await expect(page.locator('#firstIdea')).toHaveValue('Add a desk chair and a desk chair');
  await page.press('#firstIdea', 'Enter');
  await page.click('#applyPrompt');
  expect(await page.evaluate(() => window.agcDebug.scenery.items.map(item => item.assetId))).toEqual(variants);
});

test('small screens keep the search and selection controls reachable and respect the existing draft count', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 540 });
  await openPicker(page, 'Add eight trees');
  await page.locator('#modelCards button').last().click();
  await expect(page.locator('#libraryNote')).toContainText('eight models');
  await expect(page.locator('#insertModels')).toBeDisabled();
  for (const id of ['libraryCollection', 'libraryClear', 'replaceModels', 'insertModels']) {
    await expect(page.locator('#' + id)).toBeInViewport();
  }
  expect(await page.locator('#modelLibrary').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#firstIdea')).toHaveValue('Add eight trees');
});

test('online packs are opt-in, use local thumbnails and keep distinct models in the tray', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 680 });
  const remote = [];
  await page.route(/^https:/, route => { remote.push(route.request().url()); return route.abort(); });
  await openPicker(page);
  const online = page.getByRole('checkbox', { name: 'Include online models' });
  const filter = page.locator('#libraryCollection');
  await expect(online).not.toBeChecked();
  await expect(filter.locator('option[value="cube-pets"]')).toHaveCount(0);
  await online.check();
  await expect(page.locator('#libraryCount')).toContainText(ALL_MODELS.length + ' models');
  await filter.selectOption('online');
  await expect(page.locator('#libraryCount')).toContainText((ALL_MODELS.length - LIBRARY.length) + ' models');
  await page.fill('#librarySearch', 'dog');
  for (const pack of ['cube-pets', 'prototype-kit']) {
    await filter.selectOption(pack);
    const card = page.locator('#modelCards [data-model="online-' + pack + '-animal-dog-v1"]');
    await expect(card).toHaveAccessibleName(/Dog, Kenney .*Online download/);
    await expect(card.locator('small')).toHaveText(/Online/);
    await expect.poll(() => card.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await card.click();
  }
  await online.uncheck();
  await expect(filter).toHaveValue('');
  await expect(page.locator('#libraryTotal')).toHaveText('2 of 8');
  await page.getByRole('button', { name: /Remove Dog, Kenney · Cube Pets/ }).click();
  await expect(page.locator('#libraryNote')).toContainText('GitHub');
  await page.click('#insertModels');
  await expect(page.locator('#firstIdea')).toHaveValue('Add a dog');
  await page.click('#ideaPlus');
  await page.click('#openLibrary');
  await expect(online).not.toBeChecked();
  await page.keyboard.press('Escape');
  page.once('dialog', dialog => dialog.dismiss());
  await page.press('#firstIdea', 'Enter');
  await expect(page.locator('#promptStatus')).toContainText(/cancel/i);
  expect(remote).toEqual([]);
  await page.context().setOffline(true);
  page.once('dialog', dialog => dialog.accept());
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Could not load');
  expect(remote).toEqual([ALL_MODELS.find(m => m.id === 'online-prototype-kit-animal-dog-v1').source]);
});

test('online picks require an explicit replacement for an incompatible prompt', async ({ page }) => {
  const draft = 'Make it night and add a guard';
  await page.setViewportSize({ width: 320, height: 540 });
  await openPicker(page, draft);
  await page.check('#libraryOnline');
  await page.selectOption('#libraryCollection', 'car-kit');
  await page.fill('#librarySearch', 'ambulance');
  await page.click('#modelCards [data-model="online-car-kit-ambulance-v1"]');
  await expect(page.locator('#libraryNote')).toContainText('Replace draft');
  await expect(page.locator('#insertModels')).toBeDisabled();
  await expect(page.locator('#replaceModels')).toBeInViewport();
  await expect(page.locator('#firstIdea')).toHaveValue(draft);
  await page.click('#replaceModels');
  await expect(page.locator('#firstIdea')).toHaveValue('Add an ambulance');
});
