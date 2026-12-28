import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { advanced, roomFile, stepFile } from './fixture.js';

async function save(page, selector = '#exportBtn') {
  const dl = page.waitForEvent('download');
  await page.locator(selector).click();
  return readFile(await (await dl).path());
}

async function openRoom(page) {
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
}

test('project change protects unsaved work and offers a downloadable copy', async ({page}) => {
  await page.goto('./');
  const empty = { name: 'empty.agc', mimeType: 'application/json', buffer: await save(page) };
  await page.locator('#addBoxBtn').click();
  await page.locator('#projectInput').setInputFiles(empty);
  await expect(page.locator('#cancelChange')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#projectStatus')).toContainText('unchanged');
  await expect(page.locator('#objectCount')).toHaveText('1');
  await page.locator('#projectInput').setInputFiles(empty);
  const backup = JSON.parse(await save(page, '#saveChange'));
  expect(backup.objects[0].name).toBe('Test box 1');
  await expect(page.locator('#objectCount')).toHaveText('1');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  await page.locator('#finishChange').click();
  await expect(page.locator('#objectCount')).toHaveText('0');
  await expect(page.locator('#recoverDraft')).toBeHidden();
});

test('discarding changes during scan replacement resets walk settings in the saved project', async ({ page }) => {
  await openRoom(page);
  await advanced(page, 'walkPanel');
  await page.fill('#walkSlope', '10');
  await page.press('#walkSlope', 'Tab');
  await page.setInputFiles('#fileInput', { ...stepFile(), name: 'steps.glb' });
  await page.click('#discardChange');
  await expect(page.locator('#projectName')).toHaveText('steps');
  await expect(page.locator('#walkSlope')).toHaveValue('40');
  await expect(page.locator('#saveState')).toHaveText('LOCAL');
  expect(JSON.parse(await save(page)).walk.slope).toBe(40);
});

test('a scan with a test box offers a fresh start even without gameplay', async ({ page }) => {
  await openRoom(page);
  await page.click('#addBoxBtn');
  const replacement = { ...stepFile(), name: 'steps.glb' };
  await page.setInputFiles('#fileInput', replacement);
  await page.click('#replaceDialog [value=cancel]');
  await expect(page.locator('#fileInput')).toHaveValue('');
  await expect(page.locator('#objectCount')).toHaveText('2');
  await page.setInputFiles('#fileInput', replacement);
  await page.click('#replaceDialog [value=fresh]');
  await expect(page.locator('#projectName')).toHaveText('steps');
  await expect(page.locator('#objectCount')).toHaveText('1');
  await expect(page.locator('#saveState')).toHaveText('LOCAL');
  expect(JSON.parse(await save(page)).objects.map(o => o.kind)).toEqual(['model']);
});

test('draft restores a changed game after reload, requiring the correct GLB', async ({page}) => {
  await openRoom(page);
  await advanced(page, 'gamePanel');
  await page.locator('#addCollectible').click();
  // The label may still refer to this first save while the goal is pending.
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  await page.locator('#addGoal').click();
  await page.click('#promptTab');
  await page.locator('#gamePrompt').fill('private words only, no preview');
  const readDraft = () => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('agc.draft.')))));
  await expect.poll(async () => (await readDraft())?.project.gameplay.map(o => o.type)).toEqual(['collectible', 'goal']);
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const draft = await readDraft();
  expect(draft.project.gameplay).toHaveLength(2);
  expect(Object.keys(draft.project.objects[0].source).sort()).toEqual(['byteLength', 'fileName', 'sha256']);
  expect(JSON.stringify(draft)).not.toContain('private words');
  await page.reload();
  await page.locator('#recoverDraft').click();
  await page.getByRole('button', { name:'Restore', exact: true }).click();
  await expect(page.locator('#projectStatus')).toContainText('Choose original GLB');
  const wrong = roomFile();
  wrong.buffer[wrong.buffer.length - 1] ^= 1;
  await page.locator('#projectScanInput').setInputFiles(wrong);
  await expect(page.locator('#projectStatus')).toContainText('checksum does not match');
  await page.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(page.locator('#projectStatus')).toContainText('Draft restored');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  expect(JSON.parse(await save(page)).gameplay).toEqual(draft.project.gameplay);
  await expect(page.locator('#saveState')).toHaveText('LOCAL');
  await page.reload();
  await expect(page.locator('#recoverDraft')).toBeHidden();
});

