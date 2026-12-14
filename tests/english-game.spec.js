import { openPromptMenu } from './fixture.js';
import { test, expect } from '@playwright/test';
import { commandPlan, localEditPlan, proposeGame } from '../src/game-prompt.js';
import { analyzeWalk } from '../src/walk.js';
import { scanEntries, floorMesh } from './walk-fixtures.js';

function scene() {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  const start = 'Create a game with one gem';
  return { walk, ...proposeGame(commandPlan(start), { walk, definitions: [] }, start) };
}

test('English descriptions preserve quantities, roles, speed and collectible shapes', () => {
  const initial = scene();
  for (const [text, pickups, enemies, role = 'patrol', pace = 'normal'] of [
    ['Turn this scan into a treasure hunt with two stars and a guard.', ['star', 'star'], 1, 'guard'],
    ['Make a game where I collect three coins and avoid two patrolling enemies.', ['coin', 'coin', 'coin'], 2],
    ["I'd like you to create a game where the player needs to collect 3 gems and return to the start.", ['gem', 'gem', 'gem'], 0],
    ['Could you turn my map into a game with 3 coins, a chest and a guard?', ['coin', 'coin', 'coin', 'chest'], 1, 'guard'],
    ['Make a game with two gems and a return goal', ['gem', 'gem'], 0],
    ['Build a game where I have to pick up three stars while avoiding a guard.', ['star', 'star', 'star'], 1, 'guard'],
    ['Create a new treasure hunt with one enemy that patrols and two gems.', ['gem', 'gem'], 1],
    ['Give me a game with 2 gems & 1 guard', ['gem', 'gem'], 1, 'guard'],
    ['Create a game where you collect three coins and dodge a fast enemy that chases you', ['coin', 'coin', 'coin'], 1, 'chase', 'fast'],
    ['Make a three-coin treasure hunt with a guard.', ['coin', 'coin', 'coin'], 1, 'guard'],
    ['Create a game with three gems and two enemies that chase me slowly.', ['gem', 'gem', 'gem'], 2, 'chase', 'slow'],
    ['Would you please turn my 3D scan into a game where the player collects a coin, a star and a treasure chest, then returns to the starting point?', ['coin', 'star', 'chest'], 0],
    ['Build a game in which players collect two gems and avoid an enemy that stands guard.', ['gem', 'gem'], 1, 'guard'],
  ]) {
    const plan = commandPlan(text);
    expect(plan, text).toEqual({ action: 'create', gems: pickups.length, enemies, behavior: role, pace });
    const proposal = proposeGame(plan, initial, text);
    expect(proposal.replace, text).toBe(true);
    expect(proposal.definitions.filter(o => o.type === 'collectible').map(o => o.shape ?? 'gem'), text).toEqual(pickups);
    expect(proposal.definitions.filter(o => o.type === 'goal' && o.requireAll), text).toHaveLength(1);
    expect(proposal.definitions.filter(o => o.type === 'enemy').map(o => o.behavior), text).toEqual(Array(enemies).fill(role));
  }
});

test('English additions extend the current scene and never drop previous rules', () => {
  const state = scene();
  state.definitions[0].rules.push({ event: 'collected', action: { type: 'showMessage', text: 'Well done!' } });
  const before = structuredClone(state.definitions);
  for (const [text, behavior, speed, count] of [
    ['Add two enemies that chase the player.', 'chase', 1.2, 2],
    ['Spawn a slow enemy that follows me.', 'chase', 0.65, 1],
    ['Add a guard to my game.', 'guard', 1.2, 1],
    ['Add two more enemies who follow the player.', 'chase', 1.2, 2],
    ['Please add a couple of coins to the map.', 'coin', undefined, 2],
    ['I’d like to put a star on this map, please.', 'star', undefined, 1],
  ]) {
    const proposal = proposeGame(commandPlan(text), state, text);
    expect(proposal.replace, text).toBe(false);
    expect(proposal.definitions.slice(0, before.length), text).toEqual(before);
    const added = proposal.definitions.slice(before.length);
    expect(added.map(o => [o.behavior ?? o.shape, o.speed]), text).toEqual(Array(count).fill([behavior, speed]));
  }
  expect(state.definitions).toEqual(before);
});

