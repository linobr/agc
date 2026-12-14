import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { changeObject, conversationPreview, objectFollowup } from '../src/conversation.js';
import { objectRequest } from '../src/object-prompt.js';
import { chatIntent } from '../src/prompt-objects.js';
import { relativeRequest, resolveScenery, sceneryName } from '../src/scenery-reference.js';
import { placeScenery, scenerySize, sceneryHitsRoute, scenerySupported } from '../src/scenery.js';
import { preflightScenery } from '../src/scenery-preflight.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const gap = (item, target) => Math.hypot(item.position[0]-target.position[0], item.position[2]-target.position[2])
  - scenerySize(item).radius - scenerySize(target).radius;

function place(text, state) {
  const { plan, relative } = objectRequest(text);
  return placeScenery(plan.groups, state, relative);
}

function floor() {
  const walk = analyzeWalk(scanEntries(floorMesh(28, 28)));
  walk.spawn = new Vector3(0, .04, 0);
  return { walk, scenery: [], definitions: [] };
}

test('a named preset wins over a matching category and the last automatic selection', () => {
  const state = floor();
  state.scenery = place('Add a tree, a palm tree and an apple tree', state);
  const [tree, palm, apple] = state.scenery;
  for (const text of ['Make the tree smaller', 'Mach den Baum kleiner', 'Make tree #1 smaller']) {
    const edit = changeObject(objectFollowup(text), state, palm.id);
    expect(edit.selectedProp).toBe(tree.id);
    expect(edit.scenery.map(o => o.scale)).toEqual([.8, 1, 1]);
    expect(state.scenery.map(o => o.scale)).toEqual([1, 1, 1]);
  }
  expect(changeObject(objectFollowup('Dreh die Palme'), state, tree.id).selectedProp).toBe(palm.id);
  expect(changeObject(objectFollowup('Make the apple tree 3 blue'), state, tree.id).selectedProp).toBe(apple.id);
  expect(() => resolveScenery('tree 2', state.scenery)).toThrow(/no placed object/i);
  expect(resolveScenery('custom object 1', [{ kind: 'custom', id: 'custom' }]).id).toBe('custom');
});

test('numbered names and explicit disambiguation resolve only a matching item', () => {
  const state = floor();
  state.scenery = place('Add a lighthouse, a bench and a stone tower', state);
  const [light, bench, tower] = state.scenery;
  const edit = objectFollowup('Mach den Turm kleiner');
  expect(() => changeObject(edit, state, tower.id)).toThrow(/Which one/);
  expect(changeObject(edit, state, tower.id, light.id).selectedProp).toBe(light.id);
  expect(() => changeObject(edit, state, tower.id, bench.id)).toThrow(/No placed object/);
  expect(resolveScenery('Turm 3', state.scenery)).toBe(tower);
  expect(resolveScenery('the lighthouse', state.scenery)).toBe(light);
  const { plan, relative } = objectRequest('Add a lamp next to the tower');
  let choices;
  try { placeScenery(plan.groups, state, relative); } catch (error) { choices = error.choices; }
  expect(choices).toEqual([light, tower].map((item, i) => ({
    id: item.id, index: i * 2, name: sceneryName(item, i * 2),
  })));
  const [lamp] = placeScenery(plan.groups, state, { ...relative, selectedId: tower.id });
  expect(gap(lamp, tower)).toBeLessThan(2);
  expect(() => placeScenery(plan.groups, { ...state, scenery: [light] }, { ...relative, selectedId: tower.id }))
    .toThrow(/No placed object/);
});

test('both languages place the same boat next to the lighthouse on Pine Island', async () => {
  const read = ext => readFile(new URL('../public/examples/pine-island.' + ext, import.meta.url));
  const project = JSON.parse(await read('agc'));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(await read('glb')).buffer, '');
  const walk = analyzeWalk(scanEntries(scene));
  walk.spawn = new Vector3(...project.walk.spawn);
  const state = { walk, definitions: project.gameplay, route: project.route };
  state.scenery = place('Add a lighthouse', state);
  const [tower] = state.scenery;
  let position;
  for (const text of ['Place a boat next to the lighthouse', 'Put a rowboat near Lighthouse #1, please.',
    'Stelle ein Boot neben den Leuchtturm', 'Füge ein Ruderboot neben dem Leuchtturm hinzu']) {
    const [boat] = place(text, state);
    expect(boat.assetId).toBe('rowboat-oars-v1');
    expect(gap(boat, tower)).toBeGreaterThan(.23);
    expect(gap(boat, tower)).toBeLessThan(2);
    expect(scenerySupported(boat, walk)).toBe(true);
    expect(sceneryHitsRoute(boat, state.route)).toBe(false);
    expect(boat.position).toEqual(position ?? boat.position);
    position = boat.position;
    expect(boat).not.toHaveProperty('relative');
  }
  const companions = place('Add a bench and a lamp beside the lighthouse', state);
  expect(companions.map(o => o.kind)).toEqual(['bench', 'lamp']);
  for (const item of companions) expect(gap(item, tower)).toBeLessThan(2);
  expect(state.scenery).toEqual([tower]);
});

