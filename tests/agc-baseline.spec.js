import { test, expect } from '@playwright/test';
test('Pine Island: mandatory Sun crystal disables the only goal Bridge entrance', async ({page}) => {
  await page.route('**/api/openai', r=>r.abort());
  await page.route('**/api/game-prompt', r=>r.fulfill({json:{available:false}}));
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await page.selectOption('#gameObjectSelect', {index:1});
  await page.click('#gameAddRule');
  await page.locator('.game-rule select').nth(1).selectOption('deactivate');
  const tgt = page.locator('.game-rule select').nth(2);
  await tgt.selectOption(await tgt.locator('option').filter({hasText:'Bridge entrance'}).getAttribute('value'));
  const [crystal, goal] = await page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
  expect(crystal.rules[0].action.targetId).toBe(goal.id);
  expect(goal.requireAll).toBe(true);
  await expect(page.locator('#playState')).toHaveText('Review game');
  await expect(page.locator('#exportPlayableBtn')).toBeDisabled();
});
