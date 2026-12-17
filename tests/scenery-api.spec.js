import { openPromptMenu } from './fixture.js';
import { test, expect } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { createOpenAiHandler } from '../scripts/openai-prompt.mjs';
import { sceneryKinds, sceneryHelp, validSceneryPlan } from '../src/prompt-plan.mjs';

const key = 'sk-' + 'synthetic-only-'.repeat(2);
const prompt = 'Add a lighthouse with a conical roof and 7 trees near the bridge.';
const tree = { kind: 'tree', count: 7, scale: 1, color: null, placement: 'bridge', parts: [] };
const tower = { shape: 'cylinder', color: '#efefef', x: 0, y: 1, z: 0, width: 1, height: 2, depth: 1 };
const lighthouse = { ...tree, kind: 'custom', count: 1, parts: [
  tower, { ...tower, shape: 'box', color: '#facc15', y: 2.25, height: .5 },
  { ...tower, shape: 'cone', color: '#EE3333', y: 2.75, height: .5 },
] };
const plan = { groups: [lighthouse, tree] };
const hidden = { ...tower, script: key };
const unsafe = { groups: [{ ...lighthouse, parts: [hidden] }] };

test('scenery is bounded geometry with no text, references or arbitrary data', () => {
  expect(validSceneryPlan(plan)).toBe(true);
  for (const kind of sceneryKinds.filter(kind => kind !== 'custom'))
    expect(validSceneryPlan({ groups: [{ ...tree, kind, count: 8, color: '#aAbBcC' }] })).toBe(true);
  const full = { ...lighthouse, parts: Array(16).fill(tower) };
  expect(validSceneryPlan({ groups: [full, full] })).toBe(true);
  for (const bad of [null, {}, [], { groups: [] }, { groups: Array(1) }, { ...plan, url: key }, unsafe,
    { groups: [tree, tree] }, { groups: [full, full, lighthouse] }])
    expect(validSceneryPlan(bad)).toBe(false);
  for (const changes of [{ count: 0 }, { count: 1.5 }, { count: 9 }, { color: 'blue' }, { color: '#aabbccdd' },
    { placement: [0,0,0] }, { scale: .49 }, { scale: 2.01 }, { scale: NaN }, { kind: 'html' },
    { kind: 'custom' }, { parts: [tower] }, { asset: 'https://example.invalid/' }])
    expect(validSceneryPlan({ groups: [{ ...tree, ...changes }] })).toBe(false);
  for (const parts of [[], Array(17).fill(tower), ...[
    { width: 0 }, { height: -1 }, { depth: Infinity }, { x: NaN }, { x: 1.51 }, { z: -1.51 },
    { y: 1.02 }, { y: .98 }, { y: 2.1, height: 4.2 }, { color: null }, { color: key }, { shape: 'mesh' },
  ].map(change => [{ ...tower, ...change }])])
    expect(validSceneryPlan({ groups: [{ ...lighthouse, parts }] })).toBe(false);
});

// Exercise the real handler without opening a socket or using any secrets.
function service() {
  const calls = [];
  const handle = createOpenAiHandler({ fetch: async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [
      { type: 'output_text', text: JSON.stringify(calls.length === 1 ? plan : unsafe) },
    ] }] });
  } });
  async function post(body) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST', socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 5555 },
      headers: { 'content-type': 'application/json', host: '127.0.0.1:5555', origin: 'http://127.0.0.1:5555' },
    });
    const res = Object.assign(new EventEmitter(), {
      writeHead(status) { this.status = status; }, end(text) { this.body = JSON.parse(text); },
    });
    await handle(req, res);
    return { status: res.status, ...res.body };
  }
  return { calls, post };
}