test('invalid English objectives, negation and extra actions cannot be partially applied', () => {
  const state = scene(), before = structuredClone(state.definitions);
  for (const text of [
    'Make a game where I collect two enemies and avoid a coin',
    'Make a game where I collect two stars and avoid a coin',
    'Make a game where I collect a star and avoid two guards and avoid a chaser',
    'Turn my scan into a game where I collect two gems or three stars',
    'Please do not turn this map into a game with three gems',
    'Turn my map into a game with two coins and remove the guard',
    'Could you add two stars and a return goal to my game?',
    'Create a game where I collect two stars and avoid removing a guard',
    'Spawn an enemy that chases the player and make it daytime',
    'Spawn two fast enemies that follow the player slowly',
    'Add two guards that chase me', 'Add a guard near the map entrance', 'Avoid adding two guards',
    'Turn my scan into a 3-coin game with a spaceship', 'Put two coins on this map and move the exit',
    'Turn my map into a game where I collect three stars and return to the lighthouse',
  ]) {
    expect(() => localEditPlan(text, state), text).toThrow();
    expect(() => proposeGame(commandPlan('2 gems and a guard'), state, text), text).toThrow();
  }
  expect(state.definitions).toEqual(before);
});

test('the English buttons, placeholder and portable tutorial work locally with a German browser locale', async ({ browser }) => {
  const page = await browser.newPage({ locale: 'de-CH' });
  try {
    const posts = [];
    page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
    await page.route('**/api/game-prompt', r => r.fulfill({ json: { available: false } }));
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.click('#tryIslandBtn');
    const input = page.locator('#gamePrompt');
    await expect(input).toBeVisible();
    await expect(page.locator('#promptHelp')).toContainText('English');
    await openPromptMenu(page);
    await page.getByRole('button', { name: '2 gems', exact: true }).click();
    await expect(input).toHaveValue('Create a game with two gems and a return goal');
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText('2 gems and a return goal');
    await page.click('#cancelPrompt');
    const apply = async text => {
      await input.fill(text);
      await page.click('#previewPrompt');
      await expect(page.locator('#applyPrompt'), text).toBeVisible();
      await page.click('#applyPrompt');
    };
    await apply(await input.getAttribute('placeholder'));
    await apply('Add a coin to the map.');
    await apply('Once I pick up the first star, turn off the guard.');
    await apply('Make it nighttime.');
    const objects = await page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
    expect(objects.filter(o => o.shape).map(o => o.shape)).toEqual(['star', 'star', 'coin']);
    expect(objects[0].rules[0].action).toEqual({ type: 'deactivate', targetId: objects.find(o => o.behavior === 'guard').id });
    await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
    await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
    expect(posts).toEqual([]);
  } finally {
    await page.close();
  }
});

test('English objectives match model replies and invalid ones never trigger a paid preview', async ({ page }) => {
  const sent = [];
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.route('**/api/openai', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    const body = route.request().postDataJSON();
    if (body.key) return route.fulfill({ json: { token: 'english-preview-session' } });
    if (body.disconnect) return route.fulfill({ json: {} });
    sent.push(body.prompt);
    return route.fulfill({ json: { plan: commandPlan('3 gems and two guards') } });
  });
  await page.goto('./');
  await page.click('#aiSettings');
  await page.fill('#aiKey', 'sk-' + 'synthetic-only-'.repeat(2));
  await page.click('#aiEnable');
  await page.click('#tryIslandBtn');
  const submit = async (text, local) => {
    await page.fill('#gamePrompt', text);
    await expect(page.locator('#previewPrompt')).toHaveText(local ? 'Preview locally' : 'Preview with OpenAI');
    await page.click('#previewPrompt');
  };
  await submit('Make a game where I collect a guard and avoid a star.', true);
  await expect(page.locator('#applyPrompt')).toBeHidden();
  expect(sent).toEqual([]);
  const first = 'Build a game where the player collects three gems and avoids two patrolling enemies.';
  await submit(first, false);
  await expect(page.locator('#promptStatus')).toContainText('does not match');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  const second = 'Could you please turn this scan into a treasure hunt with three gems and two guards?';
  await submit(second, false);
  await expect(page.locator('#promptStatus')).toContainText('OpenAI · Replace');
  await page.click('#applyPrompt');
  await expect(page.locator('#gameCount')).toHaveText('6/100');
  expect(sent).toEqual([first, second]);
});

test('a Mac model disagreement shows the exact English command and never substitutes for a broad idea', async ({ page }) => {
  const calls = [];
  await page.route('**/api/game-prompt', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: commandPlan('Add a slow patrol') });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#promptMode')).toHaveText('On-device AI');
  const text = 'Spawn a slow enemy that follows me.';
  await page.fill('#gamePrompt', text);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Showing the local command');
  await expect(page.locator('#promptStatus')).toContainText('chase you at 0.65 m/s');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await page.click('#applyPrompt');
  const enemy = await page.evaluate(() => window.agcDebug.gameplay.editor.definitions.at(-1));
  expect(enemy).toMatchObject({ behavior: 'chase', speed: 0.65 });
  const idea = 'Build a treasure hunt for my friends.';
  await page.fill('#gamePrompt', idea);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('needs a new collection game');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  expect(calls).toEqual([{ prompt: text }, { prompt: idea }]);
});
