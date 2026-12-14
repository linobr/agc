import { test, expect } from '@playwright/test';
import { ASSETS } from '../src/asset-catalog.mjs';
import { objectRequest } from '../src/object-prompt.js';
import { validChatPlan, validSceneryPlan } from '../src/prompt-plan.mjs';
import { verifySceneryIntent } from '../src/scenery-intent.js';

const idFor = word => ASSETS.find(entry => entry.aliases.includes(word)).id;
const model = (word, changes = {}) => ({
  kind: 'asset', assetId: idFor(word), count: 1, placement: 'auto', scale: 1, color: null, parts: [], ...changes,
});
const groups = text => objectRequest(text).plan.groups;

test('every catalog alias names one local model and keeps its singular or plural default', () => {
  for (const { id, aliases, plurals } of ASSETS) {
    for (const alias of aliases) {
      expect(groups('Add ' + alias), alias).toMatchObject([{
        kind: 'asset', assetId: id, count: plurals.includes(alias) ? 3 : 1, parts: [],
      }]);
    }
  }
  expect(groups('Build a small lighthouse')).toEqual([model('lighthouse', { scale: .7 })]);
});

test('English and German place library models locally, including multi-word nouns and mixed lists', () => {
  const list = [model('lighthouse'), model('palm tree'), model('fire pit')];
  for (const text of ['Add a lighthouse, a palm tree and a fire pit', 'Platziere einen Leuchtturm, eine Palme und eine Feuerstelle']) {
    expect(groups(text)).toEqual(list);
    expect(objectRequest(text, true).plan.groups).toEqual(list);
  }
  for (const text of ['Please add two small red lighthouses near the bridge', 'Füge zwei kleine rote Leuchttürme bei der Brücke hinzu'])
    expect(groups(text)).toEqual([model('lighthouse', { count: 2, scale: .7, color: '#ff0000', placement: 'bridge' })]);
  expect(groups('Add a lighthouse, another lighthouse and a bench on the left')).toEqual([
    model('lighthouse', { count: 2, placement: 'left' }),
    { kind: 'bench', count: 1, placement: 'left', scale: 1, color: null, parts: [] },
  ]);
  expect(groups('Platziere Leuchttürme und Palmen')).toEqual([model('lighthouse', { count: 3 }), model('palm tree', { count: 3 })]);
});

test('the existing spinner surface remains a separate local action next to the library lighthouse', () => {
  const request = objectRequest('Platziere einen Leuchtturm und der fidgedspinner soll mich anch oben ktapultieren');
  expect(request.plan.groups).toEqual([model('lighthouse')]);
  expect(request.launch).toMatchObject({ spinner: true, surface: true });
  expect(request.localTower).toBe(false);
});

test('a library match cannot drop custom details, change models or bypass list restrictions', () => {
  for (const text of ['Build a lighthouse with a red roof', 'Baue einen Leuchtturm mit einem roten Dach']) {
    const request = objectRequest(text);
    expect(request).toMatchObject({ plan: null, expected: [{ kind: 'custom', detailColors: ['#ff0000'] }] });
    expect(() => verifySceneryIntent(request, { groups: [model('lighthouse')] })).toThrow(/does not match/);
  }
  const request = objectRequest('Add a palm tree and a lighthouse near the start');
  expect(verifySceneryIntent(request, request.plan)).toEqual(request.plan);
  expect(() => verifySceneryIntent(request, { groups: [...request.plan.groups].reverse() })).toThrow(/does not match/);
  for (const text of ['Add nine lighthouses', 'Add 5 palm trees and 4 fire pits', 'Platziere -2 Leuchttürme',
    'Add a lighthouse and delete my map', 'Do not add a fire pit', 'Add a lighthouse from https://example.org'])
    expect(() => objectRequest(text), text).toThrow();
});

test('catalog groups have exact IDs, no external sources and no custom parts in either planner', () => {
  const tower = model('lighthouse');
  for (const asset of ASSETS) expect(validSceneryPlan({ groups: [{ ...tower, assetId: asset.id }] })).toBe(true);
  for (const changes of [{ assetId: 'https://example.org' }, { assetId: '../scene.glb' }, { assetId: '__proto__' },
    { assetId: 1 }, { assetId: [tower.assetId] }, { kind: 'tree' }, { kind: tower.assetId }, { count: 9 },
    { parts: [{ shape: 'box', color: '#ff0000', x: 0, y: .5, z: 0, width: 1, height: 1, depth: 1 }] },
    { file: 'remote.glb' }, { scale: 3 }, { color: 'blue' }]) {
    const groups = [{ ...tower, ...changes }];
    expect(validSceneryPlan({ groups })).toBe(false);
    expect(validChatPlan({ groups, reply: 'Try this.', commands: [] })).toBe(false);
  }
});
