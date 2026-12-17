import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { missionHelp } from '../src/prompt-plan.mjs';

const site = 'https://linobr.github.io';
const local = 'http://127.0.0.1:41683';
const fake = 'sk-' + 'local-preview-test-'.repeat(2);
const token = 'synthetic-session-local-only';
const prompt = 'Make a game with two gems.';
const edit = { action: 'create', gems: 2, enemies: 0, behavior: 'patrol', pace: 'normal' };
const mission = { items: ['coin', 'star'], seconds: 45, checkpoint: true, lighting: 'night',
  enemies: [{ behavior: 'chase', pace: 'slow', trigger: 'activate', pickup: 1 }] };
const dialog = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<dialog id="aiDialog"[\s\S]+?<\/dialog>/)[0];

// Only the two real, isolated browser origins are simulated. Serve the actual
// dialog and settings code from the test server, without loading WebGL or HMR.
const html = `<!doctype html><title>Preview test</title>
  <button id="aiSettings"><span id="aiSettingsLabel">AI setup</span></button><button id="aiSetup"></button><button id="promptMode"></button>
  <div id="aiWelcome"><button id="aiSkip"></button></div><div id="promptUsage"></div>
  <p id="promptStatus" role="status"></p><button id="cancelPrompt">Cancel</button>
  <button id="run">Preview</button><output></output>${dialog}
  <script type="module">
    import { initOpenAiSettings } from './src/openai-settings.js';
    let controller;
    window.messages = [];
    addEventListener('message', e => messages.push(e.data));
    const ai = window.settings = initOpenAiSettings(() => { if (!ai.active) controller?.abort(); });
    document.querySelector('#run').onclick = async () => {
      controller = new AbortController();
      const output = document.querySelector('output');
      output.textContent = 'Waiting';
      try {
        const result = await ai.plan('${prompt}', controller.signal, !!window.mission);
        output.textContent = JSON.stringify(result.plan);
      } catch (error) { output.textContent = error.message; }
    };
  </script>`;

async function setup({ page, context, request, baseURL }, reply) {
  const posts = [];
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (![site, local, 'https://example.invalid'].includes(url.origin)) return route.abort();
    if (url.pathname === '/agc/') return route.fulfill({ contentType: 'text/html', body: html });
    if (url.pathname === '/agc/api/openai') {
      expect(url.origin).toBe(local);
      if (req.method() === 'GET') return route.fulfill({ json: { available: true } });
      const body = req.postDataJSON();
      posts.push(body);
      if (body.key) return route.fulfill({ json: { token } });
      if (body.disconnect) return route.fulfill({ json: {} });
      if (reply) return reply(route);
      return route.fulfill({ json: { plan: body.mission ? mission : edit } });
    }
    if (url.pathname.endsWith('/local-preview.css')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (!/^\/agc\/src\/(openai-settings\.js|local-preview\.js|prompt-plan\.mjs|(?:asset|cozy|kenney|online|tevy)-catalog\.mjs|(?:online|tevy)-rows\.mjs)$/.test(url.pathname)) return route.abort();
    const response = await request.get(new URL(url.pathname, baseURL).href, { maxRedirects: 0 });
    return route.fulfill({ response });
  });
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await expect(page.locator('#aiKey')).toBeHidden();
  await expect(page.locator('#aiKey')).toBeDisabled();
  await page.click('#aiLink');
  expect(await page.evaluate(() => [window.settings.active, window.settings.linked])).toEqual([true, true]);
  expect(context.pages()).toHaveLength(1);
  expect(posts).toEqual([]);
  return posts;
}

async function launch(page, once = false) {
  const pending = page.waitForEvent('popup');
  await page.click('#run');
  const popup = await pending;
  await expect(popup.locator('#aiReviewPrompt')).toHaveText(prompt);
  await expect(popup.locator('#aiKey')).toBeEnabled();
  await expect(popup.locator('#aiSingle')).toBeChecked();
  await expect(popup.locator('#aiSingle')).toBeDisabled();
  await expect(popup.locator('#aiRemember')).toBeChecked();
  if (once) {
    await popup.click('#aiSessionOptions summary');
    await expect(popup.locator('#aiQuick')).toBeHidden();
    await popup.uncheck('#aiRemember');
  }
  expect(popup.url()).toBe(local + '/agc/#confirm-preview');
  return popup;
}

