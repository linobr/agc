import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ASSETS } from '../src/asset-catalog.mjs';
import { scanFile } from './fixture.js';

const collection = 'Add a lighthouse, a palm tree and a fire pit';
const placed = page => page.evaluate(() => window.agcDebug.scenery.items);
const floor = () => scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]);

async function island(page) {
  const posts = [], models = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.method() === 'POST') posts.push(request.url());
    if (request.url().includes('/library/') && request.url().endsWith('.glb')) models.push(request.url());
  });
  await page.route('**/api/**', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gamePrompt')).toBeVisible();
  return { posts, models, errors };
}

async function send(page, text) {
  await page.fill('#gamePrompt', text);
  await page.press('#gamePrompt', 'Enter');
}

test('a searchable library fills the composer and a German retry reuses the same three models on Pine Island', async ({ page }) => {
  const { models, posts, errors } = await island(page);
  const before = await page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
  await page.click('#promptPlus');
  await page.click('#openLibrary');
  const cards = page.locator('#modelCards button');
  await expect(cards).toHaveCount(ASSETS.length);
  await expect(page.locator('#insertModels')).toBeDisabled();
  await page.fill('#librarySearch', 'Quatsch');
  await expect(page.locator('#libraryEmpty')).toBeVisible();
  for (const [query, name] of [['Leuchtturm', 'Lighthouse'], ['palme', 'Palm tree'], ['fire pit', 'Fire pit']]) {
    await page.fill('#librarySearch', query);
    // Several packs may contain the same model. Keep the original exact match first.
    await expect(cards.first()).toBeVisible();
    await expect(cards.first()).toHaveText(name);
    await cards.first().click();
    await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
  }
  await page.click('#insertModels');
  await expect(page.locator('#modelLibrary')).not.toBeVisible();
  await expect(page.locator('#gamePrompt')).toHaveValue(collection);
  expect(models).toHaveLength(0);
  await page.press('#gamePrompt', 'Enter');
  await expect(page.locator('#promptStatus')).toContainText('1 lighthouse, 1 palm tree, 1 fire pit');
  expect(await placed(page)).toEqual([]);
  expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(3);
  await page.click('#cancelPrompt');
  await send(page, 'Platziere einen Leuchtturm, eine Palme und eine Feuerstelle.');
  await page.click('#applyPrompt');
  const placedModels = await placed(page);
  expect(placedModels.map(o => o.assetId)).toEqual(['lighthouse-small-v1', 'palm-tree-v1', 'fire-pit-v1']);
  expect(models).toHaveLength(3);
  await page.click('#undoPrompt');
  expect(await placed(page)).toEqual([]);
  await page.click('#redoPrompt');
  expect(await placed(page)).toEqual(placedModels);
  await send(page, 'Mach den Turm kleiner.');
  await page.click('#applyPrompt');
  expect((await placed(page)).map(o => o.scale)).toEqual([.8, 1, 1]);
  await send(page, 'Turn it');
  await page.click('#applyPrompt');
  expect((await placed(page))[0].yaw).not.toEqual(placedModels[0].yaw);
  expect((await placed(page)).slice(1)).toEqual(placedModels.slice(1));
  expect(await page.evaluate(() => window.agcDebug.gameplay.editor.definitions)).toEqual(before);
  expect({ posts, errors }).toEqual({ posts: [], errors: [] });
});

test('the picker works on a small screen and leaves draft text alone on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 680 });
  await page.goto('./');
  await page.fill('#firstIdea', 'Keep this draft');
  await page.click('#ideaPlus');
  await page.click('#openLibrary');
  await expect(page.locator('#insertModels')).toBeInViewport();
  await page.locator('#modelCards button').last().click();
  await expect(page.locator('#modelCards button').last()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('#firstIdea')).toHaveValue('Keep this draft');
  await page.click('#ideaPlus');
  await page.click('#openLibrary');
  await page.locator('#modelCards button').first().click();
  await expect(page.locator('#insertModels')).toHaveText('Add to prompt (1)');
  await page.click('#replaceModels');
  await expect(page.locator('#firstIdea')).toHaveValue('Add a lighthouse');
  await page.press('#firstIdea', 'Enter');
  await expect(page.locator('#promptStatus')).toContainText('1 lighthouse');
  expect(await placed(page)).toEqual([]);
});

