import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('rescue uses current edits after a cancelled download and failed browser writes', async ({ page }) => {
  await page.goto('./');
  const downloads = [];
  page.on('download', file => downloads.push(file));
  await page.evaluate(() => {
    const store = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && /^agc\.(draft|lastDownload)\.v1\./.test(key))
        throw new DOMException('Simulated full storage', 'QuotaExceededError');
      return store.call(this, key, value);
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download === 'scene.agc') {
        HTMLAnchorElement.prototype.click = click;
        this.addEventListener('click', event => event.preventDefault(), { once: true });
      }
      return click.call(this);
    };
  });
  await page.click('#addBoxBtn');
  const warning = page.locator('#rescueWarning');
  await expect(warning).toBeVisible();
  await page.click('#rescueDownload');
  await expect(page.locator('#projectStatus')).toContainText('No local backup was made');
  await page.click('#addBoxBtn');
  await page.click('#rescueMinimize');
  await expect(warning).toBeHidden();
  await page.click('#rescueMinimize');
  await expect(warning).toBeVisible();
  expect(downloads).toHaveLength(0);
  const pending = page.waitForEvent('download');
  await page.click('#rescueDownload');
  const file = await pending;
  expect(JSON.parse(await readFile(await file.path(), 'utf8')).objects).toHaveLength(2);
  await expect(page.locator('#projectStatus')).toContainText('No local backup was made');
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  expect(await page.evaluate(() => !dispatchEvent(new Event('beforeunload', {cancelable:true})))).toBe(true);
  expect(downloads).toHaveLength(1);
});
