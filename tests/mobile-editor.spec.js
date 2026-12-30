import { onScreen } from './mobile-visibility.js';
import { test, expect } from '@playwright/test';
import { roomFile } from './fixture.js';

test.use({ viewport: { width: 390, height: 665 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: { available: false } }));
  await page.goto('./');
  await expect(page.locator('#firstIdea')).toBeVisible();
});

test('the phone opens on the prompt and keeps the draft across the project menu and rotation', async ({ page }) => {
  await onScreen(page, ['firstIdea', 'ideaPlus', 'sendIdea', 'importEmptyBtn', 'tryIslandBtn', 'welcomeShelf', 'aiSkip']);
  await page.tap('#ideaPlus');
  await page.getByRole('button', { name: '2 gems', exact: true }).tap();
  const first = page.locator('#firstIdea');
  const draft = 'Create a game with two gems and a return goal';
  await expect(first).toHaveValue(draft);
  await page.tap('#projectMore');
  await onScreen(page, ['exportBtn', 'helpBtn', 'draftsBtn', 'showEditingTools']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#projectMore')).toBeFocused();
  await page.setViewportSize({ width: 844, height: 390 });
  await onScreen(page, ['firstIdea', 'ideaPlus', 'sendIdea', 'importEmptyBtn', 'tryIslandBtn', 'welcomeShelf', 'aiSkip']);
  await expect(first).toHaveValue(draft);
  await page.tap('#sendIdea');
  await expect(page.locator('#applyPrompt')).toHaveText('Replace gameplay');
  await onScreen(page, ['applyPrompt', 'cancelPrompt']);
  await page.tap('#cancelPrompt');
  await expect(page.locator('#gamePrompt')).toHaveValue(draft);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.tap('#promptShortcut');
  await expect(page.locator('#gamePrompt')).toBeFocused();
  await onScreen(page, ['gamePrompt', 'promptPlus', 'previewPrompt']);
});

test('advanced controls, project actions and desktop layout stay reachable on resize', async ({ page }) => {
  await page.tap('#projectMore');
  await page.tap('#showEditingTools');
  await expect(page.locator('#advancedTools')).toBeVisible();
  await expect(page.locator('#addBoxBtn')).toBeVisible();
  await page.tap('#promptTab');
  await expect(page.locator('#firstIdea')).toBeFocused();
  await page.tap('#tryIslandBtn');
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await page.tap('#projectMore');
  await onScreen(page, ['newSceneBtn', 'openExampleBtn', 'exportBtn', 'helpBtn', 'draftsBtn']);
  await page.tap('#helpBtn');
  await expect(page.locator('#projectSheet')).toBeHidden();
  await expect(page.locator('#helpDialog')).toBeVisible();
  await page.tap('#closeHelp');
  await page.fill('#gamePrompt', 'Add a bridge');
  await page.tap('#projectMore');
  await page.setViewportSize({ width: 1280, height: 820 });
  await expect(page.locator('#projectSheet')).toBeHidden();
  await expect(page.locator('.topbar #exportBtn')).toBeVisible();
  await expect(page.locator('.project-notice #draftsBtn')).toBeVisible();
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a bridge');
  await page.setViewportSize({ width: 390, height: 665 });
  await page.tap('#projectMore');
  const download = page.waitForEvent('download');
  await page.tap('#exportBtn');
  expect((await download).suggestedFilename()).toBe('scene.agc');
  await expect(page.locator('#projectSheet')).toBeHidden();
});

test('a smaller visual viewport keeps the complete composer above a simulated phone keyboard', async ({ page }) => {
  // Mobile WebKit can leave innerHeight unchanged while the keyboard is open.
  for (const id of ['firstIdea', 'gamePrompt']) {
    if (id === 'gamePrompt') await page.tap('#tryIslandBtn');
    const field = page.locator('#' + id);
    await field.tap();
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 302 });
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await field.fill('Build an island\nwith a bridge\nand two trees\nby the water');
    await expect.poll(() => field.evaluate(el => {
      const box = el.closest('.chat-composer').getBoundingClientRect();
      return box.top >= visualViewport.offsetTop && box.bottom <= visualViewport.height + visualViewport.offsetTop;
    })).toBe(true);
    await page.evaluate(() => {
      delete visualViewport.height;
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('.shell')).not.toHaveAttribute('style', /keyboard-space/);
  }
});

import { ideaLines, rotateDraft } from './mobile-typing.js';

test('keep the edited middle line and the final marker when a keyboard rotates',async({page},info)=>{
  const field=page.locator('#firstIdea');
  const draft=await rotateDraft(page,info,field,page.locator('#sendIdea'),ideaLines,'two','three');
  await page.tap('#projectMore');
  await page.tap('#closeProjectSheet');
  await expect(field).toHaveValue(draft);
  await expect(page.locator('#createdGame')).toBeHidden();
});

test('compact start actions survive rotation and import the draft through the real picker', async ({ page }) => {
  const actions = ['importEmptyBtn', 'tryIslandBtn', 'welcomeShelf', 'aiSkip'];
  await page.setViewportSize({ width: 375, height: 667 });
  await onScreen(page, actions);
  const draft = 'Find two lights at the pier';
  await page.fill('#firstIdea', draft);
  await page.setViewportSize({ width: 667, height: 375 });
  await onScreen(page, actions);
  await page.setViewportSize({ width: 375, height: 667 });
  await onScreen(page, actions);
  await expect(page.locator('#firstIdea')).toHaveValue(draft);
  await page.tap('#aiSkip');
  await expect(page.locator('#aiWelcome')).toBeHidden();
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.tap('#importEmptyBtn')]);
  await picker.setFiles(roomFile());
  await expect(page.locator('#gamePrompt')).toBeVisible();
  await expect(page.locator('#gamePrompt')).toHaveValue(draft);
});

test('short phone windows keep all start actions reachable with a German idea', async ({ page }) => {
  const draft = 'Baue eine Insel';
  await page.fill('#firstIdea', draft);
  for (const [width, height] of [[375, 510], [667, 320], [491, 320], [540, 320], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await onScreen(page, ['firstIdea', 'ideaPlus', 'sendIdea', 'importEmptyBtn', 'tryIslandBtn', 'welcomeShelf', 'aiSkip']);
    await expect(page.locator('#firstIdea')).toHaveValue(draft);
    await expect(page.locator('#sendIdea')).toHaveText('Spiel erstellen');
  }
});