test('category choices and named follow-ups never silently pick the wrong model', async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', floor());
  await page.fill('#gamePrompt', 'Add a tower');
  await expect(page.locator('#modelSuggestions button')).toHaveCount(3);
  await expect(page.locator('#modelSuggestions button').first()).toHaveText('Tower');
  await page.locator('#modelSuggestions button').filter({ hasText: 'Stone tower' }).click();
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a stone tower');
  await send(page, 'Add a stone tower and a lighthouse');
  await page.click('#applyPrompt');
  await send(page, 'Mach den Turm kleiner');
  await expect(page.locator('#promptStatus')).toContainText('Which one?');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  const choices = page.locator('#promptChoices button');
  await expect(choices).toHaveText(['Stone tower 1', 'Lighthouse 2']);
  await choices.last().click();
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  await page.click('#cancelPrompt');
  expect((await placed(page)).map(o => o.scale)).toEqual([1, 1]);
  await send(page, 'Make the stone tower 1 smaller');
  await page.click('#applyPrompt');
  expect((await placed(page)).map(o => o.scale)).toEqual([.8, 1]);
});

test('cancel and corrupt responses leave no staged change or broken project replacement', async ({ page }) => {
  const { errors, posts } = await island(page);
  let resume;
  const pause = new Promise(resolve => { resume = resolve; });
  await page.route('**/library/*.glb', async route => { await pause; await route.continue().catch(() => {}); }, { times: 1 });
  const download = page.waitForRequest('**/library/*.glb');
  await send(page, 'Add a lighthouse');
  await download;
  await page.click('#cancelPrompt');
  resume();
  await expect(page.locator('#applyPrompt')).toBeHidden();
  expect(await placed(page)).toEqual([]);
  await send(page, 'Add a lighthouse');
  await page.click('#applyPrompt');
  const saving = page.waitForEvent('download');
  await page.click('#exportBtn');
  const project = await readFile(await (await saving).path());
  expect(JSON.parse(project)).toMatchObject({ version: 11 });
  await page.reload();
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await send(page, 'Add a tree');
  await page.click('#applyPrompt');
  const before = await placed(page);
  await page.route('**/library/*.glb', route => route.fulfill({ body: Buffer.from('bad model') }));
  await send(page, 'Add a lighthouse');
  await expect(page.locator('#promptStatus')).toContainText(/incomplete|size/);
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await page.setInputFiles('#projectInput', { name: 'test.agc', mimeType: 'application/json', buffer: project });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', 'public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText(/incomplete|size/);
  expect(await placed(page)).toEqual(before);
  expect({ posts, errors }).toEqual({ posts: [], errors: [] });
});

test('library appends to a draft, caps a batch at eight and never silently truncates text', async ({ page }) => {
  const { posts, errors } = await island(page);
  const draft = 'Make it night and add a guard';
  const cards = page.locator('#modelCards button');
  const open = async text => {
    await page.fill('#gamePrompt', text);
    await page.click('#promptPlus');
    await page.click('#openLibrary');
    await expect(cards).toHaveCount(24);
  };
  await open(draft);
  for (let index = 0; index < 8; index++) await cards.nth(index).click();
  await expect(cards.nth(8)).toBeDisabled();
  for (let index = 7; index >= 1; index--) await cards.nth(index).click();
  await expect(cards.nth(8)).toBeEnabled();
  await page.click('#insertModels');
  await expect(page.locator('#gamePrompt')).toHaveValue(draft + '. Add a lighthouse');
  await open('x'.repeat(400));
  await cards.first().click();
  await expect(page.locator('#insertModels')).toBeDisabled();
  await expect(page.locator('#libraryNote')).toContainText('Shorten');
  await page.keyboard.press('Escape');
  await expect(page.locator('#gamePrompt')).toHaveValue('x'.repeat(400));
  expect({ posts, errors }).toEqual({ posts: [], errors: [] });
});

test('Pine Island counts actual model meshes and places a boat next to a named lighthouse', async ({ page }) => {
  const { posts, errors } = await island(page);
  const stats = page.locator('#meshStats');
  await expect(stats).toHaveText('1 mesh');
  await send(page, 'Add a lighthouse');
  await page.click('#applyPrompt');
  await expect(stats).toHaveText('5 meshes');
  await page.click('#undoPrompt');
  await expect(stats).toHaveText('1 mesh');
  await page.click('#redoPrompt');
  await expect(stats).toHaveText('5 meshes');
  await send(page, 'Place a boat next to the lighthouse');
  await page.click('#applyPrompt');
  const [tower, boat] = await placed(page);
  expect(boat.assetId).toBe('rowboat-oars-v1');
  expect(Math.hypot(...tower.position.map((v, i) => v - boat.position[i]))).toBeLessThan(4);
  expect({ posts, errors }).toEqual({ posts: [], errors: [] });
});
