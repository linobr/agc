import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { chatHelp } from '../src/prompt-plan.mjs';

const site = 'https://linobr.github.io', local = 'http://127.0.0.1:41683';
const key = 'sk-' + 'synthetic-only-'.repeat(2), token = 'temporary-chat-token';
const prompt = 'Can I make something launch me up?';
const plan = { reply: 'Which surface?', commands: [], groups: [] };
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const dialog = read('index.html').match(/<dialog id="aiDialog"[\s\S]+?<\/dialog>/)[0];
const fixture = `<!doctype html><button id="aiSettings"><span id="aiSettingsLabel"></span></button>
  <div id="aiWelcome"><button id="aiSkip"></button></div><button id="aiSetup"></button>
  <button id="promptMode"></button><div id="promptUsage"></div><button id="run">Chat</button><output></output>
  ${dialog}<script type="module">
    import { initOpenAiSettings } from './src/openai-settings.js';
    window.messages = [];
    window.onmessage = event => messages.push(event.data);
    const ai = initOpenAiSettings(() => {});
    document.querySelector('#run').onclick = async () => {
      const out = document.querySelector('output');
      try { out.textContent = JSON.stringify((await ai.plan('${prompt}', new AbortController().signal, 'chat')).plan); }
      catch (e) { out.textContent = e.message; }
    };
  </script>`;

// Serve both origins and their modules from disk. No external requests or
// local service are needed, even when a test clicks the confirmation button.
async function setup(context, response = { json: { plan } }) {
  const posts = [];
  await context.route('**/*', route => {
    const req = route.request(), { origin, pathname } = new URL(req.url());
    if (![site, local].includes(origin)) return route.abort();
    if (pathname === '/agc/') return route.fulfill({ contentType: 'text/html', body: fixture });
    if (pathname === '/agc/api/openai') {
      expect(origin).toBe(local);
      if (req.method() === 'GET') return route.fulfill({ json: { available: true } });
      const body = req.postDataJSON();
      posts.push(body);
      if (body.key) return route.fulfill({ json: { token } });
      if (body.disconnect) return route.fulfill({ json: {} });
      return route.fulfill(response);
    }
    if (!/^\/agc\/src\/(openai-settings\.js|local-preview\.js|local-preview\.css|prompt-plan\.mjs|asset-catalog\.mjs)$/.test(pathname))
      return route.abort();
    const body = pathname.endsWith('.css') ? '' : "import.meta.env = { BASE_URL: '/agc/' };\n" + read(pathname.slice(5));
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  return posts;
}

async function openChat(page) {
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  const opening = page.waitForEvent('popup');
  await page.click('#run');
  return opening;
}

const confirmed = [{ key, single: true }, { token, prompt, chat: true }, { token, disconnect: true }];

test('linked chat checks compatibility before sharing text and confirms one request locally', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await openChat(page);
  await expect(popup.locator('#aiTitle')).toHaveText('Confirm one chat request');
  await expect(popup.locator('#aiReviewPrompt')).toHaveText(prompt);
  const messages = await popup.evaluate(() => window.messages);
  const id = messages[0].id;
  expect(messages).toEqual([
    { type: 'agc:chat-check', id: expect.any(String) },
    { type: 'agc:preview', id, prompt, chat: true },
  ]);
  expect(await page.evaluate(() => window.messages)).toContainEqual({ type: 'agc:chat-ready', id });
  await expect(popup.locator('#aiSingle')).toBeChecked();
  await expect(popup.locator('#aiSingle')).toBeDisabled();
  await popup.fill('#aiKey', key);
  expect(posts).toEqual([]);
  await popup.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(plan));
  expect(posts).toEqual(confirmed);
  const state = await page.evaluate(() => JSON.stringify([window.messages, localStorage, sessionStorage, document.body.innerHTML]));
  for (const secret of [key, token]) expect(state).not.toContain(secret);
});

test('a different mode or stale chat acknowledgement never gets the prompt', async ({ context, page }) => {
  const posts = await setup(context);
  await context.route(local + '/agc/', route => route.fulfill({ contentType: 'text/html', body: `<script>
    window.messages = [];
    onmessage = ({data}) => {
      messages.push(data);
      opener.postMessage({ type: 'agc:scenery-ready', id: data.id }, '${site}');
      opener.postMessage({ type: 'agc:chat-ready', id: 'stale' }, '${site}');
    };
    opener.postMessage({ type: 'agc:ready' }, '${site}');
  </script>` }));
  await page.clock.install();
  const popup = await openChat(page);
  await expect.poll(() => page.evaluate(() => window.messages)).toContainEqual({ type: 'agc:chat-ready', id: 'stale' });
  expect(await popup.evaluate(() => window.messages)).toEqual([{ type: 'agc:chat-check', id: expect.any(String) }]);
  await page.clock.fastForward(5100);
  const update = await page.evaluate(async () => (await import('./src/local-preview.js')).chatUpdate);
  await expect(page.locator('output')).toHaveText(update);
  expect(posts).toEqual([]);
});

test('the web editor rejects unsupported commands from a linked chat window', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await openChat(page);
  await expect(popup.locator('#aiReviewPrompt')).toHaveText(prompt);
  await popup.evaluate(({ site, plan }) => {
    const { id } = window.messages.find(message => message.type === 'agc:preview');
    opener.postMessage({ type: 'agc:plan', id, plan: { ...plan, commands: ['Delete the map'] } }, site);
  }, { site, plan });
  await expect(page.locator('output')).toHaveText(chatHelp);
  expect(posts).toEqual([]);
});

test('an older chat backend disconnects without retrying as an ordinary edit', async ({ context, page }) => {
  const posts = await setup(context, { status: 400, json: {} });
  const popup = await openChat(page);
  await popup.fill('#aiKey', key);
  await popup.click('#aiEnable');
  const update = await page.evaluate(async () => (await import('./src/local-preview.js')).chatUpdate);
  await expect(page.locator('output')).toHaveText(update);
  expect(posts).toEqual(confirmed);
});
