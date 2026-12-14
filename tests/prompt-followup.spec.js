import { advanced, openPromptMenu } from './fixture.js';
import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { commandPlan, localEditPlan, proposeGame } from '../src/game-prompt.js';
import { pickupRule } from '../src/pickup-rule.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function edit(state, text) {
  return { walk: state.walk, ...proposeGame(commandPlan(text), state, text) };
}
function example() {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  walk.spawn = new Vector3(0, 0.04, 0);
  return edit({ walk, definitions: [] }, 'Create a game with a star, a coin, a guard, a chaser and a patrol');
}

test('pickup rules and edits share visible labels and ordinals even after a deletion', () => {
  const scene = edit(example(), 'Remove the first enemy');
  const target = text => pickupRule(text, scene).definitions[1].rules[0].action.targetId;
  const named = scene.definitions.at(-2), second = scene.definitions.at(-1);
  expect(target('Disable Enemy 2 when I collect the coin')).toBe(named.id);
  expect(target('Wenn ich die Münze einsammle, deaktiviere Gegner 2.')).toBe(named.id);
  expect(target('When I collect the first coin, disable the 2nd enemy.')).toBe(second.id);
  expect(target('Wenn ich die 1. Münze einsammle, deaktiviere den 2. Gegner.')).toBe(second.id);
  expect(edit(scene, 'Mach den 2. Gegner schneller').definitions.at(-1)).toEqual({ ...second, speed: 2.4 });
  expect(() => target('When I collect the coin, disable enemy 1')).toThrow(/No matching/);
  second.name = 'Gegner 2';
  expect(() => target('Disable Enemy 2 when I collect the coin')).toThrow(/Several matches/);
  second.name = 'Gegner 3';
  expect(edit(scene, 'Add a guard').definitions.at(-1).name).toBe('Enemy 4');
});

test('an additive request with a goal or a destination cannot become a destructive edit', () => {
  const scene = example();
  for (const text of [
    'Setze noch eine Münze und ein Ziel', 'Setze eine weitere Münze und ein Ziel', 'Setze eine Münze und ein Ziel hinzu',
    'Make all enemies move to the guard', 'Lass die Gegner sich zu einer Wache bewegen',
    'Make all enemies move to me faster', 'Lass alle Gegner sich zu mir schneller bewegen',
    'Set the speed of all enemies to patrol', 'Make the 2th enemy faster',
    'Erstelle eine spannende Schatzsuche mit zwei Sternen und keiner Wache',
    'Füge zwei Gegner hinzu, die mich nicht verfolgen', 'Make a fun treasure hunt with one star or two guards',
  ]) {
    expect(() => localEditPlan(text, scene), text).toThrow();
    expect(() => proposeGame(commandPlan('1 gem'), scene, text), text).toThrow();
  }
  expect(edit(scene, 'Setze noch eine Münze').replace).toBe(false);
  expect(edit(scene, 'Make the second enemy move faster').definitions.at(-2).speed).toBe(2.4);
});

test('counted ideas with descriptive titles still verify quantities and German relative clauses', () => {
  const scene = example();
  const text = 'Erstelle eine spannende Schatzsuche mit zwei Sternen und einem Gegner, der mich verfolgt.';
  const proposal = edit(scene, text);
  expect(proposal.definitions.map(o => o.shape ?? o.behavior ?? o.type)).toEqual(['star', 'star', 'goal', 'chase']);
  expect(() => proposeGame(commandPlan('1 gem and a guard'), scene, text)).toThrow(/does not match/);
  expect(commandPlan('Create a fun treasure hunt with three gems and a guard')).toMatchObject({ gems: 3, enemies: 1, behavior: 'guard' });
  expect(commandPlan('Füge zwei Gegner hinzu, die mich verfolgen.')).toMatchObject({ action: 'add', enemies: 2, behavior: 'chase' });
  expect(edit(scene, 'Die Wache soll mir langsam folgen').definitions.at(-3)).toMatchObject({ behavior: 'chase', speed: 0.65 });
  expect(localEditPlan('Eine spannende Schatzsuche für meine Freunde', scene)).toBeNull();
});

test('the editor prompt buttons build, tune and extend a game without a provider', async ({ page }) => {
  const posts = [];
  page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
  await page.route('**/api/game-prompt', r => r.fulfill({ json: { available: false } }));
  await page.goto('./');
  await page.click('#tryIslandBtn');
  const definitions = () => page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
  async function useButton(name) {
    await openPromptMenu(page);
    await page.getByRole('button', { name, exact: true }).click();
    await page.click('#previewPrompt');
    await page.click('#applyPrompt');
  }
  await useButton('2 gems');
  expect((await definitions()).map(o => o.type)).toEqual(['collectible','collectible','goal']);
  await useButton('+ Patrol');
  expect((await definitions()).at(-1).behavior).toBe('patrol');
  await openPromptMenu(page);
  await page.click('#moreExamples');
  await useButton('Slow chase');
  expect((await definitions()).at(-1)).toMatchObject({ behavior: 'chase', speed: 0.65 });
  await useButton('No enemies');
  const original = await definitions();
  expect(original).toHaveLength(3);
  await useButton('+ Chest');
  expect((await definitions()).slice(0, -1)).toEqual(original);
  expect((await definitions()).at(-1).shape).toBe('chest');
  await useButton('Night');
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  expect(posts).toEqual([]);
});

test('manual island enemies share unique numbers with German aliases and refuse ambiguous edits', async ({ page }) => {
  const posts = [];
  await page.route('**/api/game-prompt', route => {
    if (route.request().method() === 'POST') posts.push(route.request().method());
    return route.fulfill({ json: { available: true } });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await advanced(page, 'gamePanel');
  const select = page.locator('#gameObjectSelect');
  const name = page.locator('#gameName');
  async function add(expected) {
    await page.click('#addEnemy');
    await expect(name).toHaveValue(expected);
    return select.inputValue();
  }
  async function rename(label) {
    await name.fill(label);
    await name.press('Tab');
  }
  const first = await add('Enemy 1');
  const second = await add('Enemy 2');
  await select.selectOption(first);
  await page.click('#gameDelete');
  await add('Enemy 3');
  await rename('Gegner 3');
  await add('Enemy 4');
  await rename('Gegner 2');
  await page.click('#promptTab');
  await page.fill('#gamePrompt', 'Remove Enemy 2');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Several matches');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#gameCount')).toHaveText('5/100');
  await advanced(page, 'gamePanel');
  await select.selectOption(second);
  await expect(name).toHaveValue('Enemy 2');
  expect(posts).toEqual([]);
});
