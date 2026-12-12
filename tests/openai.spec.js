import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { roomFile } from './fixture.js';
import { commandPlan } from '../src/game-prompt.js';

const fake = 'sk-' + 'synthetic-test-only-'.repeat(2);
const token = 'fake-session-for-this-tab-only';
const prompt = 'Baue mir eine Schatzsuche für zwei Sammlerstücke.';
const endpoint = '**/api/openai';

async function mock(page, reply) {
  const posts = [];
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.route(endpoint, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    const body = route.request().postDataJSON();
    posts.push(body);
    if (body.key) return route.fulfill({ json: { token } });
    if (body.disconnect) return route.fulfill({ json: {} });
    return reply(route);
  });
  await page.goto('./');
  return posts;
}
async function start(page) {
  await page.locator('#aiSetup').click();
  await page.locator('#aiKey').fill(fake);
  await page.locator('#aiEnable').click();
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#promptMode')).toHaveText('OpenAI');
  await page.locator('#gamePrompt').fill(prompt);
}

test('OpenAI is optional and skipping it makes no connection, including on reload', async ({page}) => {
  const requests = [];
  page.on('request', r => { if (r.url().includes('/api/openai') || new URL(r.url()).hostname.endsWith('openai.com')) requests.push(r.url()); });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('./');
  await expect(page.locator('#aiSkip')).toBeInViewport();
  await page.locator('#aiSkip').click();
  await page.reload();
  await expect(page.locator('#aiWelcome')).toBeHidden();
  await expect(page.locator('#aiSettings')).toBeVisible();
  expect(requests).toEqual([]);
  await page.locator('#aiSettings').click();
  await expect(page.locator('#aiKey')).toBeFocused();
  await page.locator('#aiKey').fill(fake);
  await page.keyboard.press('Escape');
  await expect(page.locator('#aiSettings')).toBeFocused();
  await expect(page.locator('#aiKey')).toHaveValue('');
});

test('a local text key is imported once and cleared on reload without a paid test', async ({ page }) => {
  // Use the real loopback server, but never preview a prompt in this test.
  const requests = [];
  page.on('request', r => { if (r.method() === 'POST') requests.push(r.postDataJSON()); });
  await page.goto('./');
  await page.locator('#aiSetup').click();
  await expect(page.locator('#aiKey')).toHaveAttribute('type', 'password');
  await expect(page.locator('#aiChoose')).toBeVisible();
  for (const value of ['invalid', fake + '\n' + fake, fake.padEnd(1025)]) {
    await page.locator('#aiFile').setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from(value) });
    await expect(page.locator('#aiError')).toBeVisible();
    await expect(page.locator('#aiKey')).toHaveValue('');
  }
  await page.locator('#aiFile').setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from(fake + '\n') });
  await expect(page.locator('#aiEnable')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  await expect(page.locator('#aiKey')).toHaveValue('');
  await page.locator('#aiSettings').click();
  await expect(page.locator('#aiKeyStatus')).toContainText('Not verified');
  await page.locator('#aiDone').click();
  expect(requests).toEqual([{ key: fake }]);
  await page.reload();
  await expect(page.locator('#aiSettings')).toHaveText('AI');
  await expect(page.locator('#aiWelcome')).toBeHidden();
  await page.locator('#aiSettings').click();
  await expect(page.locator('#aiKey')).toBeFocused();
  await expect(page.locator('#aiKey')).toHaveValue('');
});

test('OpenAI preview is explicit, isolated, reversible and keeps secrets out of the project', async ({ page }) => {
  const posts = await mock(page, route => route.fulfill({ json: { plan: commandPlan('2 gems') } }));
  await start(page);
  await page.locator('#gamePrompt').fill(fake);
  await expect(page.locator('#gamePrompt')).toHaveValue('');
  await expect(page.locator('#previewPrompt')).toBeDisabled();
  await page.locator('#gamePrompt').fill(prompt);
  expect(posts).toEqual([{ key: fake }]);
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('OpenAI · Create 2 gems');
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  await page.locator('#applyPrompt').click();
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  expect(posts).toEqual([{ key: fake }, { token, prompt }]);
  const download = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const project = await readFile(await (await download).path(), 'utf8');
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie, location.href, document.body.innerHTML]));
  for (const privateText of [fake, token, prompt]) {
    expect(project).not.toContain(privateText);
    expect(stored.includes(privateText)).toBe(false);
  }
  await page.locator('#promptMode').click();
  await expect(page.locator('#aiKeyStatus')).toHaveText('API connection verified');
  await page.locator('#aiDisconnect').click();
  await expect(page.locator('#promptMode')).toHaveText('Commands');
  await expect.poll(() => posts.at(-1)).toEqual({ token, disconnect: true });
  await page.locator('#undoPrompt').click();
  await expect(page.locator('#gameCount')).toHaveText('0/100');
});

