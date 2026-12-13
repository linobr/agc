import { expect, test } from '@playwright/test';
import { challengeRequest } from '../src/challenges.js';
import { createEnemy } from '../src/enemies.js';
import { isRuleRequest, pickupRule, resolvePickup } from '../src/pickup-rule.js';
import { advanced, roomFile } from './fixture.js';

function gem(id, name) {
  return { id, name, type: 'collectible', position: [2, .7, 0], size: [.5, .5, .5], enabled: true, rules: [] };
}

test('challenge words in pickup and enemy names never override a rule or consume a mixed instruction', () => {
  const guard = { ...createEnemy([4, .6, 1], 'guard'), name: 'Timer' };
  const state = { definitions: [gem('a', 'Race Medal'), gem('b', 'Checkpoint Token'), gem('c', 'Timer'), guard] };
  for (const [text, index] of [
    ['When I collect the Race Medal, disable Timer.', 0],
    ['Disable the guard when I collect the Checkpoint Token.', 1],
    ['Once I grab “Race Medal”, turn off “Timer”.', 0],
    ['When I collect the Timer, disable the guard.', 2],
  ]) {
    expect(challengeRequest(text), text).toBeNull();
    expect(isRuleRequest(text), text).toBe(true);
    const { definitions } = pickupRule(text, state);
    expect(definitions[index].rules).toEqual([{ event: 'collected', action: { type: 'deactivate', targetId: guard.id } }]);
    expect(definitions.flatMap(o => o.rules)).toHaveLength(1);
  }
  for (const text of [
    'When I collect Race Medal, do not disable the guard.',
    'When I collect the Race Medal, disable Timer and add a checkpoint.',
    'When I collect Race, disable the guard.',
    'When I collect the Checkpoint Token or Race Medal, disable the guard.',
    'Disable the timer and add a guard.',
  ]) {
    expect(() => {
      const command = challengeRequest(text);
      if (!command) pickupRule(text, state);
    }, text).toThrow();
  }
  expect(challengeRequest('Disable the timer')).toEqual({ timeLimit: 0 });
  expect(state.definitions.flatMap(o => o.rules)).toEqual([]);
});

test('displayed names, shape order and duplicate labels remain distinct', () => {
  const first = gem('a', 'Gold gem 2'), named = gem('b', 'Gold gem');
  const items = [first, named];
  expect(resolvePickup('gold gem', items)).toBe(named);
  expect(resolvePickup('the first gold gem', items)).toBe(first);
  expect(() => resolvePickup('the gem', items)).toThrow(/exact name in quotes.*first gem/);
  const duplicates = [first, named, gem('c', 'GOLD   GEM')];
  for (const reference of ['gold gem', '“gold gem”'])
    expect(() => resolvePickup(reference, duplicates)).toThrow(/unique name/);
  expect(resolvePickup('the second gem', duplicates)).toBe(named);
  const other = { ...named, shape: 'coin' };
  expect(() => resolvePickup('gold gem', [first, other])).toThrow(/quotes/);
  expect(resolvePickup('"gold gem"', [first, other])).toBe(other);
});

for (const connected of [false, true]) {
  test(`English object names work locally in ${connected ? 'OpenAI' : 'Commands'} mode`, async ({ page }) => {
    const sent = [];
    await page.route('**/api/**', route => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({ json: { available: request.url().endsWith('/openai') } });
      const body = request.postDataJSON();
      if (body.key) return route.fulfill({ json: { token: 'named-pickups-only' } });
      if (body.disconnect) return route.fulfill({ json: {} });
      sent.push(body.prompt);
      return route.abort();
    });
    await page.goto('./');
    await page.setInputFiles('#fileInput', roomFile());
    const preview = async (text, expected, apply = true) => {
      await page.fill('#gamePrompt', text);
      await expect(page.locator('#previewPrompt')).not.toHaveText('Preview with OpenAI');
      await page.click('#previewPrompt');
      await expect(page.locator('#promptStatus')).toContainText(expected);
      if (apply) await page.click('#applyPrompt');
      else await expect(page.locator('#applyPrompt')).toBeHidden();
    };
    await preview('Create a game with a gem and a guard', 'Create 1 gem');
    await preview('Add a gem', 'extend the route');
    if (connected) {
      await page.click('#aiSettings');
      await page.fill('#aiKey', 'sk-' + 'synthetic-only-'.repeat(2));
      await page.check('#aiSingle');
      await page.click('#aiEnable');
    }
    await expect(page.locator('#promptMode')).toHaveText(connected ? 'OpenAI' : 'Commands');
    const items = () => page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
    const [first, second] = (await items()).filter(o => o.type === 'collectible');
    expect([first.name, second.name]).toEqual(['Gold gem', 'Gold gem 2']);
    await preview('Add a checkpoint at the gem', 'the first gem', false);
    await preview('Add a checkpoint at Gold gem', 'at “Gold gem”');
    const flag = (await items()).at(-1);
    expect(flag.type).toBe('checkpoint');
    expect([flag.position[0], flag.position[2]]).toEqual([first.position[0], first.position[2]]);
    const guard = (await items()).find(o => o.type === 'enemy');
    await advanced(page, 'gamePanel');
    for (const [object, name] of [[first, 'Race Medal'], [second, 'Checkpoint Token'], [guard, 'Timer']]) {
      await page.selectOption('#gameObjectSelect', object.id);
      await page.fill('#gameName', name);
      await page.locator('#gameName').press('Tab');
    }
    await page.click('#promptTab');
    await preview('When I collect the Race Medal, disable the guard and add a timer.', 'Try', false);
    await preview('When I collect the Race Medal, disable the guard.', 'Collect “Race Medal” to disable “Timer”');
    await preview('Disable Timer when I collect Checkpoint Token.', 'Collect “Checkpoint Token” to disable “Timer”');
    for (const item of (await items()).filter(o => o.type === 'collectible'))
      expect(item.rules).toEqual([{ event: 'collected', action: { type: 'deactivate', targetId: guard.id } }]);
    await expect(page.locator('#gameMode')).toHaveValue('0');
    if (connected) await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
    expect(sent).toEqual([]);
  });
}
