import { test, expect } from '@playwright/test';
import { advanced, roomFile, scanFile } from './fixture.js';
import { containsKey } from '../src/prompt-plan.mjs';

async function open(page) {
  await page.route('**/api/game-prompt', r => r.fulfill({ json: { available: false } }));
  await page.route('**/api/openai', r => r.abort());
  await page.goto('./');
}

async function preview(page, text, apply = false) {
  await page.fill('#gamePrompt', text);
  await page.click('#previewPrompt');
  await page.waitForFunction(() => !document.querySelector('#applyPrompt').hidden ||
    !document.querySelector('#previewPrompt').hidden);
  const proposal = await page.isVisible('#applyPrompt') ? await page.innerText('#promptStatus') : null;
  if (apply) {
    expect(proposal, 'Fixture proposal must be available').toBeTruthy();
    await page.click('#applyPrompt');
  }
  return proposal;
}

async function mixed(page) {
  await open(page);
  const floor = scanFile([-15,0,-15, -15,0,15, 15,0,15, 15,0,-15], [0,1,2, 0,2,3]);
  await page.setInputFiles('#fileInput', floor);
  await page.waitForSelector('#gamePrompt');
  await preview(page, 'Create a game with a star, a coin, a guard, a chaser and a patrol', true);
  await expect(page.locator('#gameCount')).toHaveText('6/100');
}

test.describe('download blocked by browser', () => {
  test.use({ acceptDownloads: false });
  test('A1 keeps unsaved changes protected when drafts are disabled', async ({page}) => {
    await open(page);
    await page.click('#draftsBtn');
    await page.uncheck('#draftsEnabled');
    await page.click('#draftsClose');
    await page.click('#addBoxBtn');
    await expect(page.locator('#saveState')).toHaveText('EDITED');
    const downloading = page.waitForEvent('download');
    await page.click('#exportBtn');
    expect(await (await downloading).failure()).toBeTruthy();
    page.on('dialog', dialog => dialog.dismiss());
    await page.click('#newSceneBtn');
    // Dismissing the native warning or leaving an in-app warning open must retain the box.
    await expect(page.locator('#objectCount')).toHaveText('1', {timeout:1500});
  });
});

test('A2 ordinary desk file can be saved as a draft', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#fileInput', {...roomFile(), name: 'desk-photogrammetry-2026.glb'});
  await page.waitForSelector('#starterBtn');
  await advanced(page, 'gamePanel');
  await page.click('#addCollectible');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  // Check the persisted edit too. The status can refer to an earlier save.
  await expect.poll(() => page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('agc.draft.'));
    return key && JSON.parse(localStorage.getItem(key)).project.gameplay.map(o => o.type);
  })).toEqual(['collectible']);
  const done = page.waitForEvent('download');
  await page.click('#exportBtn');
  expect(await (await done).failure()).toBeNull();
});

test('A3 a second tab discarding its own scene keeps the source draft', async ({ page, context }) => {
  await open(page);
  await page.click('#addBoxBtn');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const second = await context.newPage();
  await open(second);
  await second.click('#recoverDraft');
  await second.getByRole('button', {name:'Restore', exact:true}).click();
  await expect(second.locator('#objectCount')).toHaveText('1');
  second.on('dialog', d => d.accept());
  await second.click('#newSceneBtn');
  await expect(second.locator('#objectCount')).toHaveText('0');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved', {timeout:1800});
  await page.click('#draftsBtn');
  await expect(page.getByRole('button', {name:'Restore', exact:true}).first()).toBeVisible({timeout:1500});
});

test('B1 target number is not silently reassigned after deleting Enemy 1', async ({ page }) => {
  await mixed(page);
  await preview(page, 'Remove the first enemy', true);
  const proposal = await preview(page, 'Entferne Gegner 2');
  expect(proposal).toContain('Remove Enemy 2');
});

test('B2 reversed pickup condition must not replace the entire game', async ({ page }) => {
  await mixed(page);
  const proposal = await preview(page, 'Deaktiviere den Verfolger, wenn ich die Münze einsammle.');
  expect(proposal).toContain('Local rule');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply changes');
});

test('B3 a request to stop chasing never makes all enemies chase', async ({ page }) => {
  await mixed(page);
  const proposal = await preview(page, 'Make all enemies stop chasing me');
  expect(proposal).toBeNull();
});

test('C1 reject a goal unconditionally disabled by its only mandatory pickup', async ({ page }) => {
  await open(page);
  await page.click('#tryIslandBtn');
  await preview(page, '1 star', true);
  await advanced(page, 'gamePanel');
  await page.selectOption('#gameObjectSelect', {index:1});
  await page.click('#gameAddRule');
  await page.locator('.game-rule select').nth(1).selectOption('deactivate');
  const options = page.locator('.game-rule select').nth(2);
  const goal = options.locator('option').filter({hasText:'Return goal'});
  await options.selectOption(await goal.getAttribute('value'));
  await expect(page.locator('#playState')).not.toHaveText('Ready to play', {timeout:1300});
  await expect(page.locator('#exportPlayableBtn')).toBeDisabled();
  await page.locator('.game-rule button').click();
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
});

