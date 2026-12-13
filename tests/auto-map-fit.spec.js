import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { roomFile, scanFile } from './fixture.js';

// Offset the scanner origin deliberately. At the original size the dense
// variant exceeds the per-cell budget, like a miniature photogrammetry scan.
function floor(width, segments = 1) {
  const positions = [], indices = [];
  const stride = segments + 1;
  for (let z = 0; z <= segments; z++) {
    for (let x = 0; x <= segments; x++) {
      positions.push(20 + width * (x / segments - .5), 3, 9 + width * (z / segments - .5));
      if (x === segments || z === segments) continue;
      const i = z * stride + x;
      indices.push(i, i + stride, i + stride + 1, i, i + stride + 1, i + 1);
    }
  }
  return scanFile(positions, indices);
}

async function save(page) {
  await expect(page.locator('#loadingOverlay')).toBeHidden();
  await expect(page.locator('#objectCount')).toHaveText('1');
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  return JSON.parse(await readFile(await (await download).path(), 'utf8'));
}

test('a dense miniature opens ready for prompts, undo and reopen preserve the original scale', async ({ page }) => {
  const file = floor(.875, 96);
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  await page.setInputFiles('#fileInput', file);
  await expect(page.locator('#projectStatus')).toContainText('Auto-scaled to 40 m');
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await expect(page.locator('#gamePrompt')).toBeEnabled();
  await expect(page.locator('#walkStatus')).toContainText('1600.0 m²');
  const fitted = await save(page);
  const model = fitted.objects[0];
  expect(model.source.sha256).toBe(createHash('sha256').update(file.buffer).digest('hex'));
  expect(model.transform.scale).toEqual(Array(3).fill(40 / .875));
  expect(model.initial.scale).toEqual([1, 1, 1]);
  expect(model.transform.position).toEqual(model.initial.position.map(n => n * (40 / .875)));
  expect(fitted.walk.spawn[1]).toBeCloseTo(.04);
  await page.fill('#gamePrompt', 'Make a game with two gems.');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  await expect(page.locator('#undoFitBtn')).toBeHidden();
  await page.click('#gameBtn');
  await expect(page.locator('#gameHudCount')).toContainText('0 / 2');
  await page.keyboard.press('Escape');
  await page.click('#undoPrompt');
  await page.click('#undoFitBtn');
  await expect(page.locator('#playState')).toHaveText('Check spawn');
  await expect(page.locator('#walkStatus')).toContainText('too dense');
  const restored = await save(page);
  expect(restored.objects[0].transform).toEqual(model.initial);
  expect(restored.walk.spawn).toBeNull();
  await page.reload();
  await page.setInputFiles('#projectInput', { name: 'tiny.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(restored)) });
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.setInputFiles('#projectScanInput', file);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await expect(page.locator('#fitScanBtn')).toBeVisible();
  await expect(page.locator('#undoFitBtn')).toBeHidden();
  expect((await save(page)).objects).toEqual(restored.objects);
});

test('a small scan with a valid start and a scan with retained gameplay keep their scale', async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', floor(2));
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await expect(page.locator('#fitScanBtn')).toBeVisible();
  expect((await save(page)).objects[0].transform.scale).toEqual([1, 1, 1]);
  await page.setInputFiles('#fileInput', roomFile());
  await expect(page.locator('#walkStatus')).toContainText('144.0 m²');
  await page.click('#starterBtn');
  await page.keyboard.press('Escape');
  const game = await save(page);
  expect(game.gameplay).toHaveLength(2);
  await page.setInputFiles('#fileInput', floor(.25));
  await page.click('#replaceDialog [value=keep]');
  await expect(page.locator('#playState')).toHaveText('Check spawn');
  const kept = await save(page);
  expect(kept.gameplay).toEqual(game.gameplay);
  expect(kept.objects[0].transform.scale).toEqual([1, 1, 1]);
});

test('resetting a fitted transform restores the imported scale until an explicit fit', async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', floor(.5));
  await expect(page.locator('#projectStatus')).toContainText('Auto-scaled to 40 m');
  await expect(page.locator('#undoFitBtn')).toBeVisible();
  await page.click('#resetTransformBtn');
  await expect(page.locator('#undoFitBtn')).toBeHidden();
  await expect(page.locator('#fitScanBtn')).toBeVisible();
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const restored = await save(page);
  expect(restored.objects[0].transform).toEqual(restored.objects[0].initial);
  expect(restored.walk.spawn).toBeNull();
  await page.click('#fitScanBtn');
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  expect((await save(page)).objects[0].transform.scale).toEqual([80, 80, 80]);
});

test('a vertical scan or excessive scale factor leaves the import unchanged and editable', async ({ page }) => {
  await page.goto('./');
  const wall = scanFile([0,0,0, .25,0,0, .25,.25,0], [0,1,2]);
  for (const [file, reason] of [[wall, 'No player start'], [floor(.001), 'outside the supported range']]) {
    await page.setInputFiles('#fileInput', file);
    await expect(page.locator('#projectStatus')).toContainText(reason);
    await expect(page.locator('#playState')).toHaveText('Check spawn');
    await expect(page.locator('#fitScanBtn')).toBeVisible();
    await expect(page.locator('#undoFitBtn')).toBeHidden();
    const model = (await save(page)).objects[0];
    expect(model.transform).toEqual(model.initial);
  }
});