test('one explicit scenery request uses a strict schema and rejects mixed requests before charging', async () => {
  const { calls, post } = service();
  const { token } = await post({ key, single: true });
  const request = { token, prompt, scenery: true };
  for (const changes of [{ scenery: false }, { scenery: 1 }, { mission: true }, { mission: false },
    { disconnect: true }, { prompt: key }, { scan: {} }, { scene: plan }])
    expect(await post({ ...request, ...changes })).toEqual({ status: 400 });
  expect(calls).toEqual([]);
  expect(await post(request)).toEqual({ status: 200, plan });
  expect(await post(request)).toEqual({ status: 409, error: 'limit' });
  expect(calls).toHaveLength(1);
  const [payload] = calls;
  expect(payload).toMatchObject({ store: false, input: prompt, text: { format: { name: 'scenery_plan', strict: true } } });
  expect(payload.max_output_tokens).toBeGreaterThanOrEqual(2048);
  const { schema } = payload.text.format;
  const groups = schema.properties.groups, parts = groups.items.properties.parts;
  expect(groups.maxItems).toBe(8);
  expect(parts.maxItems).toBe(16);
  for (const record of [schema, groups.items, parts.items]) {
    expect(record.additionalProperties).toBe(false);
    expect(record.required).toEqual(Object.keys(record.properties));
  }
  for (const secret of [key, token]) expect(JSON.stringify(payload)).not.toContain(secret);
  const next = await post({ key });
  expect(await post({ ...request, token: next.token })).toEqual({ status: 422 });
});

const site = 'https://linobr.github.io', local = 'http://127.0.0.1:41683';
const dialog = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<dialog id="aiDialog"[\s\S]+?<\/dialog>/)[0];
const fixture = `<!doctype html><button id="aiSettings"><span id="aiSettingsLabel"></span></button>
  <div id="aiWelcome"><button id="aiSkip"></button></div><button id="aiSetup"></button>
  <button id="promptMode"></button><div id="promptUsage"></div><button id="run">Preview</button><output></output>
  ${dialog}<script type="module">
    import { initOpenAiSettings } from './src/openai-settings.js';
    const ai = initOpenAiSettings(() => {});
    const out = document.querySelector('output');
    window.messages = [];
    window.onmessage = event => messages.push(event.data);
    document.querySelector('#run').onclick = async () => {
      out.textContent = 'Waiting';
      try { out.textContent = JSON.stringify((await ai.plan('${prompt}', new AbortController().signal, 'scenery')).plan); }
      catch (e) { out.textContent = e.message; }
    };
  </script>`;

// Neither browser origin leaves the test. Serve just the real settings modules
// from the isolated development server. Replace every API response locally.
async function setup({ context, request, baseURL }, replies) {
  const posts = [];
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (![local, site].includes(url.origin)) return route.abort();
    if (url.pathname === '/agc/') return route.fulfill({ contentType: 'text/html', body: fixture });
    if (url.pathname === '/agc/api/openai') {
      expect(url.origin).toBe(local);
      if (req.method() === 'GET') return route.fulfill({ json: { available: true } });
      const body = req.postDataJSON();
      posts.push(body);
      if (body.key) return route.fulfill({ json: { token: 'local-only' } });
      if (body.disconnect) return route.fulfill({ json: {} });
      return route.fulfill(await replies.shift());
    }
    if (url.pathname.endsWith('/local-preview.css')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (!/^\/agc\/src\/(openai-settings\.js|local-preview\.js|prompt-plan\.mjs|(?:asset|cozy|kenney|online|tevy)-catalog\.mjs|(?:online|tevy)-rows\.mjs)$/.test(url.pathname)) return route.abort();
    const response = await request.get(new URL(url.pathname, baseURL).href, { maxRedirects: 0 });
    return route.fulfill({ response });
  });
  return posts;
}

test('the web editor validates custom designs and never sees a local key or session', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, [{ json: { plan } }, { json: { plan: unsafe } }]);
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  for (const expected of [JSON.stringify(plan), sceneryHelp]) {
    const calls = posts.length;
    const popup = page.waitForEvent('popup');
    await page.click('#run');
    const review = await popup;
    await expect(review.locator('#aiTitle')).toHaveText('Confirm one scenery preview');
    await expect(review.locator('#aiReviewPrompt')).toHaveText(prompt);
    await expect(review.locator('#aiSingle')).toBeChecked();
    await expect(review.locator('#aiSingle')).toBeDisabled();
    await review.click('#aiSessionOptions summary');
    await review.uncheck('#aiRemember');
    await review.fill('#aiKey', key);
    expect(posts).toHaveLength(calls);
    await review.click('#aiEnable');
    await expect(page.locator('output')).toHaveText(expected);
    expect(posts.slice(calls)).toEqual([{ key, single: true }, { token: 'local-only', prompt, scenery: true },
      { token: 'local-only', disconnect: true }]);
  }
  const state = await page.evaluate(() => JSON.stringify([messages, localStorage, sessionStorage, document.body.innerHTML]));
  for (const secret of [key, 'local-only']) expect(state).not.toContain(secret);
});