test('AI setup separates the hosted instructions from local key entry and keeps free prompts available', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL });
  await page.click('#aiSettings');
  await page.click('#aiDisconnect');
  await page.click('#aiSettings');
  await expect(page.locator('#aiSettingsLabel')).toHaveText('AI setup');
  await expect(page.locator('#aiLinkPanel')).toContainText('127.0.0.1:41683');
  await expect(page.locator('#aiAdvanced')).toHaveJSProperty('open', false);
  const signed = process.env.VITE_AGC_MAC_APP === '1';
  const macDownload = page.locator('#aiMacDownload');
  if (signed) {
    await expect(macDownload).toBeVisible();
    await expect(macDownload).toHaveAttribute('href', './agc-local-mac.zip');
    await expect(page.locator('#aiPortableStart')).toBeHidden();
  } else {
    await expect(macDownload).toBeHidden();
    expect(await macDownload.getAttribute('href')).toBeNull();
    await expect(page.locator('#aiMacNote')).toContainText('unsigned');
  }
  await page.click('#aiAdvanced summary');
  await expect(page.locator('#aiPortableStart a[download]')).toHaveAttribute('href', './agc-local.zip');
  await expect(page.locator('#aiOtherPort')).toBeVisible();
  await page.getByRole('button', { name: 'Use free prompts' }).click();
  await expect(page.locator('#aiDialog')).toBeHidden();
  expect(await page.evaluate(() => window.settings.active)).toBe(false);
  await page.goto(local + '/agc/');
  await page.click('#aiSettings');
  await expect(page.locator('#aiKey')).toBeFocused();
  await expect(page.locator('#aiDownload')).toBeHidden();
  await page.click('#aiKeyHelp summary');
  await expect(page.locator('#aiKeyHelp')).toContainText('Preview with OpenAI');
  expect(posts).toEqual([]);
});

test('leaving AI setup opens the prompt on an existing scan without sending it', async ({ page }) => {
  const posts = [];
  await page.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  await page.route('**/api/openai', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { token } });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await page.fill('#gamePrompt', prompt);
  for (const useKey of [false, true]) {
    await page.click('#advancedTab');
    await expect(page.locator('#gamePrompt')).toBeHidden();
    await page.click('#aiSettings');
    if (useKey) {
      await page.fill('#aiKey', fake);
      await page.check('#aiSingle');
      await page.click('#aiEnable');
    } else await page.click('#aiLater');
    await expect(page.locator('#gamePrompt')).toBeFocused();
    await expect(page.locator('#gamePrompt')).toHaveValue(prompt);
    expect(posts).toEqual(useKey ? [{ key: fake, single: true }] : []);
  }
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
});

test('a web preview transfers only text, requires local confirmation, and revokes its single-use session', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL });
  const popup = await launch(page, true);
  await popup.setInputFiles('#aiFile', { name:'key.txt', mimeType:'text/plain', buffer: Buffer.from(fake) });
  await expect(popup.locator('#aiEnable')).toBeFocused();
  expect(posts).toEqual([]);
  const messages = await popup.evaluate(() => window.messages);
  expect(messages).toEqual([{ type: 'agc:preview', id: expect.any(String), prompt, mission: false, allowReuse: true }]);
  await popup.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(edit));
  await expect.poll(() => posts).toEqual([{ key: fake, single: true }, { token, prompt }, { token, disconnect: true }]);
  const received = await page.evaluate(() => window.messages);
  expect(received).toEqual([
    { type: 'agc:ready', supportsReuse: true },
    { type: 'agc:reviewing', id: messages[0].id, expires: expect.any(Number) },
    { type: 'agc:sending', id: messages[0].id },
    { type: 'agc:plan', id: messages[0].id, plan: edit },
  ]);
  await page.evaluate(() => { window.mission = true; });
  const next = await launch(page, true);
  await expect(next.locator('#aiKey')).toHaveValue('');
  await next.fill('#aiKey', fake);
  await next.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(mission));
  await expect.poll(() => posts.slice(3)).toEqual([{ key: fake, single: true }, { token, prompt, mission: true }, { token, disconnect: true }]);
  const state = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, window.messages, document.body.innerHTML]));
  for (const secret of [fake, token]) expect(state).not.toContain(secret);
  await page.reload();
  expect(await page.evaluate(() => window.settings.linked)).toBe(false);
});

