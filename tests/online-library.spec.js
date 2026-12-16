import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ALL_MODELS, LIBRARY, assetById } from '../src/asset-catalog.mjs';
import { ONLINE, KENNEY_ONLINE, catalogBase } from '../src/online-catalog.mjs';
import { availableModels } from '../src/online-library.js';
import { queryLibrary } from '../src/library-query.js';
import { validSceneryPlan } from '../src/prompt-plan.mjs';
import { scanFile } from './fixture.js';

const balcony = assetById('online-retro-urban-kit-balcony-type-a-v1');
const catalogUrl = catalogBase + 'main/catalog.json';
const example = 'Add a bathtub, a balcony and a moon puppy';
const floor = () => scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]);
const data = () => ({
  version: 1,
  packs: [{
    author: 'Kenney', id: 'retro-urban-kit', url: balcony.page, license: 'CC0-1.0',
    models: [{ id: balcony.key, file: 'packs/' + balcony.key + '.glb', size: balcony.bytes }],
  }],
});
const fixture = () => readFile(new URL('fixtures/kenney-balcony.glb', import.meta.url));
const objects = page => page.evaluate(() => window.agcDebug.scenery.items.map(o => o.assetId));
const headers = { 'Access-Control-Allow-Origin': '*' };

test('online catalog cannot invent a model, change a URL, license or length, or override local matches', async () => {
  expect(ALL_MODELS.length).toBe(LIBRARY.length + ONLINE.length);
  expect(createHash('sha256').update(await fixture()).digest('hex')).toBe(balcony.sha256);
  const manifest = data();
  const pack = manifest.packs[0];
  const model = pack.models[0];
  pack.models.push({ ...model, id: 'retro-urban-kit/another', file: 'packs/retro-urban-kit/another.glb' });
  model.name = 'Moon puppy';
  const fallback = availableModels(manifest);
  expect(fallback).toEqual([balcony]);
  const match = queryLibrary(example, LIBRARY, { fallback, vocabulary: ONLINE });
  expect(match.groups.map(g => g.assetId)).toEqual(['kenney-furniture-kit-bathtub-v1', balcony.id]);
  expect(match.missing).toEqual(['moon puppy']);
  for (const edit of [{ file: 'https://example.com/model.glb' }, { size: 0 }, { id: '../asset' }]) {
    const copy = data();
    Object.assign(copy.packs[0].models[0], edit);
    expect(() => availableModels(copy)).toThrow();
  }
  pack.license = 'unknown';
  expect(() => availableModels(manifest)).toThrow();
  const invalid = KENNEY_ONLINE.filter(entry => !validSceneryPlan({ groups: [{ ...match.groups[0], assetId: entry.id }] }) ||
    entry.source !== catalogBase + '910146fb1a9e598f9eafd3bf0fa6ef8294d5f693/packs/' + entry.key + '.glb' ||
    !/^[0-9a-f]{64}$/.test(entry.sha256) || entry.bytes > 400000 || entry.triangles > 25000);
  expect(invalid.map(entry => entry.id)).toEqual([]);
});

async function open(page, failure = '') {
  const requests = [], unexpected = [];
  await page.route('**/api/**', route => {
    if (route.request().method() !== 'GET') unexpected.push('provider');
    return route.fulfill({ json: { available: false } });
  });
  await page.route(/^https:/, async route => {
    const req = route.request();
    const url = req.url();
    requests.push(url);
    if (req.method() !== 'GET' || req.postData() || req.headers().referer || req.headers().authorization ||
        req.headers().cookie) unexpected.push('metadata');
    if (url === catalogUrl) {
      if (failure === 'unavailable') return route.abort();
      if (failure === 'oversized') return route.fulfill({ headers, body: ' '.repeat(3145728) + JSON.stringify(data()) });
      return route.fulfill({ headers, json: data() });
    }
    if (url !== balcony.source) { unexpected.push(url); return route.abort(); }
    const body = await fixture();
    if (failure === 'hash') body[body.length - 1] ^= 1;
    return route.fulfill({ headers, body, contentType: 'model/gltf-binary' });
  });
  await page.goto('./');
  await page.setInputFiles('#fileInput', floor());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await page.click('#promptPlus');
  await page.click('#talkMode');
  return { requests, unexpected };
}

