import { test, expect } from '@playwright/test';
import { Vector3 } from 'three';
import { createEnemy } from '../src/enemies.js';
import { GameSession } from '../src/gameplay.js';
import { isRuleRequest, pickupRule } from '../src/pickup-rule.js';

const star = { id: 'one', name: 'Star 1', type: 'collectible', shape: 'star', position: [0, .7, 0],
  enabled: true, size: [.5, .5, .5], rules: [] };
const guard = { ...createEnemy([7, .6, 1], 'guard'), name: 'Enemy 2' };
const scene = { definitions: [star, guard], route: [[0, 0, 0], [1, 0, 0]] };

test('spoken pickup conditions in either order bind the same collectible and enemy', () => {
  const expected = pickupRule('When I collect the star, disable the guard', scene);
  for (const text of [
    'Once I pick up the first star, turn off the guard.',
    'Make the guard disappear when I collect the star.',
    'After the player collects the star, disable Enemy 2.',
    'Can you please turn Enemy #2 off once I grab the star?',
    'As soon as the player picks up the star, the guard should disappear.',
    'As soon as you pick up a star, the guard disappears!',
    'When the star is collected, please disable the sentry.',
    'After picking up the star turn off the stationary enemy',
    'Disable the guard after I collect the star, please.',
    'Bitte deaktiviere die Wache, wenn ich den Stern einsammle.',
  ]) {
    expect(isRuleRequest(text), text).toBe(true);
    expect(pickupRule(text, scene), text).toEqual(expected);
  }
  expect(star.rules).toEqual([]);
  expect(isRuleRequest('Create a game where I collect two coins and a star')).toBe(false);
});

test('appearance activates a disabled enemy without enabling it before pickup', () => {
  const state = { definitions: [star, { ...guard, enabled: false }] };
  const preview = pickupRule('Make the guard appear once I collect the star.', state);
  expect(pickupRule('Once I pick up the star, turn the guard on.', state)).toEqual(preview);
  const session = new GameSession(preview.definitions);
  expect(session.enabled.get(guard.id)).toBe(false);
  session.tick(new Vector3(0, 0, 0));
  expect(session.enabled.get(guard.id)).toBe(true);
  session.restart();
  expect(session.enabled.get(guard.id)).toBe(false);
});

test('conditions reject negation, extra actions, partial references and ambiguous targets', () => {
  for (const text of [
    "Once I pick up the star, don't turn off the guard.",
    'Make the guard disappear before I collect the star.',
    'When the player collects the star, make the guard appear.',
    'When the player does not collect the star, turn off the guard.',
    'When I collect the star, disable Enemy #2 and add a coin.',
    'Turn off the guard and the chaser when I collect the star.',
    'Make the guard disappear when I collect the star or a coin.',
    'When the star is collected, turn off the guard near the bridge.',
    'Once I collect the star, disable Enemy #0.',
  ]) expect(() => pickupRule(text, scene), text).toThrow();
  const duplicate = { ...guard, id: 'other', name: 'Gegner 2' };
  for (const target of ['the guard', 'Enemy #2']) {
    expect(() => pickupRule('Turn off ' + target + ' when I grab the star', {
      definitions: [...scene.definitions, duplicate],
    })).toThrow(/Several matches/);
  }
  expect(star.rules).toEqual([]);
});

test('English lighting and pickup requests stay local with a model available and OpenAI connected', async ({ page }) => {
  const requests = [];
  await page.route('**/api/*', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    const body = route.request().postDataJSON();
    if (body.key) return route.fulfill({ json: { token: 'session-for-english-rules' } });
    if (body.disconnect) return route.fulfill({ json: {} });
    requests.push(body.prompt);
    return route.abort();
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#promptMode')).toHaveText('On-device AI');
  const preview = async (text, apply = true) => {
    await page.fill('#gamePrompt', text);
    if (await page.locator('#promptMode').innerText() === 'OpenAI')
      await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
    await page.click('#previewPrompt');
    if (apply) {
      await expect(page.locator('#applyPrompt')).toBeVisible();
      await page.click('#applyPrompt');
    } else await expect(page.locator('#applyPrompt')).toBeHidden();
  };
  await preview('Make it nighttime');
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  await page.click('#aiSettings');
  await page.fill('#aiKey', 'sk-' + 'simulated-only-'.repeat(2));
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await expect(page.locator('#promptMode')).toHaveText('OpenAI');
  await preview('Switch to daylight.');
  await expect(page.locator('#lightingMode')).toHaveValue('studio');
  await preview('Can you change the lighting to moonlight?');
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  await preview("Don't switch to day mode", false);
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  // Pine Island's hand-placed crystal is not on a generated gem route.
  // The local preview must identify the skipped action before applying daylight.
  const definitions = () => page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
  const before = await definitions();
  await page.fill('#gamePrompt', 'Make it daytime and add two gems');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Skipped Add 2 gems. Cannot extend this route safely.');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  expect(await definitions()).toEqual(before);
  await page.click('#applyPrompt');
  await expect(page.locator('#lightingMode')).toHaveValue('studio');
  expect(await definitions()).toEqual(before);
  await page.click('#undoPrompt');
  expect(await definitions()).toEqual(before);
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  await preview('Create a game with a coin and a guard');
  await preview('Make the guard disappear when I collect the coin.');
  const rules = () => page.evaluate(() => window.agcDebug.gameplay.editor.definitions[0].rules);
  expect((await rules())[0].action.type).toBe('deactivate');
  await page.click('#undoPrompt');
  expect(await rules()).toEqual([]);
  await page.click('#redoPrompt');
  expect((await rules())[0].action.type).toBe('deactivate');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  expect(requests).toEqual([]);
});