test('importing once keeps the same local key across edit and mission previews by default', async ({page,context,request,baseURL})=>{
  const posts = await setup({page,context,request,baseURL});
  const popup = await launch(page);
  await popup.setInputFiles('#aiFile', {name:'key.txt', mimeType:'text/plain', buffer:Buffer.from(fake)});
  await expect(popup.locator('#aiEnable')).toBeFocused();
  expect(posts).toEqual([]);
  await popup.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(edit));
  await page.evaluate(()=>{window.mission=true;});
  await page.click('#run');
  await expect(popup.locator('#aiTitle')).toHaveText('Confirm one mission preview');
  await expect(popup.locator('#aiKey')).toBeHidden();
  await expect(popup.locator('#aiKey')).toHaveValue('');
  expect(posts).toEqual([{key:fake},{token,prompt}]);
  await popup.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(mission));
  await popup.click('#aiDisconnect');
  await expect.poll(()=>posts).toEqual([{key:fake},{token,prompt},{token,prompt,mission:true},{token,disconnect:true}]);
});

test('a hidden review can be focused without another request, then expires and permits one manual retry', async ({ page, context, request, baseURL }) => {
  await page.clock.install();
  const posts = await setup({ page, context, request, baseURL });
  const popup = await launch(page);
  const focus = page.getByRole('button', { name: 'Show AGC Local' });
  const timer = tab => tab.getByRole('timer', { name: 'Time left to confirm' });
  await expect(timer(popup)).toHaveText(/Confirm within (3:00|2:5\d)/);
  await expect(timer(page)).toHaveText(/Confirm within (3:00|2:5\d)/);
  await page.clock.fastForward(160000);
  for (const tab of [page, popup]) await expect(timer(tab)).toHaveText(/Confirm within 0:(1\d|20)/);
  await focus.click();
  await focus.click();
  await expect(page.locator('#promptStatus')).toContainText('127.0.0.1:41683');
  expect(context.pages()).toHaveLength(2);
  expect(await popup.evaluate(() => window.messages)).toHaveLength(1);
  await page.clock.fastForward(21000);
  await expect(page.locator('output')).toContainText('Choose Preview with OpenAI to try again');
  await expect(focus).toHaveCount(0);
  await expect(timer(page)).toHaveCount(0);
  expect(posts).toEqual([]);
  const retry = await launch(page);
  await retry.fill('#aiKey', fake);
  expect(posts).toEqual([]);
  await retry.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(edit));
  expect(posts.filter(body => body.prompt)).toEqual([{ token, prompt }]);
});

test('cancel, disconnect and blocked popups leave the provider untouched', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL });
  const popup = await launch(page);
  await popup.fill('#aiKey', fake);
  await popup.press('#aiKey', 'Enter');
  await popup.click('#aiLater');
  await expect(page.locator('output')).toContainText('cancelled');
  const pending = await launch(page);
  await page.click('#aiSettings');
  await page.click('#aiDisconnect');
  await expect.poll(() => pending.isClosed()).toBe(true);
  expect(await page.evaluate(() => window.settings.active)).toBe(false);
  await page.click('#aiSettings');
  await page.click('#aiLink');
  await page.evaluate(() => { window.open = () => null; });
  await page.click('#run');
  await expect(page.locator('output')).toContainText('Allow pop-ups');
  expect(posts).toEqual([]);
});

test('malformed plans and raw provider details never return to the web editor', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL }, route =>
    route.fulfill({ json: { plan: { ...edit, extra: fake }, detail: token } }));
  const popup = await launch(page, true);
  await popup.fill('#aiKey', fake);
  await popup.click('#aiEnable');
  await expect(page.locator('output')).toContainText('supported edit');
  await expect.poll(() => posts.at(-1)).toEqual({ token, disconnect: true });
  const received = await page.evaluate(() => window.messages);
  expect(received.at(-1)).toEqual({ type: 'agc:error', id: expect.any(String), code: 'invalid' });
});

test('cancelling an in-flight preview revokes the local session and ignores late results', async ({ page, context, request, baseURL }) => {
  const { promise, resolve } = Promise.withResolvers();
  const posts = await setup({ page, context, request, baseURL }, async route => {
    await promise;
    await route.fulfill({ json: { plan: edit } }).catch(() => {});
  });
  const popup = await launch(page);
  await popup.fill('#aiKey', fake);
  await popup.click('#aiEnable');
  await expect.poll(() => posts.at(-1)).toEqual({ token, prompt });
  await expect(page.locator('#promptStatus')).toContainText('Confirmed in AGC Local');
  await expect(page.locator('#promptUsage')).toContainText('won’t retry automatically');
  await expect(page.getByRole('button', { name: 'Show AGC Local' })).toHaveCount(0);
  for (const tab of [page, popup]) await expect(tab.getByRole('timer')).toHaveCount(0);
  await expect(popup.locator('#aiKey')).toHaveValue('');
  await page.click('#aiSettings');
  await page.click('#aiDisconnect');
  resolve();
  await expect.poll(() => posts.at(-1)).toEqual({ token, disconnect: true });
  await expect(page.locator('output')).toContainText('cancelled');
  expect(await page.evaluate(() => window.messages.some(m => m.type === 'agc:plan'))).toBe(false);
});