test('late confirmation still leaves time for a full scenery request and cleanup', async ({ context, request, baseURL, page }) => {
  const pending = Promise.withResolvers();
  const posts = await setup({ context, request, baseURL }, [pending.promise]);
  await page.clock.install();
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  const opening = page.waitForEvent('popup');
  await page.click('#run');
  const popup = await opening;
  await popup.click('#aiSessionOptions summary');
  await popup.uncheck('#aiRemember');
  await popup.fill('#aiKey', key);
  await page.clock.fastForward(175000);
  expect(posts).toEqual([]);
  await popup.click('#aiEnable');
  await expect.poll(() => posts.length).toBe(2);
  await page.clock.fastForward(89000);
  pending.resolve({ json: { plan } });
  await expect(page.locator('output')).toHaveText(JSON.stringify(plan));
  expect(posts).toEqual([{ key, single: true }, { token: 'local-only', prompt, scenery: true },
    { token: 'local-only', disconnect: true }]);
});

test('an unconfirmed scenery preview expires without any key import or charge', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, []);
  await page.clock.install();
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  const opening = page.waitForEvent('popup');
  await page.click('#run');
  await (await opening).fill('#aiKey', key);
  await page.clock.fastForward(181000);
  await expect(page.locator('output')).toContainText('No request was sent to OpenAI');
  expect(posts).toEqual([]);
});

test('the web editor checks geometry independently of the local window', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, []);
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  const opening = page.waitForEvent('popup');
  await page.click('#run');
  const popup = await opening;
  await expect(popup.locator('#aiReviewPrompt')).toHaveText(prompt);
  await popup.evaluate(({ site, unsafe }) => {
    const { id } = window.messages.find(message => message.type === 'agc:preview');
    opener.postMessage({ type: 'agc:plan', id, plan: unsafe }, site);
  }, { site, unsafe });
  await expect(page.locator('output')).toHaveText(sceneryHelp);
  expect(posts).toEqual([]);
});

test('an outdated popup never gets the brief or requests a key', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, []);
  await context.route(local + '/agc/', route => route.fulfill({ contentType: 'text/html', body:
    `<script>window.messages=[]; onmessage=e=>messages.push(e.data); opener.postMessage({type:'agc:ready'}, '${site}');</script>` }));
  await page.clock.install();
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  const opening = page.waitForEvent('popup');
  await page.click('#run');
  const popup = await opening;
  await expect.poll(() => popup.evaluate(() => window.messages)).toEqual([{ type: 'agc:scenery-check', id: expect.any(String) }]);
  await page.clock.fastForward(5100);
  await expect(page.locator('output')).toContainText('Update AGC Local');
  expect(posts).toEqual([]);
});

test('the direct editor rejects unsafe plans and explains older servers', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, [
    { json: { plan: unsafe } }, { status: 400, json: {} }, { status: 404, contentType: 'text/html', body: '<h1>Missing</h1>' },
  ]);
  await page.goto(local + '/agc/');
  await page.click('#aiSettings');
  await page.fill('#aiKey', key);
  await page.click('#aiEnable');
  await page.click('#run');
  await expect(page.locator('output')).toHaveText(sceneryHelp);
  for (let i = 0; i < 2; i++) {
    await page.click('#run');
    await expect(page.locator('output')).toContainText('Update AGC Local');
  }
  expect(posts).toEqual([{ key }, ...Array(3).fill({ token: 'local-only', prompt, scenery: true })]);
});