test('online lookup is opt-in, preserves partial results and reopens pinned models only with consent', async ({ page }) => {
  const { requests, unexpected } = await open(page);
  await page.fill('#gamePrompt', example);
  await expect(page.locator('#searchOnline')).not.toBeChecked();
  await page.press('#gamePrompt', 'Enter');
  await expect(page.locator('#promptStatus')).toContainText('Not found locally: balcony, moon puppy');
  await expect(page.locator('#promptStatus')).toContainText('to look for Balcony.');
  await page.click('#cancelPrompt');
  await page.check('#searchOnline');
  await page.fill('#gamePrompt', 'Add a bathtub');
  await page.press('#gamePrompt', 'Enter');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await page.click('#cancelPrompt');
  await page.fill('#gamePrompt', example);
  expect(requests).toEqual([]);
  await page.press('#gamePrompt', 'Enter');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await expect(page.locator('#promptStatus')).toContainText('1 balcony');
  expect(requests).toEqual([catalogUrl, balcony.source]);
  expect(await objects(page)).toEqual([]);
  await page.click('#applyPrompt');
  await expect(page.locator('#chatHistory')).toContainText('Added 1 × Bathtub, 1 × Balcony.');
  await expect(page.locator('#chatHistory')).toContainText('Not found in the 3D libraries: moon puppy.');
  const ids = await objects(page);
  expect(ids).toEqual(['kenney-furniture-kit-bathtub-v1', balcony.id]);
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  const buffer = await readFile(await (await download).path());
  expect(buffer.toString()).not.toContain('https://');
  await page.click('#undoPrompt');
  expect(await objects(page)).toEqual([]);
  for (const allow of [false, true]) {
    await page.reload();
    const dialog = page.waitForEvent('dialog');
    await page.setInputFiles('#projectInput', { name: 'library.agc', mimeType: 'application/json', buffer });
    await page.waitForSelector('#chooseProjectScan');
    const load = page.setInputFiles('#projectScanInput', floor());
    const question = await dialog;
    expect(question.message()).toContain('Download 1 online model');
    expect(requests).toEqual([catalogUrl, balcony.source]);
    if (allow) await question.accept(); else await question.dismiss();
    await load;
    if (allow) await expect(page.locator('#projectStatus')).toContainText('Project opened');
    expect(await objects(page)).toEqual(allow ? ids : []);
  }
  expect(requests).toEqual([catalogUrl, balcony.source, balcony.source]);
  expect(unexpected).toEqual([]);
});

for (const failure of ['oversized', 'unavailable', 'hash']) {
  test('a failed online lookup keeps installed models and explains the problem · ' + failure, async ({ page }) => {
    const { requests, unexpected } = await open(page, failure);
    await page.fill('#gamePrompt', example);
    await page.check('#searchOnline');
    await page.press('#gamePrompt', 'Enter');
    await expect(page.locator('#promptStatus')).toContainText(failure === 'hash' ? 'SHA-256' : 'Online library unavailable');
    await page.click('#applyPrompt');
    expect(await objects(page)).toEqual(['kenney-furniture-kit-bathtub-v1']);
    expect(requests).toEqual(failure === 'hash' ? [catalogUrl, balcony.source] : [catalogUrl]);
    expect(unexpected).toEqual([]);
  });
}

test('picker requires download permission for a manually pinned online model, without a catalog query', async ({ page }) => {
  const { requests, unexpected } = await open(page);
  await page.click('#openLibrary');
  await page.check('#libraryOnline');
  await page.fill('#librarySearch', 'balcony');
  await page.click('[data-model="' + balcony.id + '"]');
  await page.click('#insertModels');
  for (const allow of [false, true]) {
    const dialog = page.waitForEvent('dialog');
    const click = page.click('#previewPrompt');
    const question = await dialog;
    expect(requests).toEqual([]);
    if (allow) await question.accept(); else await question.dismiss();
    await click;
    if (!allow) await expect(page.locator('#promptStatus')).toContainText('cancelled');
  }
  await page.click('#applyPrompt');
  expect(await objects(page)).toEqual([balcony.id]);
  expect(requests).toEqual([balcony.source]);
  expect(unexpected).toEqual([]);
});

test('a local game edit can include online library matches only after opting in', async ({ page }) => {
  const { requests, unexpected } = await open(page);
  await page.fill('#gamePrompt','Add a guard, a balcony and a moon puppy');
  await expect(page.locator('#searchOnline')).not.toBeChecked();
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#promptStatus')).toContainText('to look for Balcony');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  await page.click('#cancelPrompt');
  expect(requests).toEqual([]);
  await page.check('#searchOnline');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#promptStatus')).toContainText('1 balcony');
  await expect(page.locator('#promptStatus')).toContainText('Not found in the 3D libraries: moon puppy.');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  expect(await objects(page)).toEqual([]);
  await page.click('#applyPrompt');
  expect(await objects(page)).toEqual([balcony.id]);
  await page.click('#undoPrompt');
  expect(await objects(page)).toEqual([]);
  expect(requests).toEqual([catalogUrl,balcony.source]);
  expect(unexpected).toEqual([]);
});
