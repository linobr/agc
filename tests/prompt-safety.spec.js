import { openPromptMenu } from './fixture.js';
import { test, expect } from '@playwright/test';
import { Vector3 } from 'three';
import { commandPlan, localEditPlan, proposeGame } from '../src/game-prompt.js';
import { isRuleRequest, pickupRule, canUseStarSwitch } from '../src/pickup-rule.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function edit(state, text) {
  return { walk: state.walk, ...proposeGame(commandPlan(text), state, text) };
}
function scene() {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  walk.spawn = new Vector3(0, 0.04, 0);
  return edit({ walk, definitions: [] }, 'Create a game with a star, a coin, a guard, a chaser and a patrol');
}

test('a numbered enemy is a unique visible name and an ordinal uses list order', () => {
  const state = edit(scene(), 'Remove the first enemy');
  const [chaser, patrol] = state.definitions.filter(o => o.type === 'enemy');
  expect(edit(state, 'Entferne Gegner 2').definitions.at(-1)).toEqual(patrol);
  expect(edit(state, 'Remove the second enemy').definitions.at(-1)).toEqual(chaser);
  expect(edit(state, 'Speed up enemy 2').definitions.at(-2)).toEqual({ ...chaser, speed: 2.4 });
  expect(() => edit(state, 'Remove enemy 1')).toThrow(/No matching/);
  patrol.name = 'Gegner 2';
  expect(() => edit(state, 'Remove enemy 2')).toThrow(/Several matches/);
  chaser.name = 'Custom';
  expect(edit(state, 'Remove enemy 2').definitions.at(-1)).toEqual(chaser);
});

test('place extends an existing game consistently and setting speed never adds opponents', () => {
  const state = scene();
  state.definitions[0].rules.push({ event: 'collected', action: { type: 'showMessage', text: 'A star!' } });
  for (const text of ['Setze eine Münze', 'Setze eine Münze und einen Stern', 'Place a coin', 'Place a coin and a star']) {
    const proposal = edit(state, text);
    expect(proposal.replace).toBe(false);
    expect(proposal.definitions.slice(0, 6)).toEqual(state.definitions);
    expect(proposal.definitions[6].shape).toBe('coin');
  }
  const fast = edit(state, 'Setze den zweiten Gegner auf schnelle Geschwindigkeit');
  expect(fast.definitions.at(-2).speed).toBe(2.4);
  expect(edit(fast, 'Setze die Geschwindigkeit der Gegner auf normal').definitions).toEqual(state.definitions);
  expect(edit(state, 'Mach den zweiten Gegner zu einer Wache').definitions.at(-2).behavior).toBe('guard');
});

test('reversed conditions bind the same IDs, and the star shortcut is only available for a usable rule', () => {
  const state = scene();
  const expected = pickupRule('When I collect the star, disable the guard', state);
  expect(canUseStarSwitch(state.definitions)).toBe(true);
  for (const text of ['Disable the guard when I collect the star', 'Please disable the guard after picking up the star.',
    'Deaktiviere die Wache, wenn ich den Stern einsammle.', 'Bitte deaktiviere die Wache sobald ich den Stern aufhebe.']) {
    expect(isRuleRequest(text)).toBe(true);
    expect(pickupRule(text, state)).toEqual(expected);
  }
  expect(canUseStarSwitch(expected.definitions)).toBe(false);
  expect(canUseStarSwitch(edit(state, 'Add another guard').definitions)).toBe(false);
  state.definitions[0].enabled = false;
  expect(canUseStarSwitch(state.definitions)).toBe(false);
  expect(() => pickupRule('Deactivate the guard when I collect the star', state)).toThrow(/Enable/);
});

test('unsupported edits, conditions, numbers and mixed actions stay local and do not create replacement proposals', () => {
  const state = scene(), before = structuredClone(state.definitions);
  for (const text of [
    'Mach die Münze grösser', 'Move the coin to the bridge', 'Füge einen Kristall neben dem Eingang hinzu',
    'Mach die Gegner beim Haus schneller', 'Make enemies outside faster', 'Mach die Gegner auf der Brücke schneller',
    'Make enemies faster unless they are blue', 'Make all enemies stop chasing me', 'Lass alle Gegner aufhören mich zu verfolgen',
    'Remove the speed of all enemies', 'Lösche die Geschwindigkeit aller Gegner', 'Add create two chasers',
    'Add one star and make the chaser faster', 'Füge einen Stern hinzu und mach den Verfolger schneller',
    'Add a guard or one star', 'Add a coin then change the weather', 'Add a star with a tree',
    'Create a game with 2 stars in moonlight', 'Add two patrols near the lighthouse',
    'Add eleven coins', 'Füge zwölf Gegner hinzu', 'Add a dozen guards', 'Add 1 or 2 gems', 'Add 1–3 chasers',
  ]) {
    expect(() => localEditPlan(text, state), text).toThrow();
    expect(() => proposeGame(commandPlan('1 gem'), state, text), text).toThrow();
  }
  expect(state.definitions).toEqual(before);
});

