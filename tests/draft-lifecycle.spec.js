import { test, expect } from '@playwright/test';

test.use({ acceptDownloads: false });

async function saveWithBlockedDownload(page) {
  const pending = page.waitForEvent('download');
  await page.click('#exportBtn');
  expect(await (await pending).failure()).toBeTruthy();
  await expect(page.locator('#saveState')).toHaveText('LOCAL');
}

async function expectGuard(page) {
  let warning;
  page.once('dialog', dialog => {
    warning = dialog.message();
    return dialog.dismiss();
  });
  await page.click('#newSceneBtn');
  expect(warning).toContain('Discard unsaved changes');
  await expect(page.locator('#objectCount')).toHaveText('1');
}

test('deleting the only download backup restores the guard without recreating the deleted file', async ({ page }) => {
  await page.goto('./');
  await page.click('#addBoxBtn');
  await saveWithBlockedDownload(page);
  await page.click('#draftsBtn');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#draftList').getByText('Delete', { exact: true }).click();
  await expect(page.locator('#draftList')).toHaveText('No saved drafts yet.');
  await page.click('#draftsClose');
  await expectGuard(page);
  await page.click('#draftsBtn');
  await expect(page.locator('#draftList')).toHaveText('No saved drafts yet.');
  await page.click('#draftsClose');
  await page.click('#addBoxBtn');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
});

test('a different tab turning off backups protects an unconfirmed save on the source tab', async ({ page, context }) => {
  await page.goto('./');
  await page.click('#addBoxBtn');
  await saveWithBlockedDownload(page);
  const other = await context.newPage();
  await other.goto('./');
  await other.click('#draftsBtn');
  await other.locator('#draftsEnabled').uncheck();
  await expect(page.locator('#draftsBtn')).toHaveText('Drafts off');
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  await expect(other.locator('#saveState')).toHaveText('LOCAL');
  await expectGuard(page);
  await other.locator('#draftsEnabled').check();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
});

test('a malformed timestamp on a legacy download leaves all valid scenes recoverable', async ({ page }) => {
  await page.goto('./');
  await page.click('#addBoxBtn');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('agc.draft.'));
    const { project } = JSON.parse(localStorage[key]);
    project.objects[0].name = 'Older scene';
    localStorage['agc.lastDownload.v1'] = JSON.stringify({ project, time: { toString: null } });
  });
  await page.click('#draftsBtn');
  const list = page.locator('#draftList');
  await expect(list).toContainText('Test box 1');
  await expect(list.getByRole('button', { name: 'Recover copy' })).toBeEnabled();
  await list.getByRole('button', { name: 'Recover copy' }).click();
  await page.click('#discardChange');
  await expect(page.locator('#objectName')).toHaveValue('Older scene');
});

test('untrusted drafts with key-like values cannot expose those values in the list or editor', async ({ page }) => {
  await page.goto('./');
  await page.click('#addBoxBtn');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const marker = 'sk-' + 'synthetic-placeholder-only';
  await page.evaluate(marker => {
    const key = Object.keys(localStorage).find(key => key.startsWith('agc.draft.'));
    const { project } = JSON.parse(localStorage[key]);
    project.objects[0].name = marker;
    localStorage['agc.draft.v1.invalid'] = JSON.stringify({ project, time: Date.now() });
  }, marker);
  await page.click('#draftsBtn');
  const list = page.locator('#draftList');
  await expect(list).toContainText('Test box 1');
  await expect(list).not.toContainText(marker);
  const invalid = list.locator('div').filter({ hasText: 'Unreadable draft' });
  await expect(invalid.getByText('Restore', { exact: true })).toBeDisabled();
  await expect(invalid.getByText('Delete', { exact: true })).toBeEnabled();
});
