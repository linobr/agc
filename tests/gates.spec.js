import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { GameSession, validateGameplay } from '../src/gameplay.js';
import { GameplayEditor } from '../src/gameplay-editor.js';
import { constrainGates } from '../src/gate.js';
import { parseProject, projectVersion } from '../src/project.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';
import { advanced } from './fixture.js';

const object = (id, type, x, z, fields = {}) => ({
  id, name: id, type, position: [x, .75, z], size: [.5, 1.5, .5], enabled: true, rules: [], ...fields,
});
const gate = object('Gate', 'trigger', 0, 0, { position: [0, 1.4, 0], size: [2.6, 2.8, .32], gate: true });
const finish = object('Finish', 'goal', 0, -3, { requireAll: false, requireCheckpoints: true });
const floor = () => analyzeWalk(scanEntries(floorMesh(10, 10)));

test('only plain gates and goals accept the new boolean flags', () => {
  const enter = { event: 'enter', action: { type: 'finishGame' } };
  expect(validateGameplay([gate, finish])).toEqual([gate, finish]);
  for (const invalid of [
    { ...gate, gate: 'true' }, { ...gate, rules: [enter] }, { ...gate, requireCheckpoints: true },
    { ...finish, gate: true }, { ...finish, requireCheckpoints: 1 }, { ...finish, visited: [] },
  ]) expect(() => validateGameplay([invalid])).toThrow('gameplay');
  expect(() => validateGameplay([{ ...gate, gate: false, rules: [enter] }])).not.toThrow();
});

test('the timber gate blocks a jumping sprint in both directions, opens at 3/3 and closes on restart', () => {
  for (const side of [-1, 1]) {
    const walk = floor();
    walk.spawn.set(0, .04, side * 2);
    const definitions = [gate, ...[1, 2, 3].map(x => object('Gem ' + x, 'collectible', x, side * 2))];
    const session = new GameSession(definitions);
    const player = new WalkPlayer(walk);
    const editor = Object.create(GameplayEditor.prototype);
    editor.definitions = definitions;
    editor.nodes = new Map(definitions.map(o => [o.id, editor.makeNode(o)]));
    const model = editor.nodes.get(gate.id);
    const closed = () => {
      editor.sync(session);
      expect(model.visible && model.getObjectByName('gate-frame').visible).toBe(true);
      return model.getObjectByName('gate-doors').visible;
    };
    function step(frames, x = 0, z = 0, sprintJump = false) {
      for (let i = 0; i < frames; i++) {
        const previous = player.position.clone();
        player.step(1/120, x, z, sprintJump && !i, sprintJump);
        constrainGates(session, player, previous);
        session.tick(player.position, 1/120, walk, player.grounded);
      }
    }
    step(50);
    step(150, 0, -side, true);
    expect(player.position.z).toBeCloseTo(side * .46);
    expect(session.message).toContain('0/3');
    expect(closed()).toBe(true);
    step(62, 0, side);
    step(80, 1);
    expect(session.collected.size).toBe(2);
    expect(closed()).toBe(true);
    step(40, 1);
    expect(session.collected.size).toBe(3);
    expect(closed()).toBe(false);
    step(120, -1);
    step(160, 0, -side);
    expect(player.position.z * side).toBeLessThan(-1.9);
    session.restart();
    expect(closed()).toBe(true);
    step(120, 0, side);
    expect(player.position.z).toBeCloseTo(-side * .46);
    session.enabled.set(gate.id, false);
    editor.sync(session);
    expect(model.visible).toBe(false);
    step(80, 0, side);
    expect(player.position.z * side).toBeGreaterThan(1);
  }
});

test('ordered flags reject shortcuts, preserve the latest save and clear on restart', () => {
  const walk = floor(), a = new Vector3(0, .01, 1), b = new Vector3(0, .01, -1), end = new Vector3(0, .01, -3);
  const flags = [object('A', 'checkpoint', 0, 1), object('Off', 'checkpoint', 0, 0, { enabled: false }),
    object('B', 'checkpoint', 0, -1)];
  const game = new GameSession([...flags, finish]);
  const visit = point => game.tick(point, 1/120, walk);
  visit(b);
  expect(game.message).toContain('Reach A next');
  expect(game.checkpointId).toBeNull();
  game.tick(a, 1/120, walk, false);
  expect(game.visited.size).toBe(0);
  visit(a);
  visit(end);
  expect(game.won).toBe(false);
  expect(game.message).toContain('1/2 checkpoints');
  expect(game.nextCheckpoint.id).toBe('B');
  visit(b);
  visit(a);
  expect(game.checkpointId).toBe('B');
  expect(game.checkpointProgress).toEqual({ count: 2, total: 2 });
  game.returnToSpawn(game.checkpoint, true);
  visit(b);
  expect([...game.visited]).toEqual(['A', 'B']);
  visit(end);
  expect(game.won).toBe(true);
  game.restart();
  expect(game.checkpointProgress).toEqual({ count: 0, total: 2 });
  expect(game.checkpoint).toBeNull();
  visit(end);
  expect(game.won).toBe(false);

  const legacy = new GameSession([...flags, { ...finish, requireCheckpoints: false }]);
  legacy.tick(b, .01, walk);
  legacy.tick(a, .01, walk);
  expect(legacy.checkpointId).toBe('A');
  legacy.tick(end, .01, walk);
  expect(legacy.won).toBe(true);
});

