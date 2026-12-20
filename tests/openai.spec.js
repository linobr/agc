import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { advanced, roomFile, scanFile, openPromptMenu } from './fixture.js';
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
async function start(page, { single = false, scan = roomFile() } = {}) {
  await page.locator('#aiSetup').click();
  await page.locator('#aiKey').fill(fake);
  if (single) await page.locator('#aiSingle').check();
  await page.locator('#aiEnable').click();
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  await page.locator('#fileInput').setInputFiles(scan);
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

test('a slow local availability check lets the editor rest and never submits a key', async ({ page }) => {
  const methods = [];
  await page.route(endpoint, async route => {
    methods.push(route.request().method());
    // Simulate a busy local editor at first launch, past the old four-second timeout.
    await new Promise(resolve => setTimeout(resolve, 4200));
    await route.fulfill({ json: { available: true } });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gameBtn')).toBeEnabled();
  await page.click('#aiSettings');
  await expect(page.locator('#aiChecking')).toBeVisible();
  const frame = () => page.evaluate(() => window.agcDebug.renderer.info.render.frame);
  const before = await frame();
  await expect(page.locator('#aiKey')).toBeEnabled();
  await expect(page.locator('#aiChecking')).toBeHidden();
  expect(await frame()).toBe(before);
  await page.click('#aiClose');
  await expect.poll(frame).toBeGreaterThan(before);
  expect(methods).toEqual(['GET']);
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
  await expect(page.locator('#aiSettings')).toHaveText('AI setup');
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
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie, location.href]));
  for (const privateText of [fake, token, prompt]) {
    expect(project).not.toContain(privateText);
    expect(stored).not.toContain(privateText);
  }
  const history = page.locator('#chatHistory');
  await expect(history).toBeVisible();
  await expect(history).toContainText(prompt);
  const markup = await page.locator('body').innerHTML();
  for (const secret of [fake, token]) expect(markup).not.toContain(secret);
  await page.click('#clearChat');
  await expect(history).not.toContainText(prompt);
  expect(await page.locator('body').innerHTML()).not.toContain(prompt);
  expect(posts).toEqual([{ key: fake }, { token, prompt }]);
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

test('a sleeping local editor cannot renew a key after eight idle hours', async ({ page }) => {
  const posts = await mock(page, route => route.abort());
  await start(page);
  await page.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 8 * 60 * 60 * 1000 + 1000;
  });
  await page.click('#previewPrompt');
  await expect(page.locator('#aiSettingsLabel')).toHaveText('AI setup');
  await expect.poll(() => posts).toEqual([{ key: fake }, { token, disconnect: true }]);
});

for (const reason of ['disconnect', 'expiry']) {
  test(`a completed OpenAI preview survives session ${reason} and can be applied offline`, async ({ page }) => {
    await page.clock.install();
    const posts = await mock(page, route => route.fulfill({ json: { plan: commandPlan('2 gems') } }));
    await start(page, { single: true });
    const idea = 'Build a treasure hunt for my friends.';
    await page.fill('#gamePrompt', idea);
    await page.click('#previewPrompt');
    const status = page.locator('#promptStatus');
    await expect(status).toContainText('OpenAI · Create 2 gems');
    const summary = await status.textContent();
    if (reason === 'expiry') {
      await page.clock.fastForward(60 * 60 * 1000);
      await expect(page.locator('#aiSettingsLabel')).toHaveText('OpenAI');
      await page.clock.fastForward(7 * 60 * 60 * 1000 + 1);
      await expect(page.locator('#promptUsage')).toContainText('session expired');
    } else {
      await page.click('#aiSettings');
      await page.click('#aiDisconnect');
    }
    await expect(page.locator('#promptMode')).toHaveText('Commands');
    await expect(status).toHaveText(summary);
    await expect(page.locator('#previewBadge')).toBeVisible();
    await expect(page.locator('#gameCount')).toHaveText('0/100');
    await page.click('#applyPrompt');
    await expect(page.locator('#promptUsage')).toBeHidden();
    await expect(page.locator('#gameCount')).toHaveText('3/100');
    await page.click('#undoPrompt');
    await expect(page.locator('#gameCount')).toHaveText('0/100');
    await expect.poll(() => posts).toEqual([{ key: fake, single: true }, { token, prompt: idea }, { token, disconnect: true }]);
  });
}

test('a full scene blocks paid additions but still permits a replacement game', async ({ page }) => {
  const posts = await mock(page, route => route.fulfill({ json: { plan: commandPlan('2 gems and a guard') } }));
  await start(page, { single: true });
  const preview = page.locator('#previewPrompt');
  for (let i = 0; i < 2; i++) {
    await page.fill('#gamePrompt', 'Add 4 guards');
    await page.click('#localPreview');
    await expect(page.locator('#applyPrompt')).toBeVisible();
    await page.click('#applyPrompt');
  }
  await page.fill('#gamePrompt', 'Add a guard.');
  await expect(preview).toHaveText('Preview locally');
  await preview.click();
  await expect(page.locator('#promptStatus')).toContainText('up to 8 enemies');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  expect(posts).toEqual([{ key: fake, single: true }]);
  const replacement = 'Create a game with two gems and a guard.';
  await page.fill('#gamePrompt', replacement);
  await expect(preview).toHaveText('Preview with OpenAI');
  await preview.click();
  await expect(page.locator('#applyPrompt')).toHaveText('Replace gameplay');
  expect(posts).toEqual([{ key: fake, single: true }, { token, prompt: replacement }]);
});

