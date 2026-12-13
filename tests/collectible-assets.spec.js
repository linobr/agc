import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { makeCollectibleModel } from '../src/collectible-model.js';
import { COLLECTIBLE_SHAPES, GameSession, simpleGameHint, validateGameplay } from '../src/gameplay.js';
import { parseProject, projectVersion } from '../src/project.js';
import { advanced, roomFile } from './fixture.js';

test('version 7 accepts only built-in shapes on collectibles, including legacy migration checks', async () => {
  const source = await readFile(new URL('../public/examples/production-game.agc', import.meta.url), 'utf8');
  const project = parseProject(source);
  const parse = version => parseProject(JSON.stringify({ ...project, version }));
  expect(() => parse(7)).toThrow('version 7 requires a collectible shape');
  const gem = project.gameplay.find(o => o.type === 'collectible');
  for (const shape of Object.keys(COLLECTIBLE_SHAPES)) {
    gem.shape = shape;
    expect(projectVersion(project.gameplay)).toBe(7);
    expect(parse(7).gameplay).toEqual(project.gameplay);
  }
  for (const version of [1, 2, 3, 4, 5, 6]) expect(() => parse(version)).toThrow('require version 7');
  for (const shape of ['gem', 'invalid', 'constructor', 'https://example.invalid/', null, 1, ['coin']]) {
    gem.shape = shape;
    expect(() => parse(7)).toThrow('collectible shape');
  }
  const goal = project.gameplay.find(o => o.type === 'goal');
  expect(() => validateGameplay([{ ...goal, shape: 'coin' }])).toThrow('unknown field');
  delete gem.shape;
  expect(projectVersion(project.gameplay)).toBe(5);
});

test('animated pickup models fit their contact volume and use the correct compass hint', () => {
  const goal = { id: 'goal', name: 'Goal', type: 'goal', enabled: true, position: [0, 1, 0],
    size: [2, 2, 2], requireAll: true, rules: [] };
  for (const [shape, label] of Object.entries(COLLECTIBLE_SHAPES)) {
    const root = makeCollectibleModel(shape);
    for (const elapsed of [0, .5, 1, 2, 3]) {
      root.userData.animate(elapsed, false, true);
      const bounds = new Box3().setFromObject(root.children[0], true);
      expect(bounds.isEmpty()).toBe(false);
      expect(new Box3(new Vector3(-.5, -.5, -.5), new Vector3(.5, .5, .5)).containsBox(bounds)).toBe(true);
    }
    const item = { id: 'token', name: 'Token', type: 'collectible', shape, enabled: true,
      position: [2, .7, 0], size: [.5, .5, .5], rules: [] };
    const session = new GameSession([item, goal]);
    expect(simpleGameHint(session, new Vector3())).toContain('collect the ' + label.toLowerCase());
    session.tick(new Vector3(2, 0, 0));
    session.tick(new Vector3());
    expect(session.won).toBe(true);
  }
});

async function save(page) {
  const pending = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  return JSON.parse(await readFile(await (await pending).path(), 'utf8'));
}

test('changing appearance preserves the pickup ID, rules and route through save and reopen', async ({ page }) => {
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await page.locator('#starterCount').selectOption('1');
  await page.locator('#starterBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('GAME TEST');
  await page.keyboard.press('Escape');
  await advanced(page, 'gamePanel');
  const selector = page.locator('#gameObjectSelect');
  await selector.selectOption({ index: 1 });
  await page.locator('#gameAddRule').click();
  const original = await save(page);
  expect(original.version).toBe(6);
  const appearance = page.locator('#collectibleShape');
  for (const shape of ['coin', 'chest', 'star']) await appearance.selectOption(shape);
  const saved = await save(page);
  expect(saved.version).toBe(7);
  expect(saved.route).toEqual(original.route);
  expect(saved.gameplay[0]).toEqual({ ...original.gameplay[0], shape: 'star' });
  await page.reload();
  await page.locator('#projectInput').setInputFiles({
    name: 'star.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(page.locator('#chooseProjectScan')).toBeVisible();
  await page.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await advanced(page, 'gamePanel');
  await selector.selectOption(saved.gameplay[1].id);
  await expect(appearance).toBeHidden();
  await selector.selectOption(saved.gameplay[0].id);
  await expect(appearance).toHaveValue('star');
  await page.locator('#gameBtn').click();
  await expect(page.locator('#gameMessage')).toContainText('collect the star');
  await page.keyboard.press('Escape');
  await appearance.selectOption('gem');
  const restored = await save(page);
  expect(restored.version).toBe(6);
  expect(restored.gameplay).toEqual(original.gameplay);
});
