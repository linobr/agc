import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { scanFile } from './fixture.js';
import { ALL_MODELS, LIBRARY, assetById } from '../src/asset-catalog.mjs';
import { TEVY } from '../src/tevy-catalog.mjs';
import { ONLINE, TEVY_ONLINE } from '../src/online-catalog.mjs';
import { queryLibrary, searchLibrary } from '../src/library-query.js';
import { validSceneryPlan } from '../src/prompt-plan.mjs';
import { readLocalGlb, readCompressedLibraryGlb } from '../src/glb.js';
import { prepareAssets } from '../src/asset-loader.js';

const coin = assetById('tevy-online-gold-coin-v1-lod2');
const bridge = assetById('tevy-wooden-footbridge-v1');
const read = name => readFile(new URL('../' + name, import.meta.url));
const fixture = () => read('tests/fixtures/tevy-gold-coin.glb');
const floor = () => scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]);
const sha = data => createHash('sha256').update(data).digest('hex');

test('all new packaged models and preview hashes match, remote entries have fixed URLs and size limits', async () => {
  for (const model of TEVY) {
    const data = await read('public/' + model.file);
    expect(data.length).toBe(model.bytes);
    expect(sha(data)).toBe(model.sha256);
    expect(sha(await read('public/' + model.thumb))).toBe(model.thumbSha256);
    expect(readLocalGlb(Uint8Array.from(data).buffer).meshes.length).toBeGreaterThan(0);
  }
  const invalid = TEVY_ONLINE.filter(m =>
    m.license !== 'CC0-1.0' || !m.online || m.provider !== 'tevy' ||
    !/^https:\/\/tevy\.dev\/models\/[\w-]+\/v\d+\/lod\d+\.glb$/.test(m.source) ||
    !/^[0-9a-f]{64}$/.test(m.sha256) || m.bytes > 400000 || m.triangles > 25000 ||
    !validSceneryPlan({ groups: [{kind:'asset', assetId:m.id, placement:'auto', count:1, scale:1, color:null, parts:[]}] }));
  expect(invalid.map(m => m.id)).toEqual([]);
  expect(new Set(ALL_MODELS.map(m => m.id)).size).toBe(ALL_MODELS.length);
});

test('an approximate search only suggests and cannot pick or pay for a substitute', () => {
  for (const q of ['small house', 'kleines Haus', 'house']) {
    expect(searchLibrary(q, ALL_MODELS, 1)[0].name).toBe('House');
  }
  for (const q of ['wooden footbrige', 'wooden footbridge', 'Holzbrücke', 'holzbruecke'])
    expect(searchLibrary(q, LIBRARY, 1)).toEqual([bridge]);
  expect(queryLibrary('Add a wooden footbrige', LIBRARY)).toEqual({ groups:[], missing:['wooden footbrige'] });
  expect(queryLibrary('Füge zwei Holzbrücken hinzu', LIBRARY).groups[0]).toMatchObject({ assetId: bridge.id, count: 2 });
  const list = queryLibrary('Add a wooden footbridge, a gold coin and a moon puppy', LIBRARY,
    { vocabulary: ONLINE, fallback: ONLINE });
  expect(list.groups.map(g => g.assetId)).toEqual([bridge.id, coin.id]);
  expect(list.missing).toEqual(['moon puppy']);
});

test('Meshopt placeholders remain forbidden for ordinary imports and invalid spans are rejected', async () => {
  const data = Uint8Array.from(await fixture());
  expect(sha(data)).toBe(coin.sha256);
  expect(() => readLocalGlb(data.buffer)).toThrow(/incomplete/);
  const doc = readCompressedLibraryGlb(data.buffer);
  const view = doc.bufferViews.find(v => v.extensions?.EXT_meshopt_compression);
  view.extensions.EXT_meshopt_compression.byteLength = 999999;
  const copy = data.slice();
  const length = new DataView(copy.buffer).getUint32(12,true);
  const encoded = new TextEncoder().encode(JSON.stringify(doc));
  const space = Math.ceil(encoded.length / 4) * 4;
  const malformed = new Uint8Array(data.length - length + space);
  malformed.set(copy.subarray(0,20));
  const header = new DataView(malformed.buffer);
  header.setUint32(8,malformed.length,true);
  header.setUint32(12,space,true);
  malformed.fill(32,20,20+space);
  malformed.set(encoded,20);
  malformed.set(copy.subarray(20+length),20+space);
  expect(() => readCompressedLibraryGlb(malformed.buffer)).toThrow(/compressed library geometry/);
  copy[copy.length-1] ^= 1;
  const items = [{kind:'asset',assetId:coin.id}];
  await expect(prepareAssets(items, {embedded:new Map([[coin.id,copy]])})).rejects.toThrow(/SHA-256/);
  await expect(prepareAssets(items)).rejects.toThrow(/tevy.dev/);
});

