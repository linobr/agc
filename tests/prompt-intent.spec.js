import { test, expect } from '@playwright/test';
import { checkPlan, commandPlan, localEditPlan, proposeGame } from '../src/game-prompt.js';
import { matchesRoute } from '../src/starter-game.js';
import { analyzeWalk } from '../src/walk.js';
import { scanEntries, floorMesh } from './walk-fixtures.js';
import { roomFile } from './fixture.js';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createEnemy, routeGap } from '../src/enemies.js';

function edit(state, text) {
  const plan = localEditPlan(text, state) ?? commandPlan(text);
  return { walk: state.walk, ...proposeGame(plan, state, text) };
}
function example() {
  const walk = analyzeWalk(scanEntries(floorMesh(12, 12)));
  const base = edit({ walk, definitions: [] }, '2 gems and a guard');
  return edit(base, 'Füge einen Verfolger hinzu');
}

test('ambiguous, mixed and negated commands cannot silently select every enemy', () => {
  const state = example();
  const remove = commandPlan('Remove all enemies');
  for (const text of ['Entferne den linken Gegner', 'Lösche einen Gegner', 'Remove one guard',
    "Don't remove all enemies", 'Entferne alle Gegner außer der Wache', 'Remove all enemies near the goal']) {
    expect(() => edit(state, text)).toThrow();
    expect(() => proposeGame(remove, state, text)).toThrow();
  }
  expect(() => edit(state, 'Entferne die Wache und füge zwei Verfolger hinzu')).toThrow();
  expect(() => edit(state, 'Add a patrol and remove a guard')).toThrow();
  expect(() => edit(state, 'Mach nur den linken Gegner langsamer')).toThrow();
  expect(() => edit(state, 'Make the red enemies faster')).toThrow();
  expect(edit(state, 'Entferne alle Gegner').definitions).toEqual(state.definitions.slice(0, -2));
});

test('ordinal and unique role edits preserve unrelated properties, IDs and the route', () => {
  const state = example();
  const initial = structuredClone(state.definitions);
  for (const text of ['Mach nur den zweiten Gegner schneller', 'Make the second enemy faster', 'Speed up enemy 2']) {
    const faster = edit(state, text);
    expect(faster.definitions.slice(0, -1)).toEqual(initial.slice(0, -1));
    expect(faster.definitions.at(-1)).toEqual({ ...initial.at(-1), speed: 2.4 });
    expect(faster.route).toEqual(state.route);
    const slower = edit(faster, 'Mach nur den Verfolger langsamer');
    expect(slower.definitions.at(-1)).toEqual({ ...initial.at(-1), speed: 0.65 });
    expect(edit(slower, 'Ändere die Geschwindigkeit der Gegner auf normal').definitions).toEqual(initial);
    const keepSpeed = edit(slower, 'Make the second enemy patrol');
    expect(keepSpeed.definitions.at(-1)).toMatchObject({ behavior: 'patrol', speed: 0.65 });
  }
  expect(state.definitions).toEqual(initial);
  const twoChasers = edit(state, 'Add a chaser');
  expect(() => edit(twoChasers, 'Slow down the chaser')).toThrow(/every enemy/);
  expect(() => edit(state, 'Remove the third enemy')).toThrow(/No matching/);
});

test('a model cannot reset behavior on a speed-only edit or remove referenced enemies', () => {
  const state = example();
  const legacy = { action: 'tune', gems: 0, enemies: 0, behavior: 'patrol', pace: 'normal' };
  const text = 'Ändere die Geschwindigkeit der Gegner auf normal';
  expect(proposeGame(legacy, state, text).definitions).toEqual(state.definitions);
  expect(checkPlan({ ...legacy, behavior: 'keep' })).toEqual(commandPlan(text));
  expect(() => checkPlan({ ...legacy, action: 'create', gems: 1, pace: 'keep' })).toThrow();
  state.definitions[0].rules.push({ event: 'collected', action: { type: 'deactivate', targetId: state.definitions.at(-2).id } });
  expect(() => edit(state, 'Entferne die erste Wache')).toThrow(/rule targets/);
  expect(edit(state, 'Remove the second enemy').definitions).toEqual(state.definitions.slice(0, -1));
});

