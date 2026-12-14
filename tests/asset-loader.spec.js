import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Triangle, Vector3 } from 'three';
import { ASSETS } from '../src/asset-catalog.mjs';
import { prepareAssets } from '../src/asset-loader.js';
import { placeScenery, scenerySize, scenerySupported } from '../src/scenery.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const group = entry => ({ kind: 'asset', assetId: entry.id, color: null, scale: 1, count: 1, placement: 'auto', parts: [] });
const tower = ASSETS.find(entry => entry.id === 'lighthouse-small-v1');

test('all library items use their four catalog bands for placement even with empty saved parts', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(24, 24)));
  walk.spawn = new Vector3(0, .04, 0);
  for (const entry of ASSETS) {
    const [item] = placeScenery([group(entry)], { walk });
    expect(item).toMatchObject({ kind: 'asset', assetId: entry.id, parts: [] });
    const bands = [];
    const sampled = { ...walk, trianglesIn(box) { bands.push(box); return walk.trianglesIn(box); } };
    expect(scenerySupported(item, sampled)).toBe(true);
    expect(entry.parts).toHaveLength(4);
    // The first band of short models such as a basketball can lie entirely
    // inside the 4 cm ground seam used by partsFit. Test every exposed band.
    const exposed = entry.parts.filter(part => part.y + part.height / 2 >= .04);
    expect(bands).toHaveLength(exposed.length);
    for (const [index, part] of exposed.entries())
      expect(bands[index].max.y - item.position[1]).toBeCloseTo(part.y + part.height / 2, 5);
    expect(bands.at(-1).max.y).toBeCloseTo(scenerySize(item).height, 5);
    // An elevated obstruction can cut the top band without touching the base.
    const p = bands.at(-1).getCenter(new Vector3());
    const obstruction = new Triangle(p, p.clone().setX(p.x + .01), p.clone().setZ(p.z + .01));
    expect(scenerySupported(item, { ...walk, trianglesIn: () => [obstruction] })).toBe(false);
  }
  expect(scenerySize({ ...group(tower), scale: 1.5 }).height).toBeCloseTo(4.5);
});

test('offline loading rejects missing, truncated and tampered bytes without a web fallback', async () => {
  const data = await readFile(new URL('../public/' + tower.file, import.meta.url));
  const embedded = new Map();
  const prepare = () => prepareAssets([group(tower)], { embedded });
  await expect(prepare()).rejects.toThrow(/missing/i);
  embedded.set(tower.id, data.subarray(1));
  await expect(prepare()).rejects.toThrow(/incomplete/i);
  data[data.length - 1] ^= 1;
  embedded.set(tower.id, data);
  await expect(prepare()).rejects.toThrow(/SHA-256/);
  await expect(prepareAssets([{ kind: 'asset', assetId: 'unknown' }])).rejects.toThrow(/library/);
  await expect(prepareAssets([group(tower)], { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
});

test('textured placements and previews share verified files and release only their own materials', async ({ page }) => {
  const requests = [];
  await page.route('**/library/*.glb', route => {
    requests.push(new URL(route.request().url()).pathname);
    return route.continue();
  });
  await page.goto('./');
  const result = await page.evaluate(async tower => {
    const { THREE } = window.agcDebug;
    const { prepareAssets, assetBytes } = await import('./src/asset-loader.js');
    const { createSceneryLayer, sceneryName } = await import('./src/scenery-layer.js');
    const base = { id: 'base', kind: 'asset', assetId: tower.id, position: [5, 1, 2], scale: 1.5, yaw: 0, color: null, parts: [] };
    const tinted = { ...base, id: 'copy', color: '#3399ff', position: [0, 0, 0] };
    const items = [base, tinted];
    await prepareAssets(items);
    const saved = assetBytes(items);
    await prepareAssets(items, { embedded: saved });
    saved.get(tower.id)[0] ^= 1;
    const corrupt = await prepareAssets(items, { embedded: saved }).then(() => '', error => error.message);
    const disposed = [];
    const watch = (resource, name) => resource.addEventListener('dispose', () => disposed.push(name));
    const scene = new THREE.Scene();
    const layer = createSceneryLayer(scene, root => root.traverse(node => {
      node.geometry?.dispose();
      node.material?.map?.dispose();
      node.material?.dispose();
    }));
    layer.load(items);
    const root = layer.rootFor(base.id);
    const original = root.getObjectByProperty('isMesh', true);
    const copy = layer.rootFor(tinted.id).getObjectByProperty('isMesh', true);
    const bounds = new THREE.Box3().setFromObject(root, true);
    watch(original.geometry, 'geometry');
    watch(original.material, 'base');
    watch(original.material.map, 'texture');
    watch(copy.material, 'tint');
    layer.preview([tinted]);
    let ring;
    scene.traverse(node => { if (node.geometry?.type === 'RingGeometry') ring = node; });
    watch(ring.geometry, 'ring');
    layer.preview([]);
    layer.load([]);
    layer.load([base]);
    const restored = layer.rootFor(base.id).getObjectByProperty('isMesh', true);
    return {
      corrupt, disposed, files: saved.size, header: assetBytes(items).get(tower.id)[0],
      label: sceneryName(base, 0), bottom: bounds.min.y, height: bounds.max.y - bounds.min.y,
      center: bounds.getCenter(new THREE.Vector3()).toArray(),
      shared: original.geometry === copy.geometry && original.material.map === copy.material.map,
      tinted: !original.material.color.equals(copy.material.color),
      restored: restored.material === original.material && restored.geometry === original.geometry,
    };
  }, tower);
  expect(requests).toEqual(['/agc/' + tower.file]);
  expect(result).toMatchObject({
    label: 'Lighthouse 1', files: 1, header: 0x67, shared: true, tinted: true, restored: true,
    corrupt: expect.stringContaining('SHA-256'), disposed: ['ring', 'tint'],
  });
  expect(result.bottom).toBeCloseTo(1, 5);
  expect(result.height).toBeCloseTo(4.5, 5);
  expect(result.center[0]).toBeCloseTo(5, 5);
  expect(result.center[2]).toBeCloseTo(2, 5);
});

test('the per-prompt limit does not prevent a ninth model later in the same project', async ({ page }) => {
  await page.goto('./');
  const items = ASSETS.slice(0, 9).map(group);
  expect(await page.evaluate(async items => {
    const { prepareAssets, assetBytes } = await import('./src/asset-loader.js');
    await prepareAssets(items.slice(0, 8));
    await prepareAssets(items.slice(8));
    return assetBytes(items).size;
  }, items)).toBe(9);
});