test('chat suggests a typo correction, loads local and compressed items only with permission and reports misses', async ({page}) => {
  const remote = [], errors = [], posts = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{ if (r.method() === 'POST') posts.push(r.url()); });
  await page.route('**/api/**', r=>r.fulfill({json:{available:false}}));
  await page.route(/^https:/, async route=>{
    const req=route.request();
    remote.push([req.method(),req.url(),req.headers().referer]);
    if (req.url() !== coin.source) return route.abort();
    await route.fulfill({body:await fixture(),contentType:'model/gltf-binary',headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto('./');
  await page.setInputFiles('#fileInput',floor());
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await page.click('#promptPlus');
  await page.click('#talkMode');
  await page.fill('#gamePrompt','Add a wooden footbrige');
  await expect(page.locator('#modelSuggestions [data-model="'+bridge.id+'"]')).toBeVisible();
  await page.fill('#gamePrompt','Add a wooden footbridge, a gold coin and a moon puppy');
  await expect(page.locator('#searchOnline')).not.toBeChecked();
  await expect(page.locator('#previewPrompt')).not.toHaveAttribute('data-cloud');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#promptStatus')).toContainText('Not found locally');
  expect(remote).toEqual([]);
  await page.click('#cancelPrompt');
  await page.check('#searchOnline');
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#promptStatus')).toContainText('Not found in the 3D libraries: moon puppy');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await page.click('#applyPrompt');
  expect(await page.evaluate(()=>window.agcDebug.scenery.items.map(o=>o.assetId))).toEqual([bridge.id,coin.id]);
  expect(remote).toEqual([['GET',coin.source,undefined]]);
  expect(posts).toEqual([]);
  expect(errors).toEqual([]);
});

test('mobile tevy pictures are optional, page-scoped and independent of model downloads', async ({ page }) => {
  await page.setViewportSize({width: 375, height: 667});
  const hits = [];
  await page.route('**/api/**', r => r.fulfill({ json: { available:false } }));
  await page.route(/^https:/, async route => {
    const req = route.request();
    hits.push([req.url(), req.headers().referer]);
    return route.fulfill({ body: await read('public/' + bridge.thumb), contentType:'image/webp',
      headers:{'Access-Control-Allow-Origin':'*'} });
  });
  await page.goto('./');
  await page.click('#ideaPlus');
  await page.click('#openLibrary');
  await page.check('#libraryOnline');
  await page.selectOption('#libraryCollection','tevy');
  await page.fill('#librarySearch','gold coin');
  const image = page.locator('#modelCards [data-model="' + coin.id + '"] img');
  await expect(image).toHaveAttribute('src', /catalog\.svg$/);
  const urls = await page.locator('#modelCards [data-model]').evaluateAll(nodes => nodes.map(n => n.dataset.model));
  const expected = urls.map(id => [new URL('preview.webp', assetById(id).source).href, undefined]);
  expect(hits).toEqual([]);
  await page.click('#libraryPictures');
  await expect(page.locator('#libraryPictures')).toHaveText('Previews loaded');
  await expect(image).toHaveAttribute('src', /^blob:/);
  expect(hits.sort()).toEqual(expected.sort());
  await page.fill('#librarySearch','stone arch bridge');
  await expect(page.locator('#libraryPictures')).toBeEnabled();
  expect(hits.sort()).toEqual(expected.sort());
  expect(await page.locator('#modelLibrary').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
