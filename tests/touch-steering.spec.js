import { test, expect } from '@playwright/test';
import { scanFile } from './fixture.js';

test.use({ viewport: { width: 390, height: 665 }, isMobile: true, hasTouch: true });

async function center(page, key) {
  const box = await page.locator('[data-key="' + key + '"]').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const position = page => page.evaluate(() => window.agcDebug.walk.player.position.toArray());
const held = page => page.locator('[data-key][data-held]').evaluateAll(buttons =>
  buttons.map(button => button.dataset.key).sort());

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.setInputFiles('#fileInput', scanFile([-20,0,-20, -20,0,20, 20,0,20, 20,0,-20], [0,1,2,0,2,3]));
  await expect(page.locator('#starterBtn')).toBeVisible();
  await page.click('#walkBtn');
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
});

test('slide a held arrow into a diagonal, another arrow, off the pad and back', async ({ page }) => {
  const up = await center(page, 'w'), right = await center(page, 'd');
  await page.mouse.move(up.x, up.y);
  await page.mouse.down();
  await expect.poll(() => held(page)).toEqual(['w']);
  const [x,,z] = await position(page);
  await page.mouse.move(right.x, up.y);
  await expect.poll(() => held(page)).toEqual(['d','w']);
  await expect.poll(async () => {
    const [a,,b] = await position(page);
    return Math.min(a - x, z - b);
  }).toBeGreaterThan(.08);
  await page.mouse.move(right.x, right.y);
  await expect.poll(() => held(page)).toEqual(['d']);
  await page.mouse.move(right.x + 65, right.y);
  await expect.poll(() => held(page)).toEqual([]);
  await page.mouse.move(up.x, up.y);
  await expect.poll(() => held(page)).toEqual(['w']);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.move(right.x, right.y);
  expect(await held(page)).toEqual([]);
  await page.mouse.up();
});

test('touch steering keeps independent fingers through a jump and clears on cancellation', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The multi-touch driver uses Chromium CDP.');
  const session = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const left = { id: 1, ...await center(page, 'a') };
  const forward = { id: 2, ...await center(page, 'w') };
  const jump = { id: 3, ...await center(page, 'jump') };
  const [,y] = await position(page);
  await touch('touchStart', [left]);
  await touch('touchStart', [left, forward]);
  await touch('touchStart', [left, forward, jump]);
  await expect.poll(() => held(page)).toEqual(['a','jump','w']);
  await expect.poll(async () => (await position(page))[1]).toBeGreaterThan(y + .05);
  await touch('touchEnd', [jump]);
  await expect.poll(() => held(page)).toEqual(['a','w']);
  await touch('touchMove', [left, { ...forward, x: left.x }]);
  await expect.poll(() => held(page)).toEqual(['a','w']);
  await touch('touchEnd', [left]);
  await expect.poll(() => held(page)).toEqual(['a','w']);
  await touch('touchCancel', []);
  await expect.poll(() => held(page)).toEqual([]);
  const end = await position(page);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const stopped = await position(page);
  expect([stopped[0], stopped[2]]).toEqual([end[0], end[2]]);
});