test('the total object limit counts all requested enemies and allows the last free slot', async ({ page }) => {
  const posts = await mock(page, route => route.fulfill({ json: { plan: commandPlan('Add a guard') } }));
  await start(page, { single: true });
  await page.evaluate(() => {
    const add = document.getElementById('addTrigger');
    for (let i = 0; i < 99; i++) add.click();
  });
  await expect(page.locator('#gameCount')).toHaveText('99/100');
  await page.fill('#gamePrompt', 'Add two guards.');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('up to 100 objects');
  expect(posts).toEqual([{ key: fake, single: true }]);
  await page.fill('#gamePrompt', 'Add a guard.');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await page.click('#applyPrompt');
  await expect(page.locator('#gameCount')).toHaveText('100/100');
  expect(posts).toEqual([{ key: fake, single: true }, { token, prompt: 'Add a guard.' }]);
});

test('a route that cannot fit on the scan costs no request', async ({ page }) => {
  const posts = await mock(page, route => route.fulfill({ json: { plan: commandPlan('5 gems') } }));
  const scan = scanFile([-1,0,-1, -1,0,1, 1,0,1, 1,0,-1], [0,1,2,0,2,3]);
  await start(page, { single: true, scan });
  await page.fill('#gamePrompt', 'Create a game with five gems.');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('No verified round trip');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  expect(posts).toEqual([{ key: fake, single: true }]);
});

test('a checkpoint and race on a fresh scan keep the one OpenAI attempt available', async ({ page }) => {
  const posts = await mock(page, route => route.abort());
  await start(page, { single: true });
  for (const text of ['Make this game a time trial', 'Add a checkpoint', 'Disable the timer']) {
    await page.fill('#gamePrompt', text);
    await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText('Local edit');
    await page.click('#applyPrompt');
  }
  await expect(page.locator('#gameMode')).toHaveValue('0');
  await expect(page.locator('#gameCount')).toHaveText('3/100');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  expect(posts).toEqual([{ key: fake, single: true }]);
});

test('a single-request timeout explains how to reconnect without retrying or falling back', async ({ page }) => {
  const posts = await mock(page, route => route.fulfill({ status: 504, json: {} }));
  await start(page, { single: true });
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('OpenAI timed out. Reconnect in AI settings');
  await expect(page.locator('#promptUsage')).toContainText('limit reached');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Command · Create 2 gems');
  expect(posts).toEqual([{ key: fake, single: true }, { token, prompt }]);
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
  await openPromptMenu(page);
  await page.getByRole('button', {name:'Treasure run'}).click();
  await expect(preview).toHaveText('Preview locally');
  await preview.click();
  await page.locator('#applyPrompt').click();
  await openPromptMenu(page);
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
  await page.click('#aiSettings');
  await expect(page.locator('#aiTitle')).toContainText('One-request limit reached');
  await expect(page.locator('#aiActive')).toBeHidden();
  await page.click('#aiDone');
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
  await advanced(page, 'gamePanel');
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

test('a rejected key while settings are open allows reconnecting without resending the prompt', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers();
  const posts = await mock(page, async route => {
    await promise;
    await route.fulfill({ status: 401, json: { error: 'key', detail: fake } });
  });
  await start(page);
  await page.click('#previewPrompt');
  await expect.poll(() => posts.length).toBe(2);
  await page.click('#aiSettings');
  await expect(page.locator('#aiDone')).toBeVisible();
  resolve();
  await expect(page.locator('#aiError')).toContainText('rejected');
  await expect(page.locator('#aiDialog')).not.toContainText(fake);
  await expect(page.locator('#aiKey')).toBeFocused();
  await expect(page.locator('#aiKey')).toHaveValue('');
  await page.locator('#aiSingle').check();
  await page.fill('#aiKey', fake);
  await page.click('#aiEnable');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  await expect(page.locator('#gamePrompt')).toHaveValue(prompt);
  expect(posts).toEqual([{ key: fake }, { token, prompt }, { key: fake, single: true }]);
});

test('an unfinished preview cannot silently export or play the previous game', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers();
  const posts = await mock(page, async route => {
    await promise;
    await route.fulfill({ json: { plan: commandPlan('2 gems') } }).catch(() => {});
  });
  let requests = 0;
  await page.route('**/assets/agc-playable-template.html', route => { requests++; return route.abort(); });
  await page.click('#aiSettings');
  await page.fill('#aiKey', fake);
  await page.click('#aiEnable');
  await page.click('#tryIslandBtn');
  await page.fill('#gamePrompt', prompt);
  await page.click('#previewPrompt');
  await expect.poll(() => posts.length).toBe(2);
  for (const action of ['#exportPlayableBtn', '#gameBtn']) {
    await page.click(action);
    await expect(page.locator('#cancelPrompt')).toBeFocused();
    await expect(page.locator('#gameHud')).toBeHidden();
  }
  await page.click('#cancelPrompt');
  resolve();
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  expect(requests).toBe(0);
  expect(posts.length).toBe(2);
});

