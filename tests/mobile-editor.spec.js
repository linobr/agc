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

import { ideaLines, keyboardView, reachable, rotateDraft } from './mobile-typing.js';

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

test('a late Safari keyboard pan keeps the controls clear of the compact address bar', async ({ page }) => {
  for (const id of ['firstIdea', 'gamePrompt']) {
    const field = page.locator('#' + id);
    await field.tap();
    const initial = await field.evaluate(el => {
      const v = visualViewport;
      document.body.style.paddingBottom = '300px';
      // MobileSafari can finish the keyboard animation with only a pan.
      // The element is already relative to the scrolled page, but offsetTop
      // repeats pageTop. Place the bottom row 36px past the visible edge.
      window.scrollBy(0, el.closest('.chat-composer').getBoundingClientRect().bottom - 420);
      Object.defineProperty(v, 'height', { configurable: true, value: 384 });
      Object.defineProperty(v, 'offsetTop', { configurable: true, get: () => window.scrollY });
      const box = el.closest('.chat-composer').getBoundingClientRect();
      v.dispatchEvent(new Event('scroll'));
      return { scroll: window.scrollY, bottom: box.bottom };
    });
    expect(initial.scroll).toBeGreaterThan(0);
    expect(Math.abs(initial.bottom - 420)).toBeLessThan(1);
    const clear = () => expect.poll(() => field.evaluate(el => {
      const box = el.closest('.chat-composer').getBoundingClientRect();
      return box.top >= 0 && box.bottom <= visualViewport.height;
    })).toBe(true);
    await clear();
    await field.fill('Forest');
    await clear();
    if (id === 'firstIdea') {
      // Check before the test driver can scroll a button into view.
      const first = page.locator('#firstIdea');
      await expect(first).toBeFocused();
      expect(await first.evaluate(el => el.selectionEnd)).toBe('Forest'.length);
      const setup = page.locator('#aiWelcome');
      const bounds = await setup.evaluate(el => ({
        bottom: el.getBoundingClientRect().bottom, height: visualViewport.height
      }));
      expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
      await onScreen(page, ['firstIdea', 'promptExample', 'sendIdea', 'plannerLabel',
        'importEmptyBtn', 'tryIslandBtn', 'welcomeShelf', 'aiSetup', 'aiSkip']);
      await page.tap('#aiSetup');
      await expect(page.locator('#aiDialog')).toBeVisible();
      await page.tap('#aiClose');
      await expect(page.locator('#aiDialog')).toBeHidden();
      await expect(first).toHaveValue('Forest');
      await first.tap();
      await clear();
      await page.tap('#promptExample');
      await expect(page.locator('#gamePrompt')).toHaveValue('Forest');
      await expect(page.locator('#projectName')).toHaveText('Pine Island');
    }
    await page.evaluate(() => {
      document.body.style.removeProperty('padding-bottom');
      delete visualViewport.offsetTop;
      delete visualViewport.height;
      visualViewport.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('.shell')).not.toHaveAttribute('style', /keyboard-space|prompt-height/);
  }
});

test('a short keyboard viewport keeps editing first and lets the user scroll to Skip', async ({ page }) => {
  const first = page.locator('#firstIdea');
  await first.tap();
  await first.fill('Forest');
  await keyboardView(page, 148);
  for (const el of [first, page.locator('#promptExample'), page.locator('#sendIdea')])
    await reachable(el);
  const skip = page.locator('#aiSkip');
  await skip.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().bottom - visualViewport.height + 8));
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await reachable(page.locator('#aiSetup'));
  await reachable(skip);
  await expect(first).toBeFocused();
  await skip.tap();
  await expect(page.locator('#aiWelcome')).toBeHidden();
  await expect(first).toHaveValue('Forest');
});

test('the setup row fits even when Safari has already shortened innerHeight', async ({ page }) => {
  const first = page.locator('#firstIdea');
  await first.tap();
  await page.evaluate(() => {
    // Only 56px separate the two reported heights with the iOS keyboard open.
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 440 });
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 384 });
    visualViewport.dispatchEvent(new Event('scroll'));
  });
  await first.fill('Forest');
  await expect(first).toBeFocused();
  await expect(page.locator('.shell')).toHaveAttribute('style', /keyboard-space/);
  for (const el of [first, page.locator('#sendIdea'), page.locator('#aiSetup'), page.locator('#aiSkip')])
    await reachable(el);
  await expect(first).toHaveValue('Forest');
});
