import { test, expect } from '@playwright/test';
import { Box3, Group, Mesh, PlaneGeometry, Vector3 } from 'three';
import { scanScale, scaledPose, scaleForLength } from '../src/room-scale.js';
import { recommendPreset } from '../src/scan-intelligence.js';
import { createStarterGame } from '../src/starter-game.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';
import { scanFile } from './fixture.js';

test('room dimensions preserve metres, while unit guesses remain suggestions', () => {
  for (const dimensions of [[2.5, 2.4, 3], [9, 2.8, 11], [1.1, 2.5, 7]]) {
    const info = scanScale(dimensions);
    expect(info).toMatchObject({ room: true, miniature: false, canFit: false, suggestedFactor: null });
    expect(info.message).toContain('1:1');
    expect(recommendPreset({ bounds: { dimensions }, triangles: 250000 })).toBe('Room');
  }
  expect(scanScale([.85, .25, .7])).toMatchObject({ room: false, miniature: true, canFit: true });
  expect(scanScale([2, 0, 2])).toMatchObject({ room: false, miniature: false, canFit: true });
  expect(scanScale([320, 255, 580])).toMatchObject({ miniature: false, length: 580, suggestedFactor: .01 });
  expect(scanScale([3200, 2550, 5800])).toMatchObject({ miniature: false, suggestedFactor: null });
  expect(scanScale([3200, 2550, 5800]).message).toContain('millimetres');
  expect(scanScale([330, 20, 400]).suggestedFactor).toBeNull();
});

test('manual calibration preserves the floor centre and never mutates an invalid pose', () => {
  const root = new Group();
  root.position.set(12, 11, -14);
  root.scale.set(-2, 2, 2);
  const box = new Box3(new Vector3(2, 1, 1), new Vector3(6, 4, 9));
  const bounds = { box, center: box.getCenter(new Vector3()), size: box.getSize(new Vector3()) };
  const { scale, position } = scaledPose(root, bounds, scaleForLength(8, 4));
  expect(scale.toArray()).toEqual([-1, 1, 1]);
  expect(position.toArray()).toEqual([8, 6, -4.5]);
  expect(bounds.center.toArray()).toEqual([4, 2.5, 5]);
  for (const value of [NaN, Infinity, 0, -1]) {
    expect(() => scaleForLength(value, 4)).toThrow();
    expect(() => scaleForLength(4, value)).toThrow();
  }
  for (const factor of [-1, .001, 2000, Infinity]) expect(() => scaledPose(root, bounds, factor)).toThrow();
  expect(root.scale.toArray()).toEqual([-2, 2, 2]);
  expect(root.position.toArray()).toEqual([12, 11, -14]);
});

test('a larger upward-facing roof does not outrank the room floor below it', () => {
  const roof = floorMesh(5, 5, 0, 2.7);
  const walk = analyzeWalk(scanEntries(floorMesh(4, 4), roof));
  expect(walk.regions.map(region => region.id)).toEqual([1, 2]);
  expect(walk.activeRegion.id).toBe(2);
  expect(walk.spawn.y).toBeCloseTo(.04);
  expect(walk.validateSpawn(walk.spawn).valid).toBe(true);
  // A detached lower island should not change the ordinary area ranking.
  const separate = analyzeWalk(scanEntries(floorMesh(4, 4, 15), roof));
  expect(separate.activeRegion.id).toBe(1);
  expect(separate.spawn.y).toBeCloseTo(2.74);
});

// A small room with a wall and either a dense floor or just a fragment of
// floor. No camera, private model, image or exporter metadata is required.
function smallRoom(segments, width) {
  const points = [], indices = [];
  for (let z = 0; z <= segments; z++) {
    for (let x = 0; x <= segments; x++) {
      points.push((x / segments - .5) * width, 0, (z / segments - .5) * width);
      if (x === segments || z === segments) continue;
      const a = z * (segments + 1) + x, b = a + segments + 1;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const w = points.length / 3;
  points.push(-1.4, 0, -1.4, 1.4, 0, -1.4, 1.4, 2.5, -1.4, -1.4, 2.5, -1.4, 1.4, 0, 1.4);
  indices.push(w, w+1, w+2, w, w+2, w+3, w+1, w+2, w+4);
  return scanFile(points, indices);
}

test('small rooms retain their scale even when the floor is incomplete', async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', smallRoom(1, .2));
  await expect(page.locator('#playState')).toHaveText('Check spawn');
  await expect(page.locator('#fitScanBtn')).toBeHidden();
  await expect(page.locator('#undoFitBtn')).toBeHidden();
  expect(await page.evaluate(() => window.agcDebug.objects[0].root.scale.toArray())).toEqual([1, 1, 1]);
});

test('a dense room can find a safe player start by simplifying collisions at 1:1', async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', smallRoom(96, 2.8));
  await expect(page.locator('#loadingOverlay')).toBeHidden();
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await expect(page.locator('#walkStatus')).toContainText('Collision Proxy');
  await expect(page.locator('#fitScanBtn')).toBeHidden();
  const result = await page.evaluate(() => {
    const { objects, walk: { data } } = window.agcDebug;
    return { scale: objects[0].root.scale.toArray(), height: data.spawn.y, valid: data.validateSpawn(data.spawn).valid };
  });
  expect(result.scale).toEqual([1, 1, 1]);
  expect(result.height).toBeCloseTo(.04);
  expect(result.valid).toBe(true);
});

test('dense indoor floors start near the centre with a playable round trip', () => {
  const wall = new Mesh(new PlaneGeometry(7, 2.6));
  wall.position.set(0, 1.3, -3);
  const data = analyzeWalk(scanEntries(floorMesh(7, 6, 0, 0, 0, 90, 78), wall));
  expect(data.triangles).toHaveLength(90 * 78 * 2 + 2);
  expect(Math.hypot(data.spawn.x, data.spawn.z)).toBeLessThan(.1);
  expect(data.nearby(data.spawn).length).toBeLessThan(1000);
  const game = createStarterGame(data);
  expect(game?.route.length).toBeGreaterThanOrEqual(3);
  const gem = game.definitions.find(o => o.type === 'collectible');
  expect(Math.hypot(gem.position[0] - data.spawn.x, gem.position[2] - data.spawn.z)).toBeGreaterThanOrEqual(2.25 - 1e-4);
});