test('the popup waits for disconnect but a failed cleanup does not discard a valid plan', async ({ page, context, request, baseURL }) => {
  await setup({ page, context, request, baseURL });
  const closing = Promise.withResolvers(), release = Promise.withResolvers();
  await context.route(local + '/agc/api/openai', async route => {
    if (!route.request().postDataJSON()?.disconnect) return route.fallback();
    closing.resolve();
    await release.promise;
    await route.abort();
  });
  const popup = await launch(page, true);
  await popup.fill('#aiKey', fake);
  await popup.click('#aiEnable');
  await closing.promise;
  await expect(popup.locator('#aiPrivacy')).toContainText('Closing');
  await expect(page.locator('output')).toHaveText('Waiting');
  release.resolve();
  await expect(page.locator('output')).toHaveText(JSON.stringify(edit));
});

test('a session opened after cancellation is revoked without sending the prompt', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL });
  const opening = Promise.withResolvers(), release = Promise.withResolvers();
  await context.route(local + '/agc/api/openai', async route => {
    if (!route.request().postDataJSON()?.key) return route.fallback();
    opening.resolve();
    await release.promise;
    await route.fulfill({ json: { token } });
  });
  const popup = await launch(page);
  await popup.fill('#aiKey', fake);
  await popup.click('#aiEnable');
  await opening.promise;
  await page.click('#aiSettings');
  await page.click('#aiDisconnect');
  await expect(popup.locator('#aiPrivacy')).toContainText('Closing');
  release.resolve();
  await expect(page.locator('output')).toContainText('cancelled');
  expect(posts).toEqual([{ token, disconnect: true }]);
});

test('an unavailable or outdated local editor times out before any prompt is sent', async ({ page, context, request, baseURL }) => {
  await page.clock.install();
  const posts = await setup({ page, context, request, baseURL });
  await context.route(local + '/agc/', route => route.fulfill({ contentType: 'text/html', body: '<p>Old version</p>' }));
  const pending = page.waitForEvent('popup');
  await page.click('#run');
  const popup = await pending;
  await expect(popup.locator('p')).toHaveText('Old version');
  await page.clock.fastForward(16000);
  await expect(page.locator('output')).toContainText('Start the latest AGC Local');
  expect(posts).toEqual([]);
});

test('other origins have no link option and cannot reveal the local input', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL });
  await page.goto('https://example.invalid/agc/');
  await page.click('#aiSettings');
  await expect(page.locator('#aiLink')).toBeHidden();
  const pending = page.waitForEvent('popup');
  await page.evaluate(url => { window.preview = window.open(url); }, local + '/agc/#confirm-preview');
  const popup = await pending;
  await expect(popup.locator('#aiDialog')).toBeVisible();
  await page.evaluate(origin => {
    window.preview.postMessage({ type: 'agc:preview', id: crypto.randomUUID(), prompt: 'Make a game', mission: false }, origin);
  }, local);
  await expect.poll(() => popup.evaluate(() => window.messages.length)).toBe(1);
  await expect(popup.locator('#aiKey')).toBeDisabled();
  await expect(popup.locator('#aiReviewPrompt')).toBeHidden();
  expect(posts).toEqual([]);
});

test('unsupported missions show the same guidance in the web editor and AGC Local', async ({ page, context, request, baseURL }) => {
  const posts = await setup({ page, context, request, baseURL }, route =>
    route.fulfill({ status: 422, json: { detail: fake } }));
  await page.evaluate(() => { window.mission = true; });
  const popup = await launch(page);
  await popup.fill('#aiKey', fake);
  await popup.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(missionHelp);
  await page.goto(local + '/agc/');
  await page.click('#aiSettings');
  await page.fill('#aiKey', fake);
  await page.click('#aiEnable');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  await page.evaluate(() => { window.mission = true; });
  await page.click('#run');
  await expect(page.locator('output')).toHaveText(missionHelp);
  expect(posts.filter(body => body.prompt)).toEqual(Array(2).fill({ token, prompt, mission: true }));
});