test('a failed paid preview never silently falls back or displays raw errors', async ({ page }) => {
  const replies = [
    { status: 429, json: { error: 'quota', detail: fake } },
    { status: 401, json: { error: 'key', detail: fake } },
  ];
  await mock(page, route => route.fulfill(replies.shift()));
  await start(page);
  await page.locator('#gamePrompt').fill('2 gems');
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('API credits');
  await expect(page.locator('#promptStatus')).not.toContainText(fake);
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#promptMode')).toHaveText('OpenAI');
  await page.locator('#previewPrompt').click();
  await expect(page.locator('#promptStatus')).toContainText('rejected');
  await expect(page.locator('#promptMode')).toHaveText('Commands');
  await expect(page.locator('#applyPrompt')).toBeHidden();
});

test('disconnect invalidates a pending OpenAI preview', async ({ page }) => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const posts = await mock(page, async route => {
    await wait;
    await route.fulfill({ json: { plan: commandPlan('2 gems') } }).catch(() => {});
  });
  await start(page);
  await page.locator('#previewPrompt').click();
  await expect.poll(() => posts.length).toBe(2);
  await page.locator('#aiSettings').click();
  await page.locator('#aiDisconnect').click();
  release();
  await expect(page.locator('#promptMode')).toHaveText('Commands');
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#gameCount')).toHaveText('0/100');
});

test('single-request session clearly labels paid previews and keeps local edits available', async ({page}) => {
  const posts = await mock(page, route => route.fulfill({ json: { plan: commandPlan('2 gems') } }));
  await page.locator('#aiSetup').click();
  await page.locator('#aiKey').fill(fake);
  await page.locator('#aiSingle').check();
  await page.locator('#aiEnable').click();
  await page.locator('#tryIslandBtn').click();
  const text = page.locator('#gamePrompt');
  const preview = page.locator('#previewPrompt');
  await text.fill('2 gems');
  await expect(preview).toHaveText('Preview with OpenAI');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  await page.locator('#localPreview').click();
  await expect(page.locator('#promptStatus')).toContainText('Command · Replace');
  await page.locator('#cancelPrompt').click();
  await page.getByRole('button', {name:'Treasure run'}).click();
  await expect(preview).toHaveText('Preview locally');
  await preview.click();
  await page.locator('#applyPrompt').click();
  await page.locator('#starSwitch').click();
  await expect(preview).toHaveText('Preview locally');
  await preview.click();
  await expect(page.locator('#promptStatus')).toContainText('Local rule');
  await page.locator('#applyPrompt').click();
  expect(posts).toEqual([{key:fake, single:true}]);
  await text.fill(prompt);
  await expect(preview).toHaveText('Preview with OpenAI');
  await preview.click();
  await expect(page.locator('#promptStatus')).toContainText('OpenAI · Replace');
  await page.locator('#cancelPrompt').click();
  await expect(page.locator('#promptUsage')).toContainText('limit reached');
  await expect(page.locator('#localPreview')).toBeHidden();
  await text.fill('2 gems');
  await expect(preview).toHaveText('Preview locally');
  await preview.click();
  await expect(page.locator('#promptStatus')).toContainText('Command · Replace');
  expect(posts).toEqual([{key:fake, single:true}, {token,prompt}]);
});

test('key-like text pasted into an object blocks both exports and storage until removed', async ({page}) => {
  const downloads = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.goto('./');
  await page.locator('#tryIslandBtn').click();
  await page.locator('#gameObjectSelect').selectOption({index:1});
  const name = page.locator('#gameName');
  await name.fill(fake);
  await name.press('Tab');
  await expect(page.locator('#draftsBtn')).toHaveText('Draft unavailable');
  await page.locator('#exportBtn').click();
  await expect(page.locator('#projectStatus')).toContainText('Remove the API key');
  await page.locator('#exportPlayableBtn').click();
  await expect(page.locator('#projectStatus')).toContainText('Could not export playable ZIP');
  expect(downloads).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(fake);
  await name.fill('Gold star');
  await name.press('Tab');
  const saved = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  expect(await readFile(await (await saved).path(), 'utf8')).not.toContain(fake);
});