test('an item enabling a checkpoint at the finish cannot bypass the new requirement', () => {
  const walk = floor();
  const game = new GameSession([
    { ...finish, requireAll: true },
    object('A', 'checkpoint', 0, 1, { enabled: false }),
    object('Gem', 'collectible', 0, -3, { rules: [
      { event: 'collected', action: { type: 'activate', targetId: 'A' } },
    ] }),
  ]);
  const editor = Object.create(GameplayEditor.prototype);
  editor.definitions = game.definitions;
  editor.nodes = new Map(editor.definitions.map(o => [o.id, editor.makeNode(o)]));
  const goal = editor.nodes.get('Finish').children[2];
  const flag = editor.nodes.get('A');
  const end = new Vector3(0, .01, -3);
  game.tick(end, .01, walk);
  editor.sync(game);
  expect(game.collected.size).toBe(1);
  expect(game.won).toBe(false);
  expect(flag.visible).toBe(true);
  expect(flag.children.at(-1).material.color.getHex()).toBe(0xffdf68);
  expect(goal.material.color.getHex()).toBe(0xee9933);
  game.tick(new Vector3(0, .01, 1), .01, walk);
  editor.sync(game);
  expect(goal.material.color.getHex()).toBe(0x23a965);
  game.tick(end, .01, walk);
  expect(game.won).toBe(true);
});

test('gate and ordered finish stay editable after saving and reopening', async ({ page }) => {
  await page.route('**/api/**', route => route.abort());
  await page.goto('./');
  await advanced(page, 'gamePanel');
  await page.click('#addTrigger');
  const gateOption = page.getByLabel('Solid gate until all required items are collected');
  await gateOption.check();
  await expect(page.locator('#gameRuleSection')).toBeHidden();
  await page.click('#addGoal');
  const orderedOption = page.getByLabel('Require checkpoints in list order');
  await orderedOption.check();
  const saved = page.waitForEvent('download');
  await page.click('#exportBtn');
  const buffer = await readFile(await (await saved).path());
  const savedProject = JSON.parse(buffer);
  const { gameplay } = savedProject;
  expect(savedProject.version).toBe(14);
  expect(gameplay).toMatchObject([{ gate: true, rules: [] }, { requireCheckpoints: true }]);
  for (const o of [gate, finish, { ...gate, gate: false }, { ...finish, requireCheckpoints: false }]) {
    expect(projectVersion([o])).toBe(14);
    const downgraded = { ...savedProject, version: 5, gameplay: [o] };
    expect(() => parseProject(JSON.stringify(downgraded))).toThrow('version 14');
  }
  await page.setInputFiles('#projectInput', { name: 'gates.agc', mimeType: 'application/json', buffer });
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await advanced(page, 'gamePanel');
  await page.selectOption('#gameObjectSelect', gameplay[1].id);
  await expect(orderedOption).toBeChecked();
  await orderedOption.uncheck();
  await page.selectOption('#gameObjectSelect', gameplay[0].id);
  await expect(gateOption).toBeChecked();
  const waitForFlags=page.getByLabel('Also wait for checkpoints');
  await waitForFlags.check();
  const withFlags=await page.evaluate(()=>window.agcDebug.gameplay.editor.definitions);
  expect(withFlags[0]).toMatchObject({gate:true,checkpointGate:true});
  expect(projectVersion(withFlags)).toBe(15);
  await gateOption.uncheck();
  await page.click('#gameAddRule');
  await expect(gateOption).toBeDisabled();
  const definitions = await page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
  expect(definitions[0]).not.toHaveProperty('checkpointGate');
  expect(definitions[0].rules).toHaveLength(1);
  expect(definitions[0]).not.toHaveProperty('gate');
  expect(definitions[1]).not.toHaveProperty('requireCheckpoints');
  expect(projectVersion(definitions)).toBe(5);
});