test('schema-valid provider output cannot swap actions, roles, counts or speeds', () => {
  const state = scene(), original = structuredClone(state.definitions);
  const text = 'Give me 3 gems and two guards', expected = commandPlan(text);
  expect(localEditPlan(text, state)).toBeNull();
  expect(proposeGame(expected, state, text).definitions).toHaveLength(6);
  for (const wrong of [
    commandPlan('Add two guards'), { ...expected, gems: 1 }, { ...expected, enemies: 1 },
    { ...expected, behavior: 'patrol' }, { ...expected, pace: 'slow' },
  ]) expect(() => proposeGame(wrong, state, text)).toThrow(/does not match/);
  expect(() => proposeGame(commandPlan('3 gems'), state, 'Add a guard')).toThrow();
  expect(() => proposeGame(commandPlan('Add a patrol'), state, 'Add a guard')).toThrow();
  expect(state.definitions).toEqual(original);
});

test('a broad game idea lets a provider choose a bounded new game but never update the old one', () => {
  const state = scene(), before = structuredClone(state.definitions);
  const generate = commandPlan('3 gems and two fast chasers');
  for (const text of ['Build a treasure hunt for my friends.', 'Eine spannende Schatzsuche für meine Freunde',
    'Ich möchte ein kurzes Abenteuer.', 'Please design a fun collection game']) {
    expect(localEditPlan(text, state)).toBeNull();
    expect(() => commandPlan(text)).toThrow(/specify the items/);
    const proposal = proposeGame(generate, state, text);
    expect(proposal.replace).toBe(true);
    expect(proposal.definitions.filter(o => o.type === 'collectible')).toHaveLength(3);
    expect(proposal.definitions.slice(-2).map(o => [o.behavior, o.speed])).toEqual([['chase', 2.4], ['chase', 2.4]]);
    for (const wrong of ['Make all enemies patrol', 'Add a chaser', 'Remove all enemies'])
      expect(() => proposeGame(commandPlan(wrong), state, text)).toThrow(/new collection game/);
  }
  for (const text of ['Delete the game for my friends', 'Build a treasure hunt for my friends and remove all enemies',
    'Eine spannende Schatzsuche für meine Freunde mit zwölf Gegnern', 'Build a treasure hunt near the bridge',
    'Make my second enemy a fun game', 'Create a 3 gem game for me', 'Build a treasure hunt without a goal']) {
    expect(() => localEditPlan(text, state), text).toThrow();
    expect(() => proposeGame(generate, state, text), text).toThrow();
  }
  expect(state.definitions).toEqual(before);
});

test('unsafe previews never spend a request and conflicting provider replies cannot be applied', async ({ page }) => {
  const prompts = [];
  const brief = 'Build a treasure hunt for my friends.';
  await page.route('**/api/game-prompt', r => r.fulfill({ json: { available: false } }));
  await page.route('**/api/openai', r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { available: true } });
    const body = r.request().postDataJSON();
    if (body.key) return r.fulfill({ json: { token: 'test-session' } });
    prompts.push(body.prompt);
    return r.fulfill({ json: { plan: commandPlan(body.prompt === brief ? '2 gems and a guard' : 'Add a patrol') } });
  });
  await page.goto('./');
  await page.click('#aiSetup');
  await page.fill('#aiKey', 'sk-' + 'test-session-only-'.repeat(2));
  await page.click('#aiEnable');
  await page.click('#tryIslandBtn');
  await openPromptMenu(page);
  await page.getByRole('button', { name: 'Treasure run' }).click();
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  await openPromptMenu(page);
  await expect(page.locator('#starSwitch')).toBeVisible();
  const preview = async (text, label) => {
    await page.fill('#gamePrompt', text);
    await expect(page.locator('#previewPrompt')).toHaveText(label);
    await page.click('#previewPrompt');
  };
  await preview('Deaktiviere die Wache, wenn ich den Stern einsammle.', 'Preview locally');
  await page.click('#applyPrompt');
  await openPromptMenu(page);
  await expect(page.locator('#starSwitch')).toBeHidden();
  await page.click('#promptPlus');
  await page.click('#undoPrompt');
  await openPromptMenu(page);
  await expect(page.locator('#starSwitch')).toBeVisible();
  for (const text of ['Add a star and make the guard faster', 'Füge zwölf Gegner hinzu', 'Make all enemies stop chasing me']) {
    await preview(text, 'Preview locally');
    await expect(page.locator('#applyPrompt')).toBeHidden();
  }
  expect(prompts).toEqual([]);
  await preview('Add a guard', 'Preview with OpenAI');
  await expect(page.locator('#promptStatus')).toContainText('does not match');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#gameCount')).toHaveText('5/100');
  await preview(brief, 'Preview with OpenAI');
  await expect(page.locator('#applyPrompt')).toHaveText('Replace gameplay');
  await expect(page.locator('#promptStatus')).toContainText('Replace all 5 gameplay objects');
  await expect(page.locator('#gameCount')).toHaveText('5/100');
  await page.click('#cancelPrompt');
  await expect(page.locator('#gameCount')).toHaveText('5/100');
  expect(prompts).toEqual(['Add a guard', brief]);
});
