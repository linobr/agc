import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { advanced, scanFile } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const pad = {
  id: 'pad', type: 'launchpad', name: 'Spinner', enabled: true, rules: [],
  position: [0, .12, 0], size: [1.6, .24, 1.6],
};
const dt = 1 / 120;

function scene(...meshes) {
  const data = analyzeWalk(scanEntries(floorMesh(), ...meshes));
  data.spawn = new Vector3(-1.5, .04, 0);
  return data;
}

function advance(player, frames, x = 0) {
  let peak = player.position.y;
  for (let i = 0; i < frames; i++) {
    player.step(dt, x);
    peak = Math.max(peak, player.position.y);
  }
  return peak;
}

test('grounded entry launches once, allows ordinary jumps after landing and rearms on exit', () => {
  const player = new WalkPlayer(scene(), [pad]);
  advance(player, 60);
  expect(player.launchVersion).toBe(0);
  advance(player, 34, 1);
  expect(player.launchVersion).toBe(1);
  expect(player.grounded).toBe(false);
  const peak = advance(player, 300);
  expect(peak).toBeGreaterThan(2.9);
  expect(peak).toBeLessThan(3.05);
  expect(player.grounded).toBe(true);
  expect(player.launchVersion).toBe(1);
  player.step(dt, 0, 0, true);
  expect(advance(player, 150)).toBeCloseTo(.88, 1);
  expect(player.launchVersion).toBe(1);
  advance(player, 30, -1);
  advance(player, 30, 1);
  expect(player.launchVersion).toBe(2);
  player.respawn();
  expect(player.velocity.length()).toBe(0);
  advance(player, 60);
  expect(player.grounded).toBe(true);
  expect(player.launchVersion).toBe(2);
  advance(player, 34, 1);
  expect(player.launchVersion).toBe(3);
});

test('the visible ellipse controls both launch and rearming on a resized pad', () => {
  const data = scene();
  data.spawn.set(-1.2, .04, .7);
  const player = new WalkPlayer(data, [{ ...pad, size: [3.2, .24, 1.6] }]);
  // Both points are inside the bounding box. Only the second is inside the ring.
  advance(player, 60);
  expect(player.launchVersion).toBe(0);
  player.position.z = .4;
  advance(player, 300);
  expect(player.launchVersion).toBe(1);
  expect(player.grounded).toBe(true);
  player.position.z = .7;
  player.step(dt);
  player.position.z = .4;
  player.step(dt);
  expect(player.launchVersion).toBe(2);
});

test('a low ceiling stops a boost and overlapping pads do not bounce the player repeatedly', () => {
  const roof = new Mesh(new BoxGeometry(8, .1, 8));
  roof.position.y = 2.3;
  const player = new WalkPlayer(scene(roof), [pad, { ...pad, id: 'second' }]);
  advance(player, 60);
  advance(player, 34, 1);
  expect(advance(player, 180)).toBeCloseTo(.45, 2);
  expect(player.launchVersion).toBe(1);
  expect(player.grounded).toBe(true);
  expect(player.position.y).toBeCloseTo(0, 2);
});

test('a jump across the pad and walking directly above it on a higher floor do not trigger it', () => {
  const player = new WalkPlayer(scene(floorMesh(8, 8, 0, 4)), [pad]);
  advance(player, 60);
  player.step(dt, 1, 0, true);
  advance(player, 115, 1);
  expect(player.position.x).toBeGreaterThan(.8);
  expect(player.grounded).toBe(true);
  expect(player.launchVersion).toBe(0);
  player.respawn(new Vector3(0, 4.04, 0));
  advance(player, 80);
  expect(player.position.y).toBeCloseTo(4, 2);
  expect(player.launchVersion).toBe(0);
});

test('disabled pads respect both saved state and runtime rules on sloping ground', () => {
  const ramp = floorMesh();
  ramp.rotation.x += Math.PI / 18;
  const data = analyzeWalk(scanEntries(ramp));
  data.spawn = new Vector3(0, .18, .6);
  const off = new WalkPlayer(data, [{ ...pad, enabled: false }]);
  advance(off, 90);
  expect(off.grounded).toBe(true);
  expect(off.launchVersion).toBe(0);
  let active = false;
  const player = new WalkPlayer(data, [pad], item => item.id === pad.id && active);
  advance(player, 90);
  expect(player.launchVersion).toBe(0);
  active = true;
  player.step(dt);
  expect(player.launchVersion).toBe(1);
  expect(player.velocity.y).toBeGreaterThan(7);
});

test('pad-only projects reserve room for the starter and place the first goal away from spawn', async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]));
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await page.evaluate(pad => {
    window.agcDebug.gameplay.editor.load(Array.from({ length: 99 }, (_, i) => ({
      ...pad, id: 'pad-' + i, surface: true, size: [.3, .24, .3],
      position: [2 + (i % 10) / 2, .12, 2 + Math.floor(i / 10) / 2],
    })));
  }, pad);
  await page.click('#starterBtn');
  await expect(page.locator('#stepHint')).toContainText('100 objects');
  expect(await page.evaluate(() => window.agcDebug.gameplay.editor.definitions.length)).toBe(99);

  await page.evaluate(() => window.agcDebug.gameplay.editor.load([]));
  await advanced(page, 'gamePanel');
  await page.click('#addLaunchpad');
  await page.click('#addGoal');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  expect(await page.evaluate(() => {
    const { gameplay, walk } = window.agcDebug;
    const [pad, goal] = gameplay.editor.definitions;
    const { x, z } = walk.data.spawn;
    return pad.type === 'launchpad' && goal.type === 'goal' && Math.hypot(goal.position[0]-x, goal.position[2]-z) >= 2.25;
  })).toBe(true);
});
