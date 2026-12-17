import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { advanced } from './fixture.js';

const frame = (page, refreshes = 3) => page.evaluate(async n => {
  for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame);
  return window.agcDebug.renderer.info.render.frame;
}, refreshes);

test('idle scans rest between camera, lighting, preview and animation changes', async ({ page }) => {
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gameBtn')).toBeEnabled();
  const idle = await frame(page);
  expect(await frame(page, 8)).toBe(idle);

  await page.fill('#gamePrompt', 'Make it nighttime');
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  const night = await frame(page);
  expect(night).toBeGreaterThan(idle);
  expect(await frame(page)).toBe(night);
  await page.click('#cancelPrompt');
  const day = await frame(page);
  expect(day).toBeGreaterThan(night);

  await advanced(page, 'gamePanel');
  await page.click('#addLaunchpad');
  const animated = await frame(page);
  expect(await frame(page)).toBeGreaterThan(animated);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = await frame(page);
  expect(await frame(page)).toBe(still);
  await page.locator('#sceneCanvas').hover();
  await page.mouse.wheel(0, -60);
  await expect.poll(() => frame(page)).toBeGreaterThan(still);
});

test.describe('touch rendering', () => {
  test.use({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  test('textured scans use bounded filtering and wake once on rotation', async ({ page }) => {
    await page.goto('./');
    await page.setInputFiles('#fileInput', fileURLToPath(new URL('./fixtures/kenney-balcony.glb', import.meta.url)));
    await expect(page.locator('#emptyState')).toBeHidden();
    const filtering = await page.evaluate(() => {
      const { renderer, objects } = window.agcDebug;
      const map = objects[0].scan.analysis.records[0].mesh.material.map;
      return { actual: map.anisotropy, limit: renderer.capabilities.getMaxAnisotropy() };
    });
    expect(filtering.actual).toBe(Math.max(1, Math.min(2, filtering.limit)));
    const idle = await frame(page);
    expect(await frame(page, 8)).toBe(idle);
    await page.setViewportSize({ width: 780, height: 390 });
    const rotated = await frame(page, 5);
    expect(rotated).toBeGreaterThan(idle);
    expect(await frame(page, 6)).toBe(rotated);
  });
});
