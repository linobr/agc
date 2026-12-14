import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ASSETS } from '../src/asset-catalog.mjs';
import { objectRequest } from '../src/object-prompt.js';
import { placeScenery, sceneryHitsObject } from '../src/scenery.js';
import { analyzeWalk } from '../src/walk.js';
import { scanEntries } from './walk-fixtures.js';

const read = file => readFile(new URL('../' + file, import.meta.url));

test('each reviewed source ships with the expected model, size and normalized placement bounds', async () => {
  const pins = JSON.parse(await read('scripts/library-sources.json'));
  expect(ASSETS.map(a => a.id)).toEqual(pins.map(p => p.id));
  expect(new Set(pins.map(p => p.id)).size).toBe(pins.length);
  for (const [i, { maxSpan = 2, ...pin }] of pins.entries()) {
    const entry = ASSETS[i];
    const bytes = await read('public/' + entry.file);
    expect(entry, pin.id).toMatchObject({ ...pin, license: 'CC0-1.0', bytes: bytes.length });
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(pin.sha256);
    expect(entry.parts, pin.id).toHaveLength(4);
    for (const p of entry.parts) {
      expect(Math.max(p.width + Math.abs(p.x) * 2, p.depth + Math.abs(p.z) * 2), pin.id)
        .toBeLessThanOrEqual(maxSpan + 1e-6);
      expect(p.y + p.height / 2, pin.id).toBeLessThanOrEqual(3 + 1e-6);
    }
  }
});

test('every library name can place a single model on Pine Island at default size', async () => {
  const scan = await read('public/examples/pine-island.glb');
  const project = JSON.parse(await read('public/examples/pine-island.agc'));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(scan).buffer, '');
  const walk = analyzeWalk(scanEntries(scene));
  walk.spawn = new Vector3(...project.walk.spawn);
  const state = { walk, definitions: project.gameplay, scenery: [] };
  for (const { id, name } of ASSETS) {
    const { plan } = objectRequest('Add one ' + name.toLowerCase());
    expect(plan?.groups, id).toMatchObject([{ kind: 'asset', assetId: id, count: 1, scale: 1 }]);
    const [item] = placeScenery(plan.groups, state);
    expect(item.assetId).toBe(id);
    expect(project.gameplay.some(o => sceneryHitsObject(item, o)), name).toBe(false);
  }
});

test('common English and German names for boats and campfires resolve without a paid design', () => {
  for (const prompt of ['Add a boat and a campfire', 'Füge ein Boot und ein Lagerfeuer hinzu',
    'Add two boats and two campfires', 'Platziere zwei Boote und zwei Lagerfeuer']) {
    const count = /two|zwei/.test(prompt) ? 2 : 1;
    expect(objectRequest(prompt).plan?.groups, prompt).toMatchObject([
      { kind: 'asset', assetId: 'rowboat-oars-v1', count },
      { kind: 'asset', assetId: 'fire-pit-v1', count },
    ]);
  }
});