test('blocked browser storage leaves the unsaved change guard and manual download working', async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('disabled'); } }));
  await page.goto('./');
  const empty = await save(page);
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft unavailable');
  await page.locator('#projectInput').setInputFiles({name:'empty.agc', mimeType:'application/json', buffer:empty});
  await page.locator('#cancelChange').click();
  expect(JSON.parse(await save(page)).objects).toHaveLength(1);
});

test('draft can be disabled, and never leaks edits into a second tab', async ({page}) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const other = await page.context().newPage();
  await other.goto('./');
  await expect(other.locator('#objectCount')).toHaveText('0');
  await expect(other.locator('#recoverDraft')).toBeVisible();
  await other.close();
  await page.locator('#draftsBtn').click();
  await page.locator('#draftsEnabled').uncheck();
  await page.locator('#draftsClose').click();
  await page.reload();
  await expect(page.locator('#recoverDraft')).toBeHidden();
  await expect(page.locator('#draftsBtn')).toHaveText('Drafts off');
});

test('timed game can expire, restart and return to classic with sound off', async ({page}) => {
  await page.goto('./');
  await page.locator('#tryIslandBtn').click();
  await page.locator('#gameMode').selectOption('30');
  await page.locator('#gameBtn').click();
  await expect(page.locator('#gameHudTime')).toContainText('s left');
  await expect(page.locator('#gameSound')).toHaveAttribute('aria-pressed','false');
  await page.locator('#gameSound').click();
  await expect(page.locator('#gameSound')).toHaveAttribute('aria-pressed','true');
  await page.evaluate(() => { window.agcDebug.gameplay.session.started -= 31000; });
  await expect(page.locator('#gameResult')).toHaveText('Time’s up!');
  await expect(page.locator('#gameWin')).toBeVisible();
  await page.locator('#gameWinRestart').click();
  await expect(page.locator('#gameWin')).toBeHidden();
  await expect(page.locator('#gameHudTime')).toContainText('s left');
  await page.keyboard.press('Escape');
  await page.locator('#gameMode').selectOption('0');
  await page.locator('#gameBtn').click();
  await expect(page.locator('#gameHudTime')).toContainText('Time:');
  await expect(page.locator('#gameSound')).toHaveAttribute('aria-pressed','false');
});

test('moonlight preview is local, reversible and only committed settings use v7', async ({page}) => {
  const sent = [];
  page.on('request', request => {
    if (request.method() === 'POST') sent.push(request.url());
  });
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: true } }));
  await page.goto('./');
  await page.locator('#tryIslandBtn').click();
  await page.locator('#gamePrompt').fill('Verwandle die Umgebung in eine Nachtlandschaft.');
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('moonlight');
  const previous = JSON.parse(await save(page));
  expect(previous.version).toBeLessThan(7);
  await page.locator('#applyPrompt').click();
  const next = JSON.parse(await save(page));
  expect(next.version).toBe(7);
  expect(next.presentation.lighting).toBe('moonlight');
  expect(next.gameplay).toEqual(previous.gameplay);
  await page.locator('#undoPrompt').click();
  await expect(page.locator('#lightingMode')).toHaveValue(previous.presentation.lighting);
  expect(sent).toEqual([]);
});

