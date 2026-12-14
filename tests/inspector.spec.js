import { expect, test } from '@playwright/test';
import { advanced, roomFile, scanFile, openPromptMenu } from './fixture.js';

async function load(page) {
  const posts = [];
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.method() === 'POST') {
      posts.push(request.url());
      return route.fulfill({ json: { token: 'synthetic-test-session' } });
    }
    return route.fulfill({ json: { available: request.url().endsWith('/openai') } });
  });
  await page.goto('./');
  return posts;
}

test('the primary prompt guides a new user and preserves the text across every advanced section', async ({ page }) => {
  const posts = await load(page);
  const prompt = page.getByRole('button', { name: 'AI Prompt', exact: true });
  await expect(prompt).toBeInViewport();
  await expect(page.locator('#aiSettings')).toBeInViewport();
  await prompt.click();
  await expect(page.locator('#welcomeGuide')).toBeVisible();
  await expect(page.locator('#advancedTools')).toBeHidden();
  await expect(page.locator('#firstIdea')).toBeFocused();
  await page.fill('#firstIdea', 'sk-' + 'synthetic-test-only-'.repeat(2));
  await expect(page.locator('#firstIdea')).toHaveValue('');
  await expect(page.locator('#ideaWarning')).toBeVisible();
  await page.fill('#firstIdea', 'Make a game with two gems.');
  await page.click('#promptExample');
  const input = page.locator('#gamePrompt');
  await expect(input).toBeInViewport();
  await expect(input).toHaveValue('Make a game with two gems.');
  await openPromptMenu(page);
  await page.click('#moreExamples');
  await expect(page.getByRole('button', { name: 'Night', exact: true })).toBeVisible();
  await page.click('#moreExamples');
  await expect(page.locator('#extraExamples')).toBeHidden();
  await page.click('#promptPlus');
  for (const area of ['objectPanel', 'gamePanel', 'walkPanel', 'scanPanel', 'viewPanel']) {
    await advanced(page, area);
    await expect(page.locator('#' + area)).toBeVisible();
    await expect(input).toBeHidden();
    await expect(page.locator('#advancedTools [aria-pressed=true]')).toHaveCount(1);
  }
  await prompt.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Make a game with two gems.');
  await page.click('#previewPrompt');
  await expect(page.locator('#previewBadge')).toBeVisible();
  await advanced(page, 'scanPanel');
  await page.click('#previewBadge');
  await expect(page.locator('#applyPrompt')).toBeFocused();
  await page.click('#cancelPrompt');
  expect(posts).toEqual([]);
});

test('a missing floor explains how to repair the scene and cannot send a paid prompt', async ({ page }) => {
  const posts = await load(page);
  await page.click('#aiSettings');
  await page.fill('#aiKey', 'sk-' + 'local-fake-'.repeat(3));
  await page.click('#aiEnable');
  await page.setInputFiles('#fileInput', scanFile([0,0,0, 1,0,0, 1,1,0], [0,1,2]));
  await expect(page.locator('#playState')).toHaveText('Check spawn');
  await page.click('#promptTab');
  await expect(page.locator('#stepHint')).toContainText('floor');
  await expect(page.locator('#repairBtn')).toBeInViewport();
  await page.fill('#gamePrompt', 'Make a game with two gems.');
  await expect(page.locator('#previewPrompt')).toBeDisabled();
  await expect(page.locator('#localPreview')).toBeHidden();
  await page.click('#repairBtn');
  await expect(page.locator('#walkPanel')).toBeVisible();
  await page.click('#promptTab');
  await expect(page.locator('#gamePrompt')).toHaveValue('Make a game with two gems.');
  expect(posts).toHaveLength(1); // Only the simulated import.
});

test('AI Prompt offers an explicit exit from a running test without losing a draft', async ({ page }) => {
  const posts = await load(page);
  await page.setInputFiles('#fileInput', roomFile());
  await page.fill('#gamePrompt', 'Make it nighttime.');
  for (const start of ['#walkBtn', '#testBtn']) {
    await page.click(start);
    await page.click('#promptTab');
    await expect(page.locator('#promptReturn')).toBeVisible();
    await expect(page.locator('#gamePrompt')).toBeHidden();
    await page.click('#promptReturn');
    await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
    await expect(page.locator('#gamePrompt')).toBeFocused();
    await expect(page.locator('#gamePrompt')).toHaveValue('Make it nighttime.');
  }
  expect(posts).toEqual([]);
});

test('small screens expose AI Prompt directly and keep every advanced tab usable', async ({page}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await load(page);
  await page.click('#tryIslandBtn');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  for (const width of [375, 320, 820]) {
    await page.setViewportSize({ width, height: 667 });
    await page.evaluate(() => scrollTo(0, 0));
    await expect(page.locator('#promptShortcut')).toBeInViewport();
    await page.click('#promptShortcut');
    await expect(page.locator('#gamePrompt')).toBeInViewport();
    await advanced(page, 'viewPanel');
    await expect(page.locator('#lightingMode')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('hidden tools cannot place a spawn or leave a crop preview over the prompt editor', async ({ page }) => {
  await load(page);
  await page.click('#tryIslandBtn');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await advanced(page, 'walkPanel');
  await page.click('#spawnPlace');
  await expect(page.locator('#spawnPlace')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#promptTab');
  await expect(page.locator('#spawnPlace')).toHaveAttribute('aria-pressed', 'false');
  await advanced(page, 'scanPanel');
  await page.click('#cropStart');
  await page.click('#cropPreview');
  await expect(page.locator('#cropCancelPreview')).toBeVisible();
  await page.click('#promptTab');
  await expect(page.locator('#cleanupStatus')).toContainText('Preview cancelled');
  expect(await page.evaluate(() => window.agcDebug.objects[0].root.visible)).toBe(true);
});

test('opening a second project cannot silently ignore a preview or submit the previous scene', async ({ page }) => {
  const posts = await load(page);
  const brief = 'Add a coin.';
  await page.fill('#firstIdea', brief);
  await page.setInputFiles('#fileInput', roomFile());
  await expect(page.locator('#gamePrompt')).toHaveValue(brief);
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  await page.setInputFiles('#projectInput', 'public/examples/pine-island.agc');
  await expect(page.locator('#pendingPrompt')).toBeVisible();
  await expect(page.locator('#previewPrompt')).toBeDisabled();
  await page.click('#cancelProject');
  await expect(page.locator('#pendingPrompt')).toBeHidden();
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  await expect(page.locator('#gamePrompt')).toHaveValue(brief);
  expect(posts).toEqual([]);
});
