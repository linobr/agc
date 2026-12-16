import { test, expect } from '@playwright/test';
import { BoxGeometry, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { analyzeWalk, chaseCamera } from '../src/walk.js';
import { gameGuidance } from '../src/route-guidance.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';
import { roomFile, scanFile } from './fixture.js';

const floor = () => scanFile([-10,0,-10, -10,0,10, 10,0,10, 10,0,-10], [0,1,2,0,2,3]);
const view = page => page.evaluate(() => {
  const { camera, THREE, walk } = window.agcDebug;
  return {
    direction: camera.getWorldDirection(new THREE.Vector3()).toArray(),
    camera: camera.position.toArray(), player: walk.player?.position.toArray(),
  };
});

async function start(page, game = false) {
  await page.goto('./');
  await page.setInputFiles('#fileInput', game ? roomFile() : floor());
  await expect(page.locator('#starterBtn')).toBeVisible();
  const editor = await view(page);
  await page.click(game ? '#starterBtn' : '#walkBtn');
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  return editor;
}

test('turning in place retests walls and eye view stays inside the player capsule', () => {
  const wall = new Mesh(new BoxGeometry(.04, 6, 6));
  wall.position.set(-.8, 3, 0);
  const follow = chaseCamera(analyzeWalk(scanEntries(floorMesh(20,20), wall)));
  const camera = new PerspectiveCamera(), foot = new Vector3(0,.04,0);
  expect(follow(camera, foot, 0)).toBe(true);
  expect(camera.position.z).toBeCloseTo(4.1);
  const yaw = Math.PI / 2;
  expect(follow(camera, foot, .01, { yaw })).toBe(false);
  expect(camera.position.x).toBeGreaterThan(-.8);
  expect(camera.position.x).toBeLessThan(0);
  expect(camera.getWorldDirection(new Vector3()).x).toBeGreaterThan(.8);
  expect(follow(camera, foot, .01, { yaw, pitch: .3, firstPerson: true })).toBe(false);
  expect(camera.position.x).toBe(0);
  expect(camera.position.y).toBeCloseTo(1.52);
  const forward = camera.getWorldDirection(new Vector3());
  expect(forward.x).toBeCloseTo(Math.cos(.3));
  expect(forward.y).toBeCloseTo(Math.sin(.3));
  expect(follow(camera, foot, .01)).toBe(true);
  expect(camera.position.z).toBeCloseTo(4.1);
});

test('both guidance modes rotate before choosing the nearest key and preserve distance', () => {
  const session = {
    total: 1, collected: new Set(), enabled: new Map([['gem', true], ['goal', true]]),
    definitions: [
      { id: 'gem', type: 'collectible', position: [1.8, .7, -2] },
      { id: 'goal', type: 'goal', position: [0, .7, 0], requireAll: true },
    ],
  };
  const player = new Vector3();
  for (const route of [null, [[0,0,0], [1.8,0,-2], [0,0,0]]]) {
    const original = gameGuidance(route, session, player);
    expect(original.text).toContain('Press W ↑');
    const rotated = gameGuidance(route, session, player, -.3);
    expect(rotated.text).toContain('Press D →');
    expect(rotated.arrow).toBe('→');
    expect(rotated.distance).toBe(original.distance);
  }
});

test('running past the last pickup still points back along the final leg after turning the camera', () => {
  const route = [[0,0,0], [0,0,-3], [3,0,-3], [0,0,-3], [0,0,0]];
  const session = {
    total: 1, collected: new Set(), enabled: new Map([['gem', true], ['goal', true]]),
    definitions: [
      { id: 'gem', type: 'collectible', position: [3, .7, -3] },
      { id: 'goal', type: 'goal', position: [0, .9, 0], requireAll: true },
    ],
  };
  const hint = (x, y, z, yaw = 0) => gameGuidance(route, session, new Vector3(x,y,z), yaw).text;
  expect(hint(4.5, 0, -3)).toContain('Off route');
  session.collected.add('gem');
  expect(hint(4.5, 0, -3)).toContain('Press A ←');
  expect(hint(4.5, 0, -3, -Math.PI/2)).toContain('Press W ↑');
  expect(hint(4.5, 0, -2)).toContain('Off route');
  expect(hint(4.5, 3, -3)).toContain('Off route');
  expect(hint(8, 0, -3)).toContain('Off route');
});

test('Walk Test drag rotates both axes, W and arrow keys follow yaw, and C and Escape restore the view', async ({page}) => {
  const editor = await start(page);
  const initial = await view(page);
  const { x, y, width, height } = await page.locator('#sceneCanvas').boundingBox();
  const cx = x + width / 2, cy = y + height / 2;
  await page.mouse.move(cx - 131, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 131, cy - 65, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await view(page)).direction[0]).toBeGreaterThan(.93);
  expect((await view(page)).direction[1]).toBeGreaterThan(initial.direction[1] + .2);
  await page.keyboard.down('w');
  await expect.poll(async () => (await view(page)).player[0]).toBeGreaterThan(initial.player[0] + .35);
  await page.keyboard.up('w');
  const afterW = (await view(page)).player;
  expect(afterW[2]).toBeCloseTo(initial.player[2], 2);
  await page.keyboard.down('ArrowRight');
  await expect.poll(async () => (await view(page)).player[2]).toBeGreaterThan(initial.player[2] + .35);
  await page.keyboard.up('ArrowRight');
  const moved = (await view(page)).player;
  await page.keyboard.press('c');
  await expect.poll(async () => (await view(page)).direction[2]).toBeCloseTo(initial.direction[2]);
  expect((await view(page)).player).toEqual(moved);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
  const restored = await view(page);
  restored.camera.forEach((value, i) => expect(value).toBeCloseTo(editor.camera[i], 4));
});