test('adding gems extends a verified route in place, otherwise refuses to replace the game', () => {
  const state = example();
  state.definitions[0].name = 'Custom gem';
  state.definitions[0].rules.push({ event: 'collected', action: { type: 'showMessage', text: 'Keep me' } });
  const both = edit(state, 'Füge einen Kristall und eine Wache hinzu');
  expect(both.replace).toBe(false);
  expect(both.definitions.slice(0, state.definitions.length)).toEqual(state.definitions);
  expect(both.definitions.slice(-2).map(o => o.type)).toEqual(['collectible', 'enemy']);
  expect(both.definitions.at(-1).behavior).toBe('guard');
  const extra = edit(state, 'Füge einen Kristall hinzu');
  expect(extra.replace).toBe(false);
  expect(extra.definitions.slice(0, -1)).toEqual(state.definitions);
  expect(extra.definitions.at(-1).type).toBe('collectible');
  expect(matchesRoute(extra.route, state.walk.spawn, extra.definitions)).toBe(true);
  expect(extra.route.slice(0, (state.route.length + 1) / 2)).toEqual(state.route.slice(0, (state.route.length + 1) / 2));
  expect(() => edit(extra, 'Add three more gems')).toThrow(/Cannot extend/);
  expect(() => edit({ ...state, route: null }, 'Add a gem')).toThrow(/Cannot extend/);
});

test('new coins, stars and treasure chests keep previous collectible shapes', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  const night = edit({ walk, definitions: [] }, 'Erstelle ein Spiel mit drei Sternen und einer Wache');
  expect(night.definitions.filter(o => o.shape === 'star')).toHaveLength(3);
  expect(night.definitions.at(-1).behavior).toBe('guard');
  const state = edit({ walk, definitions: [] }, 'Erstelle ein Spiel mit zwei Münzen');
  const stars = edit(state, 'Add a star');
  const chests = edit(stars, 'Füge eine Schatztruhe hinzu');
  const pickups = chests.definitions.filter(o => o.type === 'collectible');
  expect(pickups.map(o => o.shape)).toEqual(['coin', 'coin', 'star', 'chest']);
  expect(pickups.at(-1).name).toContain('Treasure chest');
  expect(() => edit(chests, 'Add two coins and a star')).toThrow(/Cannot extend/);
  expect(() => edit(chests, 'Add a chest near the entrance')).toThrow(/position/);
});

test('multiple groups are placed in order, without overwriting existing IDs, rules or routes', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  const start = edit({ walk, definitions: [] }, 'Create a game with one treasure chest and a crystal');
  start.definitions[0].rules.push({ event: 'collected', action: { type: 'showMessage', text: 'Found' } });
  const prior = structuredClone(start.definitions);
  const pair = edit(start, 'Add a star and two coins');
  expect(pair.replace).toBe(false);
  expect(pair.definitions.slice(0, prior.length)).toEqual(prior);
  expect(pair.definitions.slice(-3).map(o => o.shape)).toEqual(['star', 'coin', 'coin']);
  expect(matchesRoute(pair.route, walk.spawn, pair.definitions)).toBe(true);
  const enemies = edit(pair, 'Füge eine Wache und zwei Verfolger hinzu');
  expect(enemies.route).toEqual(pair.route);
  expect(enemies.definitions.slice(-3).map(o => o.behavior)).toEqual(['guard', 'chase', 'chase']);
  const more = edit(enemies, 'Add one slow patrol, two fast chasers and a guard');
  expect(more.definitions.slice(-4).map(o => [o.behavior, o.speed])).toEqual([
    ['patrol', 0.65], ['chase', 2.4], ['chase', 2.4], ['guard', 1.2],
  ]);
  expect(() => edit(more, 'Add a patrol and a guard')).toThrow(/8 enemies/);
  expect(start.definitions).toEqual(prior);
});

test('a compound request cannot silently lose a group or fall back to a partial model plan', () => {
  const state = example(), before = structuredClone(state.definitions);
  for (const text of [
    'Add a chaser and two guards and a dragon', 'Add a star and two coins near the exit',
    'Add a guard and a dragon', 'Add a star and a spaceship', 'Add a coin, a guard and a dragon',
    'Füge drei Wachen und zwei Verfolger hinzu', 'Add a guard or two chasers',
    'Add 0 stars and a coin', 'Add 2.5 stars and two coins', 'Add four stars and two coins',
    'Add a fast guard and a chaser', 'Add two stars and remove a coin',
  ]) expect(() => localEditPlan(text, state)).toThrow();
  const text = 'Add a patrol and a guard';
  expect(() => proposeGame(commandPlan('Add a patrol'), state, text)).toThrow();
  expect(edit(state, text).definitions.slice(-2).map(o => o.behavior)).toEqual(['patrol', 'guard']);
  expect(state.definitions).toEqual(before);
});