test('Control · valid game, discarded preview, normal draft', async ({ page }) => {
  await open(page);
  await page.click('#tryIslandBtn');
  await preview(page, '1 star', true);
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  const proposal = await preview(page, '3 stars');
  expect(proposal).toBeTruthy();
  await page.click('#cancelPrompt');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
});

test('ordinary words are allowed while pasted credentials stay out of projects', () => {
  for (const word of ['desk-photogrammetry-2026.glb', 'LinoDisk-20261212-Wohnzimmer.glb'])
    expect(containsKey(word)).toBe(false);
  const sample = 'sk-' + 'synthetic-only-'.repeat(2);
  for (const text of [sample, 'text ' + sample, 'file_' + sample + '.glb', 'name' + sample.replace('sk-', 'sk-proj-')])
    expect(containsKey(text)).toBe(true);
});

test('key-like names and out-of-range scan coordinates cannot replace the previous game', async ({page}) => {
  await open(page);
  await page.click('#tryIslandBtn');
  await preview(page, '1 star', true);
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const key = 'sk-' + 'synthetic-only-'.repeat(2);
  await page.setInputFiles('#fileInput', {...roomFile(), name:key + '.glb'});
  await expect(page.locator('#projectStatus')).toContainText('Rename the GLB');
  await expect(page.locator('body')).not.toContainText(key);
  await expect(page.locator('#replaceDialog')).toBeHidden();
  const x = 1400000;
  const distant = scanFile([x-6,2,-6, x-6,2,6, x+6,2,6, x+6,2,-6], [0,1,2,0,2,3]);
  await page.setInputFiles('#fileInput', distant);
  await page.getByRole('button', {name:'Start fresh'}).click();
  await expect(page.locator('#projectStatus')).toContainText('Recenter');
  await expect(page.locator('#projectName')).toHaveText('Pine Island');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
});

async function holdUntil(page, key, condition) {
  await page.keyboard.down(key);
  try { await condition(); } finally { await page.keyboard.up(key); }
}

test('a pickup message cannot hide the direction back to the goal', async ({page}) => {
  await open(page);
  await page.click('#tryIslandBtn');
  await preview(page, '3 stars', true);
  await advanced(page, 'gamePanel');
  await page.selectOption('#gameObjectSelect', {index:1});
  await page.click('#gameAddRule');
  await page.click('#gameBtn');
  // The game caps each simulation step at 50 ms. Software WebGL can
  // take more than ten real seconds to render the walk to the last star.
  await holdUntil(page, 'w', () => expect(page.locator('#gameHudCount')).toContainText('3 / 3', { timeout: 35000 }));
  await expect(page.locator('#gameRuleMessage')).toHaveText('You found something!');
  await expect(page.locator('#gameMessage')).toContainText('Press S');
  await holdUntil(page, 's', () => page.waitForSelector('#gameWin'));
  await expect(page.locator('#routeCue')).toBeHidden();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#gameWinExit')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#gameWinRestart')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#gameRuleMessage')).toBeHidden();
});

test('the direction and distance remain visible under a 2.25 m ceiling', async ({page}) => {
  const plane = y => [-.75,y,-4.5, -.75,y,4.5, .75,y,4.5, .75,y,-4.5];
  await open(page);
  await page.setInputFiles('#fileInput', scanFile([...plane(0), ...plane(2.25)], [0,1,2,0,2,3, 4,6,5,4,7,6]));
  await page.waitForSelector('#starterBtn');
  await advanced(page, 'walkPanel');
  for (const [id, value] of [['spawnX',0],['spawnY',0.04],['spawnZ',-3.8]]) {
    await page.fill('#' + id, String(value));
    await page.press('#' + id, 'Tab');
  }
  await page.click('#promptTab');
  await page.click('#starterBtn');
  await expect(page.locator('#gameMessage')).toContainText('Press S');
  await expect(page.locator('#routeCue')).toBeInViewport();
  await expect(page.locator('#routeCue')).toHaveText(/↓\s+2\.\d m/);
  // Release on the pickup frame. Retrying a text assertion at increasing
  // intervals can keep S held until the player walks off this short route.
  await holdUntil(page, 's', () => page.waitForFunction(() =>
    document.getElementById('gameHudCount').textContent.includes('1 / 1')));
  await expect(page.locator('#gameHudCount')).toContainText('1 / 1');
  await expect(page.locator('#gameMessage')).toContainText('Press W');
  await holdUntil(page, 'w', () => page.waitForSelector('#gameWin'));
  await expect(page.locator('#routeCue')).toBeHidden();
});