test('Game Test trackpad updates the cue and directions, pause cancels a drag and R restarts', async ({page}) => {
  await start(page, true);
  const hint = page.locator('#gameMessage');
  await expect(hint).toContainText('Press W ↑');
  await page.keyboard.press('v');
  await expect.poll(async () => (await view(page)).direction[1]).toBeCloseTo(0);
  const canvas = page.locator('#sceneCanvas');
  await canvas.hover();
  await page.mouse.wheel(785, -100);
  await expect(hint).toContainText('Press S ↓');
  await expect(page.locator('#routeCue')).toContainText('↓');
  expect((await view(page)).direction[1]).toBeGreaterThan(.3);
  await page.mouse.down();
  await page.keyboard.press('p');
  await expect(page.locator('#pauseDialog')).toBeVisible();
  const before = (await view(page)).direction;
  await canvas.dispatchEvent('wheel', { deltaX: 392 });
  await page.keyboard.press('c');
  await page.keyboard.press('p');
  await expect(page.locator('#pauseDialog')).toBeHidden();
  await page.mouse.move(100, 100);
  await page.mouse.up();
  await page.keyboard.down('s');
  try {
    // Poll on animation frames so a slow CI runner releases S at pickup.
    // The separate run-out test covers a deliberately delayed release.
    await page.waitForFunction(() => document.querySelector('#gameScore').textContent === '1 / 1');
  } finally { await page.keyboard.up('s'); }
  await expect(page.locator('#gameHudCount')).toContainText('1 / 1');
  expect((await view(page)).direction).toEqual(before);
  await expect(hint).toContainText('Press W ↑');
  await page.keyboard.press('r');
  await expect(page.locator('#gameHudCount')).toContainText('0 / 1');
  await expect(hint).toContainText('Press W ↑');
  await expect.poll(async () => (await view(page)).direction[1]).toBeLessThan(-.2);
});

test.describe('touch look controls', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('the camera, HUD and movement buttons stay reachable in both orientations', async ({ page }) => {
    await start(page, true);
    // The walk guide is intentionally absent during a game. Check the
    // actual camera and movement controls even if another button is hidden.
    await expect(page.locator('#followPath')).toBeHidden();
    for (const [width, height] of [[320, 568], [667, 375], [812, 320]]) {
      await page.setViewportSize({ width, height });
      const blocked = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#lookView, #lookReset, [data-key]')];
        const hud = document.querySelector('#gameHud').getBoundingClientRect();
        return buttons.filter(button => {
          const { left, top, width, height, right, bottom } = button.getBoundingClientRect();
          return left < 0 || top < 0 || right > innerWidth || bottom > innerHeight ||
            document.elementFromPoint(left + width / 2, top + height / 2) !== button ||
            (left < hud.right && top < hud.bottom && right > hud.left && bottom > hud.top);
        }).map(button => button.id || button.dataset.key);
      });
      expect(blocked, width + ' × ' + height).toEqual([]);
    }
  });

  test('the walk guide and camera can be tapped on a phone without covering movement', async ({ page }) => {
    await page.goto('./');
    await page.click('#tryIslandBtn');
    await page.fill('#gamePrompt', 'Add an island connected with a bridge and a tree');
    await page.press('#gamePrompt', 'Enter');
    await page.click('#applyPrompt');
    await page.click('#walkBtn');
    const guide = page.locator('#followPath');
    await expect(guide).toBeVisible();
    for (const [width, height] of [[320, 568], [667, 375], [812, 320]]) {
      await page.setViewportSize({ width, height });
      await page.locator('.viewport').evaluate(el => el.scrollIntoView({ block: 'center' }));
      const blocked = await page.evaluate(() =>
        [...document.querySelectorAll('#cameraActions button, [data-key]')].filter(button => {
          const { left, top, width, height, right, bottom } = button.getBoundingClientRect();
          return left < 0 || top < 0 || right > innerWidth || bottom > innerHeight ||
            document.elementFromPoint(left + width / 2, top + height / 2) !== button;
        }).map(button => button.id || button.dataset.key));
      expect(blocked, width + ' × ' + height).toEqual([]);
    }
    await guide.tap();
    await expect(guide).toHaveText('Stop walking');
    await page.locator('[data-key="a"]').tap();
    await expect(guide).not.toHaveText('Stop walking');
  });

  test('the camera buttons and simultaneous movement and look use separate pointers', async ({ page, browserName }) => {
    await start(page);
    const first = page.locator('#lookView');
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await first.tap();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await view(page)).direction[1]).toBeCloseTo(0);
    const startPosition = (await view(page)).player;
    if (browserName === 'chromium') {
      // Two live touch points. Holding Move makes the look finger secondary.
      const session = await page.context().newCDPSession(page);
      const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const forward = await page.locator('[data-key=w]').boundingBox();
      const canvas = await page.locator('#sceneCanvas').boundingBox();
      const hold = { id: 1, x: forward.x + forward.width / 2, y: forward.y + forward.height / 2 };
      const swipe = { id: 2, x: canvas.x + 75, y: canvas.y + canvas.height / 2 };
      await touch('touchStart', [hold]);
      try {
        await touch('touchStart', [hold, swipe]);
        await touch('touchMove', [hold, { ...swipe, x: swipe.x + 175 }]);
        await expect.poll(async () => (await view(page)).direction[0]).toBeGreaterThan(.97);
        await expect.poll(async () => (await view(page)).player[0]).toBeGreaterThan(startPosition[0] + .25);
      } finally { await touch('touchEnd', []); }
    }
    await page.locator('#lookReset').tap();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await view(page)).direction[2]).toBeLessThan(-.65);
    await expect(page.locator('#sceneCanvas')).toBeFocused();
  });
});
