import { advanced } from './fixture.js';
import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { createEnemy, findEnemyPosition } from '../src/enemies.js';
import { GameSession, simpleGameHint, validateGameplay } from '../src/gameplay.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const point = (x = 0, z = 0, y = 0) => new Vector3(x, y, z);
const gem = { type: 'collectible', id: 'gem', name: 'Gem', position: [0, 0.7, -2], size: [0.5, 0.5, 0.5], enabled: true, rules: [] };
const goal = { type: 'goal', id: 'goal', name: 'Home', position: [0, 1, 0], size: [1.4, 2, 1.4], enabled: true, requireAll: true, rules: [] };
function room(...obstacles) {
  const walk = analyzeWalk(scanEntries(floorMesh(), ...obstacles));
  walk.spawn = point(0, 0, 0.04);
  return walk;
}
function wall(x) {
  const mesh = new Mesh(new BoxGeometry(0.01, 3, 8));
  mesh.position.set(x, 1.5, 0);
  return mesh;
}

test('enemy schema rejects malformed settings, custom rules, runtime data and more than eight sentries', () => {
  const enemy = createEnemy([0, 0.6, 0]);
  expect(enemy).toMatchObject({ type: 'enemy', behavior: 'patrol', axis: 'x', speed: 1.2, radius: 1.5, size: [0.7, 1.2, 0.7] });
  for (const invalid of [
    { behavior: 'script' }, { axis: 'y' }, { radius: 0.24 }, { radius: 20.1 }, { speed: 4.1 },
    { speed: '1' }, { speed: 0 }, { speed: NaN }, { radius: Infinity }, { position: [1, 2] },
    { size: [1, 1, 1] }, { rules: [{}] }, { requireAll: false }, { direction: -1 },
  ]) expect(() => validateGameplay([{ ...enemy, ...invalid }])).toThrow('gameplay');
  const eight = Array.from({ length: 8 }, (_, i) => createEnemy([i, 0.6, 0]));
  expect(validateGameplay(eight)).toHaveLength(8);
  expect(() => validateGameplay([...eight, enemy])).toThrow('at most eight enemies');
});

test('patrol respects axis, speed and radius, and restart restores authored state', () => {
  const enemy = createEnemy([1, 0.6, 0], 'patrol', 2, 1, 'z');
  const game = new GameSession([enemy]);
  const walk = room();
  const position = game.enemies.get(enemy.id).position;
  game.tick(point(-3), 0.5, walk);
  expect(position.z).toBeCloseTo(1);
  expect(position.x).toBe(1);
  game.tick(point(-3), 1, walk);
  expect(position.z).toBeCloseTo(-1);
  expect(game.definitions[0]).toEqual(enemy);
  game.restart();
  expect(game.enemies.get(enemy.id).position.toArray()).toEqual(enemy.position);
  expect(game.enemies.get(enemy.id).direction).toBe(1);
});

test('a chase returns home outside its radius and a guard stays still', () => {
  for (const behavior of ['chase', 'guard']) {
    const enemy = createEnemy([0, 0.6, 0], behavior, 1, 3);
    const game = new GameSession([enemy]);
    const position = game.enemies.get(enemy.id).position;
    game.tick(point(2), 1);
    expect(position.x).toBeCloseTo(behavior === 'chase' ? 1 : 0);
    game.tick(point(5), 1);
    expect(position.x).toBeCloseTo(0);
  }
});

test('patrol and chase stop at walls and unsupported edges, and thin walls prevent catches', () => {
  const barrier = room(wall(1));
  const edge = analyzeWalk(scanEntries(floorMesh(2, 8)));
  for (const behavior of ['patrol', 'chase']) {
    for (const walk of [barrier, edge]) {
      const enemy = createEnemy([0, 0.6, 0], behavior, 4, 5);
      const game = new GameSession([enemy]);
      let maxX = 0;
      for (let i = 0; i < 120; i++) {
        game.tick(point(3), 1 / 120, walk);
        maxX = Math.max(maxX, game.enemies.get(enemy.id).position.x);
      }
      expect(maxX).toBeGreaterThan(0.5);
      expect(maxX).toBeLessThan(walk === barrier ? 0.66 : 1.001);
    }
  }
  const guard = new GameSession([createEnemy([0.68, 0.6, 0], 'guard')]);
  expect(guard.tick(point(1.32), 1 / 120, barrier)).toBeUndefined();
  expect(guard.tick(point(0.5), 1 / 120, barrier)).toBe('caught');
});

test('capture keeps progress, gives grace, avoids a free win at spawn and then allows victory', () => {
  const enemy = createEnemy([2, 0.6, -2], 'guard');
  const game = new GameSession([gem, goal, enemy]);
  const walk = room();
  expect(simpleGameHint(game, walk.spawn)).toContain('Press W');
  game.tick(point(0, -2));
  expect(game.tick(point(2, -2), 1 / 120, walk)).toBe('caught');
  expect(game.collected.has(gem.id)).toBe(true);
  expect(game.tick(walk.spawn, 1, walk)).toBeUndefined();
  expect(game.message).toContain('Caught');
  expect(game.won).toBe(false);
  game.tick(walk.spawn, 1.1, walk);
  expect(game.message).toContain('step back in');
  expect(game.won).toBe(false);
  game.tick(point(0, -1.5));
  game.tick(walk.spawn);
  expect(game.won).toBe(true);
  game.restart();
  expect(game.message).toBe('');
  expect(game.collected.size).toBe(0);
  expect(game.tick(point(2, -2), 1 / 120, walk)).toBe('caught');
});

