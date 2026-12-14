import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { conversationPreview } from '../src/conversation.js';
import { objectRequest } from '../src/object-prompt.js';
import { chatIntent, checkChatObjects, placeRequested } from '../src/prompt-objects.js';
import { validSceneryPlan } from '../src/prompt-plan.mjs';
import { parseProject } from '../src/project.js';
import { isRiverDesign } from '../src/river.js';
import { sceneryHitsObject, sceneryHitsScenery } from '../src/scenery.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const house = 'Add a House and river';
const trees = 'Add a house and a river with trees';
const read = file => readFile(new URL('../public/examples/pine-island.' + file, import.meta.url));

function flat(size) {
  const walk = analyzeWalk(scanEntries(floorMesh(size, size)));
  walk.spawn = new Vector3(0, .04, 0);
  return { walk, definitions: [], scenery: [] };
}

test('a decorative river is one bounded design with bends and editable trees', () => {
  const river = objectRequest('Add a river').plan.groups[0];
  expect(river).toMatchObject({ kind: 'custom', count: 1, scale: 1, placement: 'auto' });
  expect(isRiverDesign(river.parts)).toBe(true);
  const water = river.parts.filter(p => p.color === '#239ed1');
  expect(water.every(p => p.height < .1)).toBe(true);
  expect(new Set(water.map(p => p.x)).size).toBeGreaterThan(3);
  expect(objectRequest(house).plan.groups.map(g => g.kind)).toEqual(['house', 'custom']);
  for (const prompt of [trees, 'Füge ein Haus und einen Fluss mit Bäumen hinzu']) {
    const request = objectRequest(prompt);
    expect(request.localRiver).toBe(true);
    expect(validSceneryPlan(request.plan)).toBe(true);
    expect(request.plan.groups).toMatchObject([{ kind: 'house', count: 1 }, river, { kind: 'tree', count: 3 }]);
  }
  expect(objectRequest('Füge einen Bach mit einem Baum hinzu').plan.groups).toMatchObject([river, { kind: 'tree', count: 1 }]);
  const [blue, pair] = objectRequest('Add a small blue stream with two trees').plan.groups;
  expect(blue).toMatchObject({ scale: .7, color: '#0000ff' });
  expect(blue.parts[0].color).toBe(blue.color);
  expect(pair).toMatchObject({ kind: 'tree', count: 2 });
});

test('water respects the shared budgets and avoids silently changing other designs', () => {
  const colors = ['red', 'blue', 'white', 'yellow', 'gray', 'green', 'pink', 'purple'];
  const { plan } = objectRequest('Add ' + colors.map(c => 'a ' + c + ' river').join(' and '));
  expect(validSceneryPlan(plan)).toBe(true);
  expect(plan.groups).toHaveLength(8);
  expect(plan.groups.every(group => isRiverDesign(group.parts))).toBe(true);
  expect(plan.groups.flatMap(g => g.parts).length).toBeLessThanOrEqual(32);
  for (const prompt of ['Add 9 rivers', 'Add a house and a river with seven trees', 'Add a river without trees',
    'Add a river and delete all trees', 'Add a river and carve the terrain'])
    expect(() => objectRequest(prompt), prompt).toThrow();
  for (const prompt of ['Add a house with a garden and river', 'Add a river with water physics'])
    expect(objectRequest(prompt)?.localRiver, prompt).toBeFalsy();
});

test('house, river and trees fit on Pine Island and round-trip in the existing project format', async () => {
  const scan = await read('glb');
  const project = JSON.parse(await read('agc'));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(scan).buffer, '');
  const walk = analyzeWalk(scanEntries(scene));
  walk.spawn = new Vector3(...project.walk.spawn);
  const state = { walk, definitions: project.gameplay, scenery: [] };
  const request = objectRequest(trees);
  const { additions } = placeRequested(request.plan.groups, state, null, request);
  expect(additions.map(g => g.scale)).toEqual([1, 1, 1, 1, 1]);
  expect(additions.some(item => project.gameplay.some(g => sceneryHitsObject(item, g)))).toBe(false);
  const saved = parseProject(JSON.stringify({ ...project, version: 9, scenery: additions }));
  expect(saved.scenery).toEqual(additions);
  expect(isRiverDesign(saved.scenery[1].parts)).toBe(true);
});

test('a confirmed chat request checks all groups before fitting a local river onto limited ground', () => {
  const state = flat(5);
  const intent = chatIntent('yes', trees);
  const groups = structuredClone(intent.request.plan.groups);
  groups[1].parts = [{ shape: 'box', color: '#2266ff', x: 0, y: .05, z: 0, width: .7, height: .1, depth: 2 }];
  const plan = { reply: 'A house, water and trees.', groups, commands: [] };
  expect(() => checkChatObjects(intent, { ...plan, groups: groups.slice(0, 2) })).toThrow(/does not match/);
  checkChatObjects(intent, plan);
  const preview = conversationPreview(plan, state, null, {
    objects: intent.request, checkCapacity() {}, describeScenery: proposed => proposed.map(g => g.scale).join(','),
  });
  expect(preview.summary).toBe('0.5,0.5,0.5');
  expect(preview.additions.map(o => o.kind)).toEqual(['house', 'custom', 'tree', 'tree', 'tree']);
  expect(isRiverDesign(preview.additions[1].parts)).toBe(true);
  expect(preview.additions.every((item, index, all) => !all.slice(0, index).some(other => sceneryHitsScenery(item, other)))).toBe(true);
  expect(state.scenery).toEqual([]);
  expect(chatIntent('yes').request?.localRiver).toBeFalsy();
});

test('compact placement honors explicit size requests and never applies a partial layout', () => {
  const request = objectRequest('Add a house and a medium river with trees');
  const { groups } = placeRequested(request.plan.groups, flat(7), null, request);
  expect(groups.map(g => g.scale)).toEqual([.5, 1, .5]);
  const state = flat(3);
  expect(() => placeRequested(request.plan.groups, state, null, request)).toThrow(/No clear space/);
  expect(state.scenery).toEqual([]);
});
