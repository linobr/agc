import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 491, height: 320 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.tap('#tryIslandBtn');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
});

const nextFrames = (page, frames = 3) => page.evaluate(async frames => {
  for (let i = 0; i < frames; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  return window.agcDebug.renderer.info.render.frame;
}, frames);

test('the mobile HUD leaves room for the route and touch targets even with long mission details', async ({ page }) => {
  await page.tap('#gameBtn');
  await page.tap('#lookView');
  await page.evaluate(() => {
    const session = window.agcDebug.gameplay.session;
    session.objectives.add('Cross the bridge and find all five stars');
    session.ruleMessage = 'Return to the first portal to end this mission.';
  });
  await expect(page.locator('#gameHudObjectives')).toContainText('Cross the bridge');
  for (const [width, height] of [[491,320],[510,320],[320,568],[390,665],[568,320],[844,390],[820,1024]]) {
    await page.setViewportSize({ width, height });
    await nextFrames(page);
    const faults = await page.evaluate(() => {
      const issues = [];
      const canvas = document.getElementById('sceneCanvas');
      const hud = document.getElementById('gameHud');
      if (canvas.width * canvas.height > Math.max(800000, innerWidth * innerHeight)) issues.push('buffer');
      if (canvas.clientHeight !== innerHeight || document.documentElement.scrollWidth > innerWidth) issues.push('size');
      const rects = [];
      for (const el of document.querySelectorAll('#gameHud button, .game-stats, #gameMessage, #routeCue, #cameraActions button, [data-key]')) {
        const r = el.getBoundingClientRect(), name = el.id || el.dataset.key || el.className;
        if (!r.width && el.hidden) continue;
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) issues.push(name + ' outside');
        if (el.matches('button') && (r.width < 44 || r.height < 44 || document.elementFromPoint(r.x + r.width/2, r.y + r.height/2) !== el))
          issues.push(name + ' tap area');
        for (const [other, b] of rects) {
          if (b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom) issues.push(name + ' overlaps ' + other);
        }
        rects.push([name, r]);
      }
      if (getComputedStyle(hud).overflow === 'auto' && hud.scrollHeight > hud.clientHeight) issues.push('scroll');
      return issues;
    });
    expect(faults, width + 'x' + height).toEqual([]);
  }
  await page.tap('#gamePause');
  await expect(page.locator('#pauseDetails')).toContainText('Cross the bridge');
  await page.tap('#gameResume');
  await page.tap('#gameExit');
  await page.tap('#walkBtn');
  await page.tap('#walkRespawn');
  await page.tap('#walkBtn');
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await expect(page.locator('.play-actions #walkBtn')).toBeVisible();
});

test('paused play stops drawing, redraws after rotation and resumes without moving the player', async ({ page }) => {
  await page.tap('#gameBtn');
  await page.tap('#gamePause');
  await expect(page.locator('#pauseDialog')).toBeVisible();
  const position = () => page.evaluate(() => window.agcDebug.walk.player.position.toArray());
  const point = await position();
  const frozen = await nextFrames(page);
  expect(await nextFrames(page, 6)).toBe(frozen);
  await page.setViewportSize({ width: 390, height: 665 });
  const rotated = await nextFrames(page, 5);
  expect(rotated).toBeGreaterThan(frozen);
  expect(await nextFrames(page)).toBe(rotated);
  expect(await position()).toEqual(point);
  await page.tap('#gameResume');
  expect(await nextFrames(page)).toBeGreaterThan(rotated);
});