test('project imports reject key-like content even in escaped JSON before switching scenes', async ({ page }) => {
  const file = new URL('../public/examples/pine-island.agc', import.meta.url);
  const project = JSON.parse(await readFile(file, 'utf8'));
  await page.goto('./');
  await page.click('#addBoxBtn');
  const savedName = await page.inputValue('#objectName');
  for (const item of [project.objects[0], project.gameplay[0]]) {
    const previous = item.name;
    item.name = fake;
    const text = JSON.stringify(project).replace('sk-', '\\u0073k-');
    await page.locator('#projectInput').setInputFiles({
      name: 'example.agc', mimeType: 'application/json', buffer: Buffer.from(text),
    });
    await expect(page.locator('#loadingOverlay')).toBeHidden();
    await expect(page.locator('#projectStatus')).toContainText('Remove the API key');
    await expect(page.locator('#chooseProjectScan')).toBeHidden();
    await expect(page.locator('#objectName')).toHaveValue(savedName);
    await expect(page.locator('body')).not.toContainText(fake);
    item.name = previous;
  }
});

test('custom missions require explicit dispatch while local designs never spend a request', async ({page}) => {
  const design = { items: ['star','coin','chest'], enemies: [
    { behavior:'chase', pace:'slow', trigger:'activate', pickup:1 },
  ], seconds:55, checkpoint:true, lighting:'night' };
  let valid = false;
  const posts = await mock(page, route => route.fulfill({ json:{ plan:valid ? design : { ...design, code:'unsupported' } } }));
  await start(page);
  await openPromptMenu(page);
  await page.click('#missionMode');
  await page.getByRole('button', { name:'Treasure relay' }).click();
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await page.click('#cancelPrompt');
  const brief = 'Turn this place into a spooky night chase with a 55 second timer.';
  await page.fill('#gamePrompt', brief);
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  expect(posts).toHaveLength(1);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('collection mission');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  expect(posts[1]).toEqual({token, prompt:brief, mission:true});
  valid = true;
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('activated by Star');
  await page.click('#applyPrompt');
  await expect(page.locator('#gameMode')).toHaveValue('55');
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  await expect(page.locator('#gameCount')).toHaveText('6/100');
  await page.click('#undoPrompt');
  await expect(page.locator('#gameCount')).toHaveText('0/100');
  expect(posts).toHaveLength(3);
});

test('AGC Local shows 400 before typing and preserves an overlong prompt without sending it',async({page})=>{
  const posts=await mock(page,route=>route.abort());
  await page.click('#aiSetup');
  await page.fill('#aiKey',fake);
  await page.click('#aiEnable');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  await page.click('#plannerOptions summary');
  await page.selectOption('#plannerMode','local');
  await page.click('#plannerOptions summary');
  await expect(page.locator('#plannerLabel')).toContainText('AGC Local · 400 characters');
  const full='A'.repeat(400)+'🌲';
  await page.fill('#firstIdea',full);
  await expect(page.locator('#sendIdea')).toBeDisabled();
  await page.press('#firstIdea','Enter');
  await expect(page.locator('#firstIdea')).toHaveValue(full);
  await expect(page.locator('#ideaWarning')).toContainText('400');
  await page.click('#plannerOptions summary');
  await page.selectOption('#plannerMode','rules');
  await expect(page.locator('#plannerLabel')).toContainText('8,000');
  await expect(page.locator('#firstIdea')).toHaveValue(full);
  await expect(page.locator('#sendIdea')).toBeEnabled();
  await page.fill('#firstIdea','');
  await page.setInputFiles('#fileInput',roomFile());
  await page.click('#promptPlus');
  await page.click('#talkMode');
  const limit=page.locator('#promptLimits');
  await expect(limit).toBeVisible();
  await expect(limit).toContainText('AGC Local · OpenAI · 400');
  await page.fill('#gamePrompt',full);
  await page.press('#gamePrompt','Enter');
  await expect(page.locator('#gamePrompt')).toHaveValue(full);
  await expect(page.locator('#previewPrompt')).toBeDisabled();
  await expect(limit).toContainText('Over 400');
  await page.fill('#gamePrompt','Why '+'a'.repeat(395)+'🌲');
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  expect(posts.map(item=>Object.keys(item))).toEqual([['key']]);
});