test('two tabs restoring the same draft fork their work after a change', async ({page}) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const second = await page.context().newPage();
  await second.goto('./');
  await second.locator('#recoverDraft').click();
  await second.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(second.locator('#projectStatus')).toContainText('Draft restored');
  await page.locator('#addBoxBtn').click();
  const sizes = () => page.evaluate(() => Object.keys(localStorage)
    .filter(k => k.startsWith('agc.draft.')).map(k => JSON.parse(localStorage[k]).project.objects.length).sort());
  await expect.poll(sizes).toEqual([1,2]);
  await second.close();
});

test('a cancelled project download leaves one recoverable copy, separate from subsequent edits', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await save(page);
  await page.locator('#addBoxBtn').click();
  // Browsers do not report cancellation to the editor.
  await page.evaluate(() => document.addEventListener('click', event => {
    if (event.target.download === 'scene.agc') event.preventDefault();
  }, true));
  await page.locator('#exportBtn').click();
  // The backup commits independently of the cancelled file download.
  await expect(page.locator('#projectStatus')).toContainText('Local backup saved.');
  await page.reload();
  await expect(page.locator('#recoverDraft')).toBeHidden();
  await page.locator('#draftsBtn').click();
  await expect(page.locator('#draftList > div')).toHaveCount(1);
  await page.getByRole('button', { name: 'Recover copy' }).click();
  await expect(page.locator('#objectCount')).toHaveText('2');
  await page.locator('#addBoxBtn').click();
  await page.locator('#draftsBtn').click();
  const sizes = await page.evaluate(() => Object.keys(localStorage)
    .filter(k => k.startsWith('agc.draft.') || k.startsWith('agc.lastDownload.'))
    .map(k => JSON.parse(localStorage[k]).project.objects.length).sort());
  expect(sizes).toEqual([2, 3]);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#draftList').getByText('Delete', { exact: true }).click();
  await expect(page.locator('#draftList')).not.toContainText('Last download');
  await page.reload();
  await expect(page.locator('#recoverDraft')).toBeVisible();
});

test('turning off drafts in one tab also stops the other tab and clears the download copy', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await save(page);
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const other = await page.context().newPage();
  await other.goto('./');
  await other.locator('#draftsBtn').click();
  await other.locator('#draftsEnabled').uncheck();
  await expect(page.locator('#draftsBtn')).toHaveText('Drafts off');
  await page.locator('#addBoxBtn').click();
  expect(JSON.parse(await save(page)).objects).toHaveLength(3);
  await page.reload();
  await page.locator('#draftsBtn').click();
  await expect(page.locator('#draftList')).toHaveText('No saved drafts yet.');
  await other.close();
});

test('deleting a draft elsewhere keeps it deleted until the scene changes again', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const other = await page.context().newPage();
  await other.goto('./');
  await other.locator('#recoverDraft').click();
  other.once('dialog', dialog => dialog.accept());
  await other.locator('#draftList').getByText('Delete', { exact: true }).click();
  await page.locator('#draftsBtn').click();
  await expect(page.locator('#draftList')).toHaveText('No saved drafts yet.');
  await expect(page.locator('#saveState')).toHaveText('EDITED');
  await page.locator('#draftsClose').click();
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  await other.close();
});

test('a changed draft in another tab must be reviewed before restoring', async ({ page }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const other = await page.context().newPage();
  await other.goto('./');
  await other.locator('#recoverDraft').click();
  await page.locator('#addBoxBtn').click();
  await page.locator('#draftsBtn').click();
  await other.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(other.locator('#draftList')).toContainText('changed in another tab');
  await expect(other.locator('#objectCount')).toHaveText('0');
  await other.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(other.locator('#objectCount')).toHaveText('2');
  await other.close();
});