test('mixed and custom previews keep the anchor local and reject missing or conflicting references', () => {
  const state = floor();
  const request = objectRequest('Add a lamp and a windmill with red blades close to the bench');
  expect(request.design).toBe('Add a lamp and a windmill with red blades');
  expect(request.plan).toBeNull();
  expect(() => preflightScenery(request.expected, state, request.relative)).toThrow(/bench/);
  state.scenery = place('Add a bench', state);
  preflightScenery(request.expected, state, request.relative);
  const combined = objectRequest('Add a boat next to the bench and make the spinner launch me up');
  expect(combined.launch).toMatchObject({ surface: true, spinner: true });
  const plan = { reply: 'Click the spinner.', commands: ['Make the spinner launch me up'], groups: combined.plan.groups };
  const preview = conversationPreview(plan, state, null,
    { relative: combined.relative, checkCapacity() {}, describeScenery: () => 'Add a boat.' });
  expect(preview.launch).toMatchObject({ surface: true, spinner: true });
  expect(gap(preview.additions[0], state.scenery[0])).toBeLessThan(2);
  expect(objectRequest('Add a lamp near the goal').expected[0].placement).toBe('goal');
  expect(() => objectRequest('Place a tree on the left near the bench')).toThrow(/one location/);
  expect(() => placeScenery([{ ...combined.plan.groups[0], placement: 'bridge' }], state, combined.relative))
    .toThrow(/one location/);
  for (const text of ['Add a bench beside the lighthouse and a boat near the palm tree',
    'Stelle ein Boot neben den Turm, stelle eine Lampe neben die Bank']) {
    expect(() => objectRequest(text)).toThrow(/one location/);
    expect(() => chatIntent(text)).toThrow(/one location/);
  }
  expect(relativeRequest('Add a boat next to the bench and delete everything')).toBeNull();
  expect(() => objectRequest('Add a boat next to the bench and delete everything')).toThrow();
  expect(() => place('Place a tree near the traffic cone', state)).toThrow(/traffic cone/);
});

test('lack of room near a placed object never falls back to spawn or a different floor', () => {
  const state = floor();
  state.scenery = place('Add a lighthouse', state);
  state.scenery[0].position = [0, 5, 2];
  expect(() => place('Place a boat beside the lighthouse', state)).toThrow(/No clear space near lighthouse/);
  expect(state.scenery).toHaveLength(1);
});

test('object references leave gameplay landmarks, surface picks and custom design details intact', () => {
  for (const text of ['Add a star near the lighthouse', 'Add a guard near the tower',
    'Place a checkpoint by the house', 'Setze einen Gegner neben den Turm', 'Add a jump pad beside the tree']) {
    expect(relativeRequest(text), text).toBeNull();
  }
  expect(objectRequest('Add a guard near the lighthouse')).toBeNull();
  expect(objectRequest('Make the rock launch me up')).toMatchObject({ expected: [], launch: { surface: true } });
  expect(relativeRequest('Make it night and add a boat near the lighthouse')?.relative.label).toBe('lighthouse');
  expect(objectRequest('Could you please add a stone fountain with a blue basin and water jets?').expected)
    .toEqual([{ kind: 'custom', detailColors: ['#0000ff'], count: 1 }]);
  expect(objectRequest('Build a windmill with red blades and two blue jets').expected)
    .toMatchObject([{ kind: 'custom' }, { kind: 'asset', count: 2, color: '#0000ff' }]);
  expect(() => objectRequest('Add eighteen cacti')).toThrow(/whole number/);
  expect(objectRequest('Füge zwei Kakteen hinzu').expected).toMatchObject([{ kind: 'asset', count: 2 }]);
});
