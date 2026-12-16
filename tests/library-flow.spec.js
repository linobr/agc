import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { assetById, LIBRARY } from '../src/asset-catalog.mjs';
import { queryLibrary, searchLibrary } from '../src/library-query.js';
import { resolveScenery } from '../src/scenery-reference.js';
import { compactModels } from '../src/library-preview.js';
import { validSceneryPlan } from '../src/prompt-plan.mjs';
import { scanFile } from './fixture.js';

const floor = () => scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]);
const items = page => page.evaluate(() => window.agcDebug.scenery.items);
const brief = 'add a house a river and trees and also a bridge';
const missing = 'moon puppy';
async function open(page) {
  const sent = [], failures = [];
  page.on('pageerror', e => failures.push(e.message));
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: req.url().endsWith('/openai') } });
    if (req.postDataJSON().key) return route.fulfill({ json: { token: 'mock-session' } });
    sent.push(req.url());
    return route.abort();
  });
  await page.goto('./');
  await page.click('#aiSetup');
  await page.fill('#aiKey', 'sk-' + 'synthetic-chat-only-'.repeat(2));
  await page.click('#aiEnable');
  await page.setInputFiles('#fileInput', floor());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await page.click('#promptPlus');
  await page.click('#talkMode');
  await expect(page.locator('#libraryFirst')).toBeChecked();
  return () => expect({ sent, failures }).toEqual({ sent: [], failures: [] });
}

async function submit(page, prompt) {
  await page.fill('#gamePrompt', prompt);
  await expect(page.locator('#previewPrompt')).not.toHaveAttribute('data-cloud');
  await page.press('#gamePrompt', 'Enter');
}

test('all installed titles are discoverable and refer to versioned assets', () => {
  const errors = [];
  for (const entry of LIBRARY) {
    const query = queryLibrary('Add a ' + entry.name, LIBRARY);
    if (!query || query.missing.length || !validSceneryPlan({ groups: query.groups }) ||
        assetById(query.groups[0].assetId).name.toLowerCase() !== entry.name.toLowerCase() ||
        !searchLibrary(entry.name, LIBRARY, LIBRARY.length).includes(entry)) errors.push(entry.id);
  }
  expect(errors).toEqual([]);
});

test('AI chat with a connected provider searches both libraries, saves and reopens six real models for free', async ({ page }) => {
  const verify = await open(page);
  await submit(page, brief);
  await expect(page.locator('#promptStatus')).toContainText('3D library');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(await items(page)).toEqual([]);
  await page.click('#applyPrompt');
  const placed = await items(page);
  expect(placed).toHaveLength(6);
  expect(placed.every(o => o.kind === 'asset')).toBe(true);
  const files = placed.map(o => assetById(o.assetId).file.split('/')[0]);
  expect(new Set(files)).toEqual(new Set(['cozy', 'kenney']));
  expect(placed.map(o => assetById(o.assetId).name.toLowerCase())).toEqual([
    'house', expect.stringContaining('river'), 'tree', 'tree', 'tree', expect.stringContaining('bridge'),
  ]);
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  const buffer = await readFile(await (await download).path());
  expect(buffer.toString()).not.toContain(brief);
  expect(JSON.parse(buffer).version).toBe(11);
  await page.click('#undoPrompt');
  expect(await items(page)).toEqual([]);
  await page.reload(); // Open in a clean editor so the models reload from the installed packs.
  await page.setInputFiles('#projectInput', { name: 'test.agc', mimeType: 'application/json', buffer });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', floor());
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  expect(await items(page)).toEqual(placed);
  verify();
});

test('missing and unreadable models are distinct and never replaced by generated shapes', async ({ page }) => {
  const verify = await open(page);
  await submit(page, 'Add a ' + missing);
  await expect(page.locator('#promptStatus')).toContainText('Nothing added');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await page.route('**/cozy/*.glb', route => route.fulfill({ body: Buffer.from('truncated') }));
  await submit(page, 'Add a bathtub, an acorn and a ' + missing);
  const status = page.locator('#promptStatus');
  await expect(status).toContainText('Not found in the 3D libraries: ' + missing);
  await expect(status).toContainText('Could not load Acorn');
  await page.click('#applyPrompt');
  await expect(page.locator('#chatHistory')).toContainText('Added 1 × Bathtub');
  await expect(page.locator('#chatHistory')).toContainText(missing);
  expect(await items(page)).toMatchObject([{ kind: 'asset', assetId: 'kenney-furniture-kit-bathtub-v1' }]);
  await page.click('#undoPrompt');
  expect(await items(page)).toEqual([]);
  await page.fill('#gamePrompt', 'Add a bathtub');
  await page.uncheck('#libraryFirst');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await page.check('#libraryFirst');
  await submit(page, 'bathtub, acorn');
  await page.click('#cancelPrompt');
  expect(await items(page)).toEqual([]);
  verify();
});