// Browser download cancellation is invisible to an anchor click. Exercise it
// with real Chromium download rejection and isolated, synthetic scenes.
test.describe('download safeguards', () => {
  test.use({ acceptDownloads: false });
  async function blocked(page, button) {
    const pending = page.waitForEvent('download');
    await page.locator(button).click();
    expect(await (await pending).failure()).toBeTruthy();
    if (button === '#exportBtn')
      await expect(page.locator('#projectStatus')).toContainText(/Local backup saved|No local backup/);
  }

  test('saving a different scene in this tab preserves the previous download backup', async ({ page }) => {
    await page.goto('./');
    await page.click('#addBoxBtn');
    await blocked(page, '#exportBtn');
    await page.click('#newSceneBtn');
    await expect(page.locator('#objectCount')).toHaveText('0');
    await page.click('#addBoxBtn');
    await page.click('#addBoxBtn');
    await blocked(page, '#exportBtn');
    const sizes = await page.evaluate(() => Object.keys(localStorage)
      .filter(key => key.startsWith('agc.lastDownload.'))
      .map(key => JSON.parse(localStorage.getItem(key)).project.objects.length).sort());
    expect(sizes).toEqual([1, 2]);
    await page.click('#draftsBtn');
    await expect(page.getByRole('button', { name:'Recover copy' })).toHaveCount(2);
  });

  for (const [object, button] of [['a test box', '#addBoxBtn'], ['gameplay', '#addCollectible']]) {
    test(`keeping ${object} on a new scan preserves the prior backup and drafts the new scene`, async ({ page }) => {
      await openRoom(page);
      if (button === '#addCollectible') await advanced(page, 'gamePanel');
      await page.click(button);
      await blocked(page, '#exportBtn');
      await page.setInputFiles('#fileInput', { ...stepFile(), name: 'steps.glb' });
      await page.click('#replaceDialog [value=keep]');
      await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
      const draft = await page.evaluate(() => {
        const key = Object.keys(localStorage).find(k => k.startsWith('agc.draft.'));
        return JSON.parse(localStorage[key]).project;
      });
      expect(draft.objects.find(o => o.kind === 'model').source.fileName).toBe('steps.glb');
      if (button === '#addBoxBtn') expect(draft.objects.some(o => o.kind === 'primitive')).toBe(true);
      else expect(draft.gameplay.map(o => o.type)).toEqual(['collectible']);
      await blocked(page, '#exportBtn');
      await blocked(page, '#exportBtn');
      await page.click('#draftsBtn');
      await expect(page.getByRole('button', { name: 'Recover copy' })).toHaveCount(2);
      await page.locator('#draftList > div').filter({ hasText: 'generated-scan' }).getByRole('button', { name: 'Recover copy' }).click();
      await expect(page.locator('#projectStatus')).toContainText('Choose original GLB: generated-scan.glb');
      await page.setInputFiles('#projectScanInput', roomFile());
      await expect(page.locator('#projectStatus')).toContainText('Draft restored');
    });
  }

  test('another tab cannot replace my only download backup', async ({ page, context }) => {
    await page.goto('./');
    await page.locator('#addBoxBtn').click();
    await blocked(page, '#exportBtn');
    const other = await context.newPage();
    await other.goto('./');
    await other.locator('#addBoxBtn').click();
    await other.locator('#addBoxBtn').click();
    await blocked(other, '#exportBtn');
    await page.reload();
    await page.locator('#draftsBtn').click();
    const copies = page.locator('#draftList > div').filter({ hasText: 'Last download' });
    await expect(copies).toHaveCount(2);
    await copies.last().getByText('Recover copy').click();
    await expect(page.locator('#objectCount')).toHaveText('1');
    await blocked(page, '#exportBtn');
    await page.locator('#draftsBtn').click();
    await expect(copies).toHaveCount(2);
    await page.locator('#draftsEnabled').uncheck();
    await expect(copies).toHaveCount(0);
    await other.close();
  });

  test('save before replacing a scan requires confirmation and preserves a backup', async ({ page }) => {
    await openRoom(page);
    await advanced(page, 'gamePanel');
    await page.locator('#addCollectible').click();
    await page.locator('#fileInput').setInputFiles({ ...roomFile(), name: 'other.glb' });
    await blocked(page, '#saveBeforeScan');
    const dialog = page.locator('#replaceDialog');
    await expect(dialog.locator('[value=fresh]')).toBeDisabled();
    await expect(dialog.locator('[value=keep]')).toBeDisabled();
    await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#fileInput')).toHaveValue('');
    await expect(page.locator('#gameCount')).toHaveText('1/100');
    await page.locator('#fileInput').setInputFiles({ ...roomFile(), name: 'other.glb' });
    await dialog.locator('[value=fresh]').click();
    await expect(page.locator('#projectName')).toHaveText('other');
    await page.locator('#draftsBtn').click();
    await page.getByRole('button', { name: 'Recover copy' }).click();
    await expect(page.locator('#chooseProjectScan')).toBeVisible();
    await page.locator('#projectScanInput').setInputFiles(roomFile());
    await expect(page.locator('#gameCount')).toHaveText('1/100');
  });

  test('quota failure keeps the previous draft and the current scene protected until storage recovers', async ({ page }) => {
    await page.goto('./');
    await page.locator('#addBoxBtn').click();
    await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('agc.')) throw new DOMException('Quota', 'QuotaExceededError');
        return write.call(this, key, value);
      };
      window.restoreStorage = () => { Storage.prototype.setItem = write; };
    });
    const count = () => page.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage)
      .find(key => key.startsWith('agc.draft.'))]).project.objects.length);
    await page.locator('#addBoxBtn').click();
    await blocked(page, '#exportBtn');
    await expect(page.locator('#draftsBtn')).toHaveText('Draft unavailable');
    expect(await count()).toBe(1);
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#newSceneBtn').click();
    await expect(page.locator('#objectCount')).toHaveText('2');
    await page.evaluate(() => window.restoreStorage());
    await page.locator('#draftsBtn').click();
    expect(await count()).toBe(2);
  });
});