test('a late placement failure leaves even the first group unapplied', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(1.5, 8)));
  walk.spawn = new Vector3(0, 0.04, 0);
  const state = edit({ walk, definitions: [] }, '1 gem');
  const before = structuredClone(state.definitions);
  expect(edit(state, 'Add a guard').definitions.at(-1).behavior).toBe('guard');
  expect(() => edit(state, 'Add a guard and three chasers')).toThrow(/No clear position/);
  expect(state.definitions).toEqual(before);
});

test('Pine Island leaves space for the tutorial chest after both enemies have been placed', async () => {
  const file = await readFile(new URL('../public/examples/pine-island.glb', import.meta.url));
  const project = JSON.parse(await readFile(new URL('../public/examples/pine-island.agc', import.meta.url), 'utf8'));
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const { scene } = await new GLTFLoader().parseAsync(data, '');
  const walk = analyzeWalk(scanEntries(scene), project.walk);
  walk.spawn = new Vector3().fromArray(project.walk.spawn);
  const base = edit({ walk, definitions: project.gameplay }, 'Erstelle ein Spiel mit zwei Sternen und einer Wache.');
  const pair = edit(base, 'Füge einen Verfolger hinzu.');
  const tuned = edit(pair, 'Mach nur den zweiten Gegner schneller.');
  const result = edit(tuned, 'Füge eine Schatztruhe hinzu.');
  expect(result.definitions.slice(0, -1)).toEqual(tuned.definitions);
  expect(result.definitions.at(-1).shape).toBe('chest');
  expect(matchesRoute(result.route, walk.spawn, result.definitions)).toBe(true);
  for (const { position: [x, , z] } of tuned.definitions.filter(o => o.type === 'enemy'))
    expect(routeGap(x, z, result.route)).toBeGreaterThanOrEqual(0.8);
});

test('a route cannot extend through a stationary guard in a narrow corridor', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(1.4, 16)));
  walk.spawn = new Vector3(0, 0.04, 0);
  const state = edit({ walk, definitions: [] }, '1 gem');
  expect(edit(state, 'Add a coin').definitions.at(-1).shape).toBe('coin');
  state.definitions.push(createEnemy([0, 0.6, -3], 'guard'));
  expect(() => edit(state, 'Add a coin')).toThrow(/Cannot extend/);
});

test('a targeted follow-up works locally and can be undone with a provider enabled', async ({ page }) => {
  const calls = [];
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.route('**/api/openai', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    calls.push(Object.keys(route.request().postDataJSON()));
    return route.fulfill({ json: { token: 'synthetic-test-token' } });
  });
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await page.locator('#gamePrompt').fill('2 gems and a chasing enemy');
  await page.locator('#previewPrompt').click();
  await page.locator('#applyPrompt').click();
  await page.locator('#aiSettings').click();
  await page.locator('#aiKey').fill('sk-' + 'synthetic-test-only-'.repeat(2));
  await page.locator('#aiEnable').click();
  await expect(page.locator('#promptMode')).toHaveText('OpenAI');
  await page.locator('#gamePrompt').fill('Mach nur den Verfolger langsamer');
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('Local edit');
  await expect(page.locator('#promptStatus')).toContainText('0.65 m/s');
  await page.locator('#applyPrompt').click();
  await page.locator('#undoPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('Restored');
  await page.locator('#gamePrompt').fill('Erstelle ein Spiel mit einem Stern, einer Münze und einer Schatztruhe und einer Wache.');
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('1 star, 1 coin, 1 treasure chest');
  await expect(page.locator('#promptStatus')).toContainText('stand guard');
  await expect(page.locator('#gameCount')).toHaveText('4/100');
  await page.locator('#applyPrompt').click();
  await expect(page.locator('#gameCount')).toHaveText('5/100');
  await page.locator('#gamePrompt').fill('Füge eine Wache und zwei Verfolger hinzu');
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('Add 2 enemies to chase');
  await page.locator('#applyPrompt').click();
  await expect(page.locator('#gameCount')).toHaveText('8/100');
  await page.locator('#undoPrompt').click();
  await expect(page.locator('#gameCount')).toHaveText('5/100');
  expect(calls).toEqual([['key']]);
});