test('the browser pages through installed packs and honors the selected ID for duplicate titles', async ({ page }) => {
  const verify = await open(page);
  await page.click('#openLibrary');
  await expect(page.locator('#libraryCount')).toContainText(String(LIBRARY.length));
  await page.click('#libraryNext');
  await expect(page.locator('#libraryCount')).toContainText('25–48');
  await page.fill('#librarySearch', 'desk chair');
  const id = 'kenney-space-kit-desk-chair-v1';
  await page.click('[data-model="' + id + '"]');
  await page.click('#insertModels');
  await page.press('#gamePrompt', 'Enter');
  await page.click('#applyPrompt');
  expect(await items(page)).toMatchObject([{ kind: 'asset', assetId: id }]);
  verify();
});

test('compact search stays within the requested model family and honors explicit sizes', () => {
  const { groups } = queryLibrary('Add a tree, two small trees and a house', LIBRARY);
  const result = compactModels(groups);
  expect(assetById(result[0].assetId).name).toMatch(/^(?:Miniature )?tree$/i);
  expect(result[0].assetId).not.toBe(groups[0].assetId);
  expect(result[1]).toBe(groups[1]);
  expect(resolveScenery('the house', [result[2]])).toBe(result[2]);
  expect(resolveScenery('the tree', [result[0]])).toBe(result[0]);
  expect(assetById(result[2].assetId).name).toMatch(/^(?:Miniature )?house$/i);
  const unrelated = LIBRARY.filter(o => /chair|desk|bush/i.test(o.name));
  expect(compactModels(groups, unrelated)).toEqual(groups);
});

test('free mixed preview names skipped models and commits all available edits in one step', async ({page}) => {
  const verify = await open(page);
  const read = () => page.evaluate(() => ({
    objects:window.agcDebug.scenery.items.map(o=>o.assetId),
    gameplay:window.agcDebug.gameplay.editor.definitions.map(o=>o.behavior || o.type),
  }));
  const before = await read();
  const prompt = 'Add a guard, a lighthouse and a moon puppy';
  await submit(page,prompt);
  await expect(page.locator('#promptStatus')).toContainText('Not found locally: moon puppy');
  await expect(page.locator('#promptStatus')).toContainText('stand guard');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  expect(await read()).toEqual(before);
  await page.click('#cancelPrompt');
  expect(await read()).toEqual(before);
  await submit(page,prompt);
  await page.click('#applyPrompt');
  const after = await read();
  expect(after.objects).toHaveLength(1);
  expect(after.objects[0]).toContain('lighthouse');
  expect(after.gameplay).toContain('guard');
  await expect(page.locator('#chatHistory')).toContainText('Not found locally: moon puppy');
  await page.click('#undoPrompt');
  expect(await read()).toEqual(before);
  await page.click('#redoPrompt');
  expect(await read()).toEqual(after);
  verify();
});

test('an unavailable gameplay action keeps unrelated changes and never offers an empty edit',async({page})=>{
  const verify = await open(page);
  await submit(page,'Make all enemies faster and add a moon puppy');
  await expect(page.locator('#promptStatus')).toContainText('no enemies');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await submit(page,'Make it night, make all enemies faster and add a tree');
  await expect(page.locator('#promptStatus')).toContainText('no enemies');
  await expect(page.locator('#promptStatus')).toContainText('moonlight');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  await page.click('#applyPrompt');
  expect(await items(page)).toHaveLength(1);
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  await page.click('#undoPrompt');
  expect(await items(page)).toEqual([]);
  await expect(page.locator('#lightingMode')).not.toHaveValue('moonlight');
  verify();
});