test('impossible known decorations in a custom brief cost no request, in either order', async ({ page }) => {
  const posts = [];
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: req.url().endsWith('/openai') } });
    const body = req.postDataJSON();
    posts.push(body);
    if (body.key) return route.fulfill({ json: { token: 'local-only' } });
    return route.fulfill({ status: 422, json: {} });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await openPromptMenu(page);
  await page.click('#sceneryMode');
  await page.click('#aiSettings');
  await page.fill('#aiKey', key);
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await expect(page.locator('#gamePrompt')).toBeFocused();
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  // A plain lighthouse comes from the library. A custom roof still requires a design.
  const custom = 'a lighthouse with a red roof';
  for (const brief of ['a huge house and ' + custom, custom + ' and a huge house']) {
    await page.fill('#gamePrompt', 'Add ' + brief + ' near the start');
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText('No clear space');
    await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
    await expect(page.locator('#applyPrompt')).toBeHidden();
  }
  expect(posts).toEqual([{ key, single: true }]);
  const possible = 'Add a lamp and ' + custom;
  await page.fill('#gamePrompt', possible);
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toHaveText(sceneryHelp);
  expect(posts[1]).toEqual({ token: 'local-only', prompt: possible, scenery: true });
});

test('a spent custom preview can reconnect in place without resending the prompt', async ({ page }) => {
  const posts = [];
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: req.url().endsWith('/openai') } });
    const body = req.postDataJSON();
    posts.push(body);
    if (body.key) return route.fulfill({ json: { token: 'session-' + posts.length } });
    if (body.disconnect) return route.fulfill({ json: {} });
    return route.fulfill({ status: 504, json: {} });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await openPromptMenu(page);
  await page.click('#sceneryMode');
  const brief = 'Build a windmill with red blades';
  await page.fill('#gamePrompt', brief);
  await page.click('#connectForObjects');
  await page.fill('#aiKey', key);
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('timed out');
  await page.click('#connectForObjects');
  await page.getByRole('button', { name: 'Reconnect', exact: true }).click();
  await expect(page.locator('#aiKey')).toBeFocused();
  await expect(page.locator('#aiKey')).toHaveValue('');
  await expect(page.locator('#aiSingle')).toBeChecked();
  await expect.poll(() => posts.length).toBe(3);
  await page.fill('#aiKey', key);
  await page.click('#aiEnable');
  await expect(page.locator('#gamePrompt')).toHaveValue(brief);
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
  expect(posts).toEqual([{ key, single: true }, { token: 'session-1', prompt: brief, scenery: true },
    { token: 'session-1', disconnect: true }, { key, single: true }]);
});

test('an empty 401 clears a stale key session instead of suggesting a network retry', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, [{ status: 401, body: '' }]);
  await page.goto(local + '/agc/');
  await page.click('#aiSettings');
  await page.fill('#aiKey', key);
  await page.click('#aiEnable');
  await page.click('#run');
  await expect(page.locator('output')).toContainText('session expired');
  await expect(page.locator('#aiSettingsLabel')).toHaveText('AI setup');
  await page.click('#aiSettings');
  await expect(page.locator('#aiKey')).toHaveValue('');
  expect(posts).toHaveLength(2);
});

test('the hosted editor distinguishes exhausted credits from a temporary API limit', async ({ context, request, baseURL, page }) => {
  const posts = await setup({ context, request, baseURL }, [
    { status: 429, json: { error: 'quota', detail: key } },
    { status: 429, json: { error: 'rate', detail: key } },
  ]);
  await page.goto(site + '/agc/');
  await page.click('#aiSettings');
  await page.click('#aiLink');
  for (const expected of ['API credits and spending limit', 'Wait and try again']) {
    const opening = page.waitForEvent('popup');
    await page.click('#run');
    const review = await opening;
    await review.click('#aiSessionOptions summary');
    await review.uncheck('#aiRemember');
    await review.fill('#aiKey', key);
    await review.click('#aiEnable');
    await expect(page.locator('output')).toContainText(expected);
  }
  expect(posts.filter(body => body.prompt)).toHaveLength(2);
  expect(posts.filter(body => body.disconnect)).toHaveLength(2);
  expect(await page.evaluate(() => JSON.stringify(window.messages))).not.toContain(key);
});
