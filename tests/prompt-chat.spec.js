import { expect, test } from '@playwright/test';
import { commandPlan } from '../src/game-prompt.js';

const key = 'sk-' + 'synthetic-chat-only-'.repeat(2);
const token = 'synthetic-chat-session';

async function openEditor(page) {
  const posts = [];
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.method() === 'GET') {
      return route.fulfill({ json: { available: request.url().endsWith('/openai') } });
    }
    const body = request.postDataJSON();
    posts.push(body);
    return route.fulfill({ json: body.key ? { token } : { plan: commandPlan('Add a guard') } });
  });
  await page.goto('./');
  return posts;
}

test('a first preset stays editable until Enter opens Pine Island for a free review', async ({ page }) => {
  const posts = await openEditor(page);
  const idea = page.locator('#firstIdea');
  const plus = page.locator('#ideaPlus');
  const menu = page.locator('#promptMenu');
  await expect(menu).toBeHidden();
  await plus.click();
  await expect(plus).toHaveAttribute('aria-expanded', 'true');
  await menu.getByRole('button', { name: '2 gems', exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(idea).toBeFocused();
  await expect(idea).toHaveValue('Create a game with two gems and a return goal');
  await expect(page.locator('#emptyState')).toBeVisible();
  await idea.press('Enter');
  await expect(page.locator('#projectName')).toHaveText('Pine Island');
  await expect(page.locator('#applyPrompt')).toHaveText('Replace gameplay');
  await expect(page.locator('#previewBadge')).toBeVisible();
  await expect(page.locator('#promptPlus')).toBeDisabled();
  const repeated = await page.locator('#applyPrompt').evaluate(button => button.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true })));
  expect(repeated).toBe(false);
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await page.click('#applyPrompt');
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  expect(posts).toEqual([]);
});

test('minimizing preserves a draft, a pending review and the applied chat until the scene changes', async ({ page }) => {
  const posts = await openEditor(page);
  await page.click('#tryIslandBtn');
  const input = page.locator('#gamePrompt');
  const history = page.locator('#chatHistory');
  const plus = page.locator('#promptPlus');
  async function minimizeAndReopen() {
    await page.click('#collapseChat');
    await expect(page.locator('#inspector')).toBeHidden();
    await page.click('#openChat');
    await expect(page.locator('#promptPanel')).toBeVisible();
  }

  await input.fill('Add a');
  await input.press('End');
  await input.press('Shift+Enter');
  await expect(input).toHaveValue('Add a\n');
  await expect(page.locator('#previewBadge')).toBeHidden();
  await page.keyboard.type('guard');
  await plus.click();
  await expect(page.locator('#promptMenu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#promptMenu')).toBeHidden();
  await expect(plus).toBeFocused();
  await expect(plus).toHaveAttribute('aria-expanded', 'false');
  await minimizeAndReopen();
  await expect(input).toHaveValue('Add a\nguard');
  await input.press('Enter');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  const proposal = await page.locator('#promptStatus').innerText();
  await minimizeAndReopen();
  await expect(page.locator('#promptStatus')).toHaveText(proposal);
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await page.click('#applyPrompt');
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  await minimizeAndReopen();
  await expect(history).toBeVisible();
  await expect(history).toContainText('Add a guard');
  page.once('dialog', dialog => dialog.accept());
  await page.click('#newSceneBtn');
  await expect(page.locator('#emptyState')).toBeVisible();
  await expect(history).toBeEmpty();
  await page.click('#tryIslandBtn');
  await expect(input).toHaveValue('');
  await expect(history).toBeEmpty();
  await expect(page.locator('#undoPrompt')).toBeHidden();
  expect(posts).toEqual([]);
});

test('a narrow phone can choose an object preset and review it without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 667 });
  const posts = await openEditor(page);
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await page.click('#promptShortcut');
  await page.click('#promptPlus');
  await page.click('#sceneryMode');
  const choice = page.getByRole('button', { name: 'Trees & bench' });
  await expect(choice).toBeInViewport({ ratio: .99 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await choice.click();
  await expect(page.locator('#promptMenu')).toBeHidden();
  await expect(page.locator('#gamePrompt')).toHaveValue('Add two trees and a bench');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('2 trees, 1 bench');
  await expect(page.locator('#applyPrompt')).toBeInViewport({ ratio: .99 });
  await expect(page.locator('#cancelPrompt')).toBeInViewport({ ratio: .99 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.click('#cancelPrompt');
  await expect(page.locator('#gamePrompt')).toBeFocused();
  expect(posts).toEqual([]);
});

test('Enter cannot submit a paid prompt and the explicit OpenAI button sends it once', async ({ page }) => {
  const posts = await openEditor(page);
  await page.click('#aiSetup');
  await page.fill('#aiKey', key);
  await page.click('#aiEnable');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  const prompt = 'Add a guard';
  await page.fill('#firstIdea', prompt);
  await page.press('#firstIdea', 'Enter');
  const input = page.locator('#gamePrompt');
  const paid = page.getByRole('button', { name: 'Preview with OpenAI', exact: true });
  const warning = page.locator('#promptStatus');
  await expect(warning).toContainText('API credits');
  await expect(paid).toBeEnabled();
  expect(posts).toEqual([{ key }]);
  await input.fill('Switch to moonlight');
  await input.press('Enter');
  await page.click('#applyPrompt');
  await expect(page.locator('#chatHistory')).toContainText('Switch to moonlight');
  await input.fill(prompt);
  await input.press('Enter');
  await expect(input).toHaveValue(prompt);
  await expect(warning).toContainText('API credits');
  await expect(paid).toBeVisible();
  await expect(page.locator('#applyPrompt')).toBeHidden();
  expect(posts).toEqual([{ key }]);
  await paid.click();
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await expect(page.locator('#promptStatus')).toContainText('OpenAI');
  expect(posts).toEqual([{ key }, { token, prompt }]);
});
