import { advanced } from './fixture.js';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createEnemy } from '../src/enemies.js';
import { localEditPlan, proposeGame } from '../src/game-prompt.js';
import { pickupRule } from '../src/pickup-rule.js';

const island = JSON.parse(readFileSync(new URL('../public/examples/pine-island.agc', import.meta.url), 'utf8'));
const enemy = (number, speed, behavior = 'patrol') => ({
  ...createEnemy([number, 0.6, 0], behavior, speed), name: 'Enemy ' + number,
});
function edit(definitions, text) {
  const scene = { definitions, walk: island.walk };
  return proposeGame(localEditPlan(text, scene), scene, text);
}

test('faster and slower keep their direction beyond the fast and slow presets', () => {
  const current = [enemy(1, 3.5), enemy(2, 0.4, 'chase')];
  for (const text of ['Make Enemy 1 faster', 'Speed up Enemy 1', 'Increase the speed of the patrol']) {
    const result = edit(current, text);
    expect(result.definitions).toEqual([{ ...current[0], speed: 4 }, current[1]]);
    expect(result.summary).toContain('4 m/s');
  }
  for (const text of ['Make the second enemy slower', 'Slow the chaser down', 'Reduce the speed of Enemy 2']) {
    const result = edit(current, text);
    expect(result.definitions).toEqual([current[0], { ...current[1], speed: 0.3 }]);
    expect(result.summary).toContain('0.3 m/s');
  }
  expect(current.map(o => o.speed)).toEqual([3.5, 0.4]);
});

test('relative edits respect groups, report the actual range and skip stationary guards', () => {
  const current = [enemy(1, 3), enemy(2, 1.2), enemy(3, 0.4, 'chase'), enemy(4, 0.1, 'guard')];
  const patrols = edit(current, 'Make all patrols faster');
  expect(patrols.definitions.map(o => o.speed)).toEqual([3.75, 2.4, 0.4, 0.1]);
  expect(patrols.summary).toContain('2.4–3.75 m/s');
  const slower = edit(current, 'Slow down all enemies');
  expect(slower.definitions.map(o => o.speed)).toEqual([0.65, 0.65, 0.3, 0.1]);
  expect(slower.summary).toContain('0.3–0.65 m/s');
  expect(slower.summary).toContain('Guards stay still');
  expect(() => edit(current, 'Make the patrol faster')).toThrow(/Several matches/);
});

test('speed limits reject a no-op, while a group with room to change still works', () => {
  const current = [enemy(1, 4), enemy(2, 0.1)];
  expect(() => edit(current, 'Speed up Enemy 1')).toThrow(/maximum speed of 4 m\/s/);
  expect(() => edit(current, 'Slow down Enemy 2')).toThrow(/minimum speed of 0.1 m\/s/);
  expect(edit(current, 'Make all enemies faster').definitions.map(o => o.speed)).toEqual([4, 2.4]);
  expect(edit(current, 'Make all enemies slower').definitions.map(o => o.speed)).toEqual([0.65, 0.1]);
});

test('absolute fast and slow commands still select the exact preset', () => {
  const current = [enemy(1, 3.5), enemy(2, 0.4)];
  expect(edit(current, 'Set the speed of all enemies to fast').definitions.map(o => o.speed)).toEqual([2.4, 2.4]);
  expect(edit(current, 'Make all enemies slow').definitions.map(o => o.speed)).toEqual([0.65, 0.65]);
});

test('a visible Star 2 and the second star select different rule sources after a deletion', () => {
  const star = n => ({ ...island.gameplay[0], shape: 'star', id: 'star-' + n, name: 'Star ' + n, rules: [] });
  const scene = { definitions: [star(2), island.gameplay[0], star(3), enemy(1, 1, 'guard')] };
  const source = text => pickupRule('When I collect ' + text + ', disable the guard', scene)
    .definitions.find(o => o.rules.length).id;
  expect(source('Star 2')).toBe('star-2');
  expect(source('Star #2')).toBe('star-2');
  expect(source('the second star')).toBe('star-3');
  expect(() => source('the star')).toThrow(/Several matches/);
  scene.definitions[0].name = 'Morning star';
  expect(() => source('Star 2')).toThrow();
  expect(source('the second star')).toBe('star-3');
});

test('named pickup and enemy references use the exact objects and reject duplicate labels', () => {
  const sentry = { ...enemy(2, 1, 'guard'), name: 'Bridge keeper' };
  const scene = { definitions: [...island.gameplay, enemy(1, 1, 'guard'), sentry] };
  const apply = () => pickupRule('When I collect Sun crystal, disable “Bridge keeper”.', scene);
  const result = apply();
  expect(result.definitions[0].rules).toEqual([{ event: 'collected', action: { type: 'deactivate', targetId: sentry.id } }]);
  expect(result.definitions.slice(1)).toEqual(scene.definitions.slice(1));
  expect(scene.definitions[0].rules).toEqual([]);
  scene.definitions.push({ ...sentry, id: 'other-guard', name: 'BRIDGE keeper' });
  expect(apply).toThrow(/Several matches/);
  scene.definitions.pop();
  scene.definitions.push({ ...island.gameplay[0], id: 'other-gem', name: 'Sun   Crystal' });
  expect(apply).toThrow(/Several matches/);
});

test('generated trigger names stay unique after deleting an earlier trigger', async ({ page }) => {
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await advanced(page, 'gamePanel');
  const select = page.locator('#gameObjectSelect');
  async function add(label) {
    await page.click('#addTrigger');
    await expect(page.locator('#gameName')).toHaveValue(label);
    return select.inputValue();
  }
  const first = await add('Trigger 3');
  const kept = await add('Trigger 4');
  await select.selectOption(first);
  await page.click('#gameDelete');
  await add('Trigger 5');
  await select.selectOption(kept);
  await expect(page.locator('#gameName')).toHaveValue('Trigger 4');
  await expect(page.locator('#gameCount')).toHaveText('4/100');
});