test('a delayed scan restore rechecks its source after the file picker', async ({ page, context }) => {
  await openRoom(page);
  await advanced(page, 'gamePanel');
  await page.locator('#addCollectible').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const other = await context.newPage();
  await other.goto('./');
  await other.locator('#recoverDraft').click();
  await other.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(other.locator('#chooseProjectScan')).toBeVisible();
  await page.locator('#addGoal').click();
  await page.locator('#draftsBtn').click();
  await other.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(other.locator('#projectStatus')).toContainText('another tab');
  await expect(other.locator('#objectCount')).toHaveText('0');
  await expect(other.locator('#chooseProjectScan')).toBeHidden();
  await other.close();
});

test('a draft changing during the unsaved dialog leaves the previous scene and draft intact', async ({ page, context }) => {
  await page.goto('./');
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const other = await context.newPage();
  await other.goto('./');
  await other.locator('#addBoxBtn').click();
  await advanced(other, 'objectPanel');
  await other.locator('#objectName').fill('Other work');
  await other.locator('#draftsBtn').click();
  await other.locator('#draftList > div').filter({ hasText: 'Test box 1' }).getByText('Restore').click();
  await expect(other.locator('#unsavedDialog')).toBeVisible();
  await page.locator('#addBoxBtn').click();
  await page.locator('#draftsBtn').click();
  await other.locator('#discardChange').click();
  await expect(other.locator('#projectStatus')).toContainText('another tab');
  await expect(other.locator('#projectName')).toHaveText('Other work');
  await expect(other.locator('#draftsBtn')).toHaveText('Draft saved');
  await other.close();
});

test('reloading while typing in a scene field commits through normal validation', async ({ page }) => {
  await openRoom(page);
  await advanced(page, 'objectPanel');
  await page.locator('#objectName').fill('Unfinished title');
  await expect(page.locator('#objectName')).toBeFocused();
  await page.reload();
  await page.locator('#recoverDraft').click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(page.locator('#projectName')).toHaveText('Unfinished title');
});
