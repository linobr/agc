import { advanced } from './fixture.js';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PLAYABLE_TEMPLATE_MARKER, readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES } from '../src/project.js';

const template = '<script type="application/json" id="agcOfflineGame">' + PLAYABLE_TEMPLATE_MARKER + '</script>';
const player = '**/assets/agc-playable-template.html';

async function delayExport(page) {
  const downloads = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  const { promise: started, resolve: begin } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  let calls = 0;
  await page.route(player, async route => {
    if (++calls === 1) {
      begin();
      await held;
    }
    await route.fulfill({ contentType: 'text/html', body: template }).catch(() => {});
  });
  await page.click('#exportPlayableBtn');
  await started;
  return { downloads, release };
}

test('a delayed export never downloads the previous scan or replaces new scene status', async ({ page }) => {
  const { downloads, release } = await delayExport(page);
  await page.click('#newSceneBtn');
  await expect(page.locator('#objectCount')).toHaveText('0');
  await expect(page.locator('#cancelExport')).toBeHidden();
  release();
  await expect(page.locator('#projectStatus')).toContainText('New scene');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  expect(downloads).toEqual([]);
});

test('editing gameplay during export stops the old ZIP and a retry contains the edited game', async ({ page }) => {
  const { downloads, release } = await delayExport(page);
  await advanced(page, 'gamePanel');
  await page.selectOption('#gameObjectSelect', { index: 1 });
  await page.fill('#gameName', 'Forest prize');
  await page.press('#gameName', 'Tab');
  release();
  await expect(page.locator('#projectStatus')).toContainText('Scene changed');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  const finished = page.waitForEvent('download');
  await page.click('#exportPlayableBtn');
  const zip = await readFile(await (await finished).path());
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  const html = zip.toString('utf8', start, start + zip.readUInt32LE(18));
  const data = readPlayableData(html.split('>')[1].split('<')[0], MAX_PROJECT_BYTES);
  expect(JSON.parse(new TextDecoder().decode(data.project)).gameplay.map(o => o.name)).toContain('Forest prize');
  expect(downloads).toEqual(['agc-playable.zip']);
});

test('cancelling a slow export allows an immediate retry, including after a tool change', async ({ page }) => {
  const { downloads, release } = await delayExport(page);
  await page.click('#cancelExport');
  await expect(page.locator('#projectStatus')).toContainText('Export cancelled');
  await expect(page.locator('#exportPlayableBtn')).toBeFocused();
  await page.click('[data-tool="rotate"]');
  const finished = page.waitForEvent('download');
  await page.click('#exportPlayableBtn');
  release();
  await finished;
  await expect(page.locator('#projectStatus')).toContainText('Unzip');
  await expect(page.locator('#cancelExport')).toBeHidden();
  expect(downloads).toEqual(['agc-playable.zip']);
});

test('crop previews cannot be mistaken for redaction when sharing the original scan', async ({ page }) => {
  let requests = 0;
  await page.route(player, route => { requests++; return route.abort(); });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await advanced(page, 'scanPanel');
  await page.click('#cropStart');
  await page.click('#cropPreview');
  await expect(page.locator('#cropCancelPreview')).toBeVisible();
  await page.click('#exportPlayableBtn');
  await expect(page.locator('#projectStatus')).toContainText('full original scan');
  await expect(page.locator('#cropCancelPreview')).toBeFocused();
  await page.click('#cropKeep');
  await expect(page.locator('#exportNote')).toContainText('even areas removed by cropping');
  await expect(page.locator('#exportNote')).toBeVisible();
  expect(requests).toBe(0);
});

test('a stalled player request times out and leaves the export available again', async ({ page }) => {
  await page.clock.install();
  const { downloads, release } = await delayExport(page);
  await page.clock.fastForward(31_000);
  await expect(page.locator('#projectStatus')).toContainText('timed out');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  release();
  expect(downloads).toEqual([]);
});
