import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { assetById } from '../src/asset-catalog.mjs';
import { prepareAssets } from '../src/asset-loader.js';
import { libraryPreview } from '../src/library-preview.js';
import { MAX_SCENERY } from '../src/project.js';
import { sceneryHitsScenery, scenerySupported } from '../src/scenery.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const bath = 'kenney-furniture-kit-bathtub-v1';
const tree = 'kenney-nature-kit-tree-default-v1';
const group = (assetId, count = 1, changes = {}) => ({
  kind: 'asset', assetId, parts: [], color: null, placement: 'auto', count, scale: 1, ...changes,
});
function floor(size = 12) {
  const walk = analyzeWalk(scanEntries(floorMesh(size, size)));
  walk.spawn = new Vector3(0, .04, 0);
  return { walk, definitions: [], scenery: [] };
}
function preview(state, groups, options = {}, signal = new AbortController().signal) {
  return libraryPreview({ groups, missing: [], pinned: true, ...options }, state, signal,
    placed => placed.map(g => g.count + ' × ' + g.assetId + ' at ' + g.scale).join(', '));
}

test.beforeAll(async () => {
  // These two real, untextured GLBs also work in Node. Use the same verified
  // embedded bytes as the offline game and avoid a web server or API key.
  for (const id of [bath, tree]) {
    const bytes = await readFile(new URL('../public/' + assetById(id).file, import.meta.url));
    await prepareAssets([group(id)], { embedded: new Map([[id, bytes]]) });
  }
});

test('crowded ground keeps the copies that fit, honoring manual IDs and prompt order', async () => {
  const state = floor(3.4);
  const request = [group(bath, 6), group(tree, 2)];
  const result = await preview(state, request);
  expect(result.additions.map(o => o.assetId)).toEqual([bath, bath, tree, tree]);
  expect(result.summary).toContain('2 × ' + bath + ' at 0.5, 2 × ' + tree + ' at 0.5');
  expect(result.libraryResult).toContain('No clear space for 4 × Bathtub');
  expect(result.additions.every((item, i) => scenerySupported(item, state.walk) &&
    !result.additions.slice(0, i).some(other => sceneryHitsScenery(item, other)))).toBe(true);
  expect(request).toEqual([group(bath, 6), group(tree, 2)]);
  expect(state.scenery).toEqual([]);
});

test('a missing goal or bridge and a missing model do not block unrelated placements', async () => {
  const result = await preview(floor(), [
    group(tree, 1, { placement: 'bridge' }), group(bath, 2, { placement: 'goal' }),
    group(tree, 1, { scale: .7, placement: 'left' }),
  ], { missing: ['unlisted model'] });
  expect(result.additions).toMatchObject([{ assetId: tree, scale: .7 }]);
  expect(result.additions[0].position[0]).toBeLessThan(0);
  for (const reason of ['No bridge', 'No active goal', 'unlisted model']) {
    expect(result.summary).toContain(reason);
    expect(result.libraryResult).toContain(reason);
  }
});

test('remaining scene slots give each model a chance and never exceed the project limit', async () => {
  const state = floor();
  state.scenery = Array.from({ length: MAX_SCENERY - 3 }, (_, i) =>
    ({ kind: 'tree', position: [20 + i * 2, 0, 0], scale: 1 }));
  const result = await preview(state, [group(bath, 4), group(tree, 1, { scale: .7 })]);
  expect(result.scenery).toHaveLength(MAX_SCENERY);
  expect(result.additions.map(o => o.assetId)).toEqual([bath, bath, tree]);
  expect(result.additions.map(o => o.scale)).toEqual([1, 1, .7]);
  expect(result.libraryResult).toContain('Scene limit (' + MAX_SCENERY + '). Skipped 2 × Bathtub');
  expect(state.scenery).toHaveLength(MAX_SCENERY - 3);
  await expect(preview({ ...state, scenery: result.scenery }, [group(tree)])).rejects.toThrow(/Scene limit.*Nothing added/);
});

test('an oversized model cannot block a later model or cause an unnecessary download', async () => {
  const result = await preview(floor(3.4), [
    group('lighthouse-small-v1', 1, { scale: 2 }), group(tree, 1, { scale: .5 }),
  ]);
  expect(result.additions).toMatchObject([{ assetId: tree, scale: .5 }]);
  expect(result.libraryResult).toContain('No clear space for 1 × Lighthouse');
  expect(result.summary).not.toContain('Could not load');
});

test('no safe ground, invalid IDs and cancellation leave the scene untouched', async () => {
  const state = floor(2);
  await expect(preview(state, [group('lighthouse-small-v1', 2, { scale: 2 })]))
    .rejects.toThrow(/^No clear space for 2 × Lighthouse\. Nothing added/);
  await expect(preview(state, [group('not-a-library-model')])).rejects.toThrow(/Check the model/);
  const abort = new AbortController();
  abort.abort();
  await expect(preview(state, [group(bath)], {}, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
  const pending = new AbortController();
  const another = floor(3.4);
  const operation = preview(another, [group(bath, 8)], {}, pending.signal);
  pending.abort();
  await expect(operation).rejects.toMatchObject({ name: 'AbortError' });
  expect(another.scenery).toEqual([]);
  expect(state.scenery).toEqual([]);
});