test('a finish trigger at respawn requires a genuine return while ordinary triggers still work', () => {
  const walk = room();
  const enemy = createEnemy([2, 0.6, -2], 'guard');
  const exit = { ...gem, type: 'trigger', id: 'exit', position: goal.position, enabled: false, rules: [
    { event: 'enter', action: { type: 'deactivate', targetId: 'exit' } },
    { event: 'enter', action: { type: 'finishGame' } },
  ] };
  const key = { ...gem, rules: [{ event: 'collected', action: { type: 'activate', targetId: 'exit' } }] };
  const hint = { ...exit, enabled: true, id: 'hint', rules: [
    { event: 'enter', action: { type: 'showMessage', text: 'Welcome' } },
  ] };
  const game = new GameSession([key, exit, hint, enemy]);
  game.tick(walk.spawn);
  game.tick(point(0, -2));
  expect(game.tick(point(2, -2), 1 / 120, walk)).toBe('caught');
  game.tick(walk.spawn, 1, walk);
  expect(game.won).toBe(false);
  expect(game.ruleMessage).toBe('Welcome');
  game.tick(walk.spawn, 1.1, walk);
  expect(game.message).toContain('step back in');
  expect(game.won).toBe(false);
  game.tick(point(0, -1.5));
  game.tick(walk.spawn);
  expect(game.finishedBy).toBe('exit');
});

test('an enemy at spawn cannot cause a respawn loop, and activation rules still work', () => {
  const enemy = { ...createEnemy([0, 0.6, 0], 'guard'), enabled: false };
  const activate = { ...gem, rules: [{ event: 'collected', action: { type: 'activate', targetId: enemy.id } }] };
  const game = new GameSession([enemy, activate]);
  expect(game.tick(point())).toBeUndefined();
  game.tick(point(0, -2));
  expect(game.tick(point())).toBe('caught');
  expect(game.tick(point(), 4)).toBeUndefined();
  game.tick(point(2));
  expect(game.tick(point())).toBe('caught');
  game.tick(point(2));
  expect(game.tick(point(), 0.5)).toBeUndefined();
  game.restart();
  expect(game.enabled.get(enemy.id)).toBe(false);
});

test('placement chooses visible, supported positions off the gem route and never forces a crowded spawn', () => {
  const walk = room(wall(1));
  const route = [[0, 0, 0], [0, 0, -2], [0, 0, 0]];
  const first = findEnemyPosition(walk, [goal, gem], route);
  const [x, y, z] = first;
  expect(x).toBeLessThan(-1);
  expect(z).toBeLessThan(0);
  expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(2);
  expect(walk.validateSpawn(point(x, z, y - 0.6)).valid).toBe(true);
  const second = findEnemyPosition(walk, [goal, gem, createEnemy(first)], route);
  expect(new Vector3().fromArray(second).distanceTo(new Vector3().fromArray(first))).toBeGreaterThan(1);
  const tiny = analyzeWalk(scanEntries(floorMesh(2, 2)));
  expect(findEnemyPosition(tiny, [])).toBeNull();
  expect(findEnemyPosition(null, [])).toBeNull();
});

test('Pine Island enemy controls validate edits and restore the placed model after play', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  await page.getByRole('button', { name: 'Try example' }).click();
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await advanced(page, 'gamePanel');
  await page.locator('#addEnemy').click();
  await expect(page.locator('#enemyOptions')).toBeVisible();
  await expect(page.locator('#game-size-x')).toBeDisabled();
  await expect(page.locator('#gameRuleSection')).toBeHidden();
  await page.locator('#enemyBehavior').selectOption('guard');
  await expect(page.locator('#enemyAxis')).toBeDisabled();
  await expect(page.locator('#enemySpeed')).toBeDisabled();
  await page.locator('#enemyBehavior').selectOption('patrol');
  await page.locator('#enemyAxis').selectOption('z');
  await expect(page.locator('#enemyAxis')).toHaveValue('z');
  const edit = async (id, value) => {
    const field = page.locator('#' + id);
    await field.fill(String(value));
    await field.press('Tab');
  };
  await edit('enemySpeed', 10);
  await expect(page.locator('#enemySpeed')).toHaveValue('1.2');
  await page.locator('#enemyBehavior').selectOption('chase');
  await edit('enemyRadius', 4);
  await edit('enemySpeed', 2);
  // Use the centre of the bridge so the movement check is independent of
  // automatic placement and the sentry has a clear line to the start.
  await edit('game-position-x', 0);
  await edit('game-position-y', 2.62);
  await edit('game-position-z', 0);
  const id = await page.locator('#gameObjectSelect').inputValue();
  const modelPosition = () => page.evaluate(id =>
    window.agcDebug.gameplay.editor.nodes.get(id).position.toArray(), id);
  const origin = await modelPosition();
  expect(origin).toEqual([0, 2.62, 0]);
  await page.locator('#gameBtn').click();
  await expect.poll(async () => (await modelPosition())[2]).toBeGreaterThan(0.2);
  await page.locator('#gameExit').click();
  expect(await modelPosition()).toEqual(origin);
  await page.locator('#gameDelete').click();
  await page.locator('#addGoal').click();
  await expect(page.locator('#game-size-x')).toBeEnabled();
  await expect(page.locator('#enemyOptions')).toBeHidden();
  expect(errors).toEqual([]);
});
