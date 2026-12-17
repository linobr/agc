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
  <button id="promptMode"></button><div id="promptUsage"></div>
  <textarea id="brief">${prompt}</textarea><button id="previewPrompt">Chat</button><output></output>
  ${dialog}<script type="module">
    import { initOpenAiSettings } from './src/openai-settings.js';
    window.messages = [];
    window.channelMessages = [];
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...args) {
      channelMessages.push(args[0]);
      return send.apply(this, args);
    };
    window.onmessage = event => {
      messages.push(event.data);
      window.peer = event.source;
    };
    const ai = initOpenAiSettings(() => {});
    document.querySelector('#previewPrompt').onclick = async event => {
      const out = document.querySelector('output');
      out.textContent = 'Waiting';
      const text = document.querySelector('#brief').value;
      try { out.textContent = JSON.stringify((await ai.plan(text, new AbortController().signal, 'chat', event)).plan); }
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
    if (!/^\/agc\/src\/(openai-settings\.js|local-preview\.js|local-preview\.css|prompt-plan\.mjs|(?:asset|cozy|kenney|online|tevy)-catalog\.mjs|(?:online|tevy)-rows\.mjs)$/.test(pathname))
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
  await page.click('#previewPrompt');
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
    { type: 'agc:preview', id, prompt, chat: true, allowReuse: true },
  ]);
  expect(await page.evaluate(() => window.messages)).toContainEqual({ type: 'agc:chat-ready', id, contextLimit: 2400 });
  await expect(popup.locator('#aiSessionOptions')).toHaveJSProperty('open', false);
  await expect(popup.locator('#aiRemember')).toBeHidden();
  await popup.click('#aiSessionOptions summary');
  await expect(popup.locator('#aiRemember')).toBeChecked();
  await expect(popup.locator('#aiQuick')).not.toBeChecked();
  await popup.check('#aiQuick');
  await expect(popup.locator('#aiNote')).toContainText('5 more paid chats');
  await popup.uncheck('#aiRemember');
  await expect(popup.locator('#aiQuick')).toBeHidden();
  await popup.check('#aiRemember');
  await expect(popup.locator('#aiQuick')).not.toBeChecked();
  await popup.uncheck('#aiRemember');
  await popup.click('#aiSessionOptions summary');
  await expect(popup.locator('#aiNote')).toContainText('This request only');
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
  expect(posts).toEqual([...firstRequest, { token, disconnect: true }]);
});

const firstRequest = [{ key }, { token, prompt, chat: true }];

async function remember(page, quick = false) {
  const popup = await openChat(page);
  await expect(popup.locator('#aiKey')).toBeEnabled();
  await expect(popup.locator('#aiRemember')).toBeChecked();
  await expect(popup.locator('#aiQuick')).toBeHidden();
  await expect(popup.locator('#aiQuick')).not.toBeChecked();
  if (quick) {
    await popup.click('#aiSessionOptions summary');
    await popup.check('#aiQuick');
  }
  await popup.fill('#aiKey', key);
  await popup.click('#aiEnable');
  return popup;
}

async function ready(page, popup) {
  await expect(page.locator('output')).toHaveText(JSON.stringify(plan));
  await expect(popup.locator('#aiTitle')).toHaveText('Ready for your next prompt');
  await expect(popup.locator('#aiDisconnect')).toBeVisible();
  await expect(popup.locator('#aiKey')).toHaveValue('');
  await expect(popup.locator('#aiReviewPrompt')).toBeHidden();
}

async function reviewAgain(page, popup, text) {
  await page.fill('#brief', text);
  await page.click('#previewPrompt');
  await expect(popup.locator('#aiReviewPrompt')).toHaveText(text);
  await expect(popup.locator('#aiEnable')).toBeEnabled();
  await expect(popup.locator('#aiKey')).toBeHidden();
  await expect(page.locator('output')).toHaveText('Waiting');
}

async function expectNoSecrets(page, popup) {
  for (const tab of [page, popup]) {
    const state = await tab.evaluate(() => JSON.stringify([window.messages, window.channelMessages, localStorage, sessionStorage,
      location.href, window.name, document.body.innerHTML]));
    for (const secret of [key, token]) expect(state).not.toContain(secret);
  }
}

const longer = 'Previous request: ' + prompt + '\nAssistant: ' + 'Try a wide landing. '.repeat(18) +
  'Which surface?\nCurrent request: the table';
for (const quick of [false, true]) {
  const approval = quick ? 'quick chat' : 'manual approval';
  test(approval + ' forwards a longer exchange only on a compatible connection', async ({ context, page }) => {
    const posts = await setup(context);
    const popup = await remember(page, quick);
    await ready(page, popup);
    await page.fill('#brief', longer);
    expect(posts).toEqual(firstRequest);
    await page.click('#previewPrompt');
    if (!quick) {
      await expect(popup.locator('#aiReviewPrompt')).toHaveText(longer);
      expect(posts).toEqual(firstRequest);
      await popup.click('#aiEnable');
    }
    await ready(page, popup);
    expect(posts).toEqual([...firstRequest, { token, prompt: longer, chat: true }]);
  });
  test(approval + ' keeps longer text out of a legacy window and preserves the next short request', async ({ context, page }) => {
    const posts = await setup(context);
    // The old popup acknowledges chat without advertising a context limit.
    await page.addInitScript(() => window.addEventListener('message', event => {
      if (event.data?.type === 'agc:chat-ready') delete event.data.contextLimit;
    }));
    const popup = await remember(page, quick);
    await ready(page, popup);
    await page.fill('#brief', longer);
    await page.click('#previewPrompt');
    await expect(page.locator('output')).toContainText('Update AGC Local');
    expect(posts).toEqual(firstRequest);
    expect(await popup.evaluate(() => window.messages.filter(m => m.prompt).map(m => m.prompt))).toEqual([prompt]);
    expect(await page.evaluate(() => window.channelMessages)).toEqual([]);
    await page.fill('#brief', 'the table');
    await page.click('#previewPrompt');
    if (!quick) await popup.click('#aiEnable');
    await ready(page, popup);
    expect(posts).toEqual([...firstRequest, { token, prompt: 'the table', chat: true }]);
  });
}

test('a key reused by default survives cancellation, requires fresh local consent and disconnects with the web editor', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await remember(page);
  await ready(page, popup);
  expect(posts).toEqual(firstRequest);

  await reviewAgain(page, popup, 'Add a house and a river');
  // Script-generated clicks must not authorize a request with the remembered key.
  await popup.evaluate(() => document.querySelector('#aiEnable').click());
  await popup.click('#aiLater');
  await expect(page.locator('output')).toContainText('cancelled');
  expect(posts).toEqual(firstRequest);

  const next = 'Add a house and a river with trees';
  await reviewAgain(page, popup, next);
  expect(context.pages()).toHaveLength(2);
  expect(posts).toEqual(firstRequest);
  await popup.click('#aiEnable');
  await ready(page, popup);
  const both = [...firstRequest, { token, prompt: next, chat: true }];
  expect(posts).toEqual(both);
  await expectNoSecrets(page, popup);
  await page.click('#aiSettings');
  await page.click('#aiDisconnect');
  await expect.poll(() => posts).toEqual([...both, { token, disconnect: true }]);
  await expect.poll(() => popup.isClosed()).toBe(true);
});

test('a follow-up can authorise five chats or end reuse after this preview', async ({context,page})=>{
  const posts = await setup(context);
  const popup = await remember(page);
  await ready(page, popup);
  await reviewAgain(page, popup, 'Choose a bridge');
  await popup.click('#aiSessionOptions summary');
  await popup.check('#aiQuick');
  await popup.click('#aiEnable');
  await ready(page, popup);
  await page.fill('#brief','Add a tree');
  await page.click('#previewPrompt');
  await ready(page,popup);
  expect(posts).toEqual([...firstRequest, {token,prompt:'Choose a bridge',chat:true}, {token,prompt:'Add a tree',chat:true}]);
  await popup.click('#aiDisconnect');
  await expect.poll(()=>popup.isClosed()).toBe(true);

  const next = await remember(page);
  await ready(page,next);
  await reviewAgain(page,next,'Last request');
  await next.click('#aiSessionOptions summary');
  await next.uncheck('#aiRemember');
  await expect(next.locator('#aiQuick')).toBeHidden();
  await next.click('#aiEnable');
  await expect(page.locator('output')).toHaveText(JSON.stringify(plan));
  await expect.poll(()=>next.isClosed()).toBe(true);
  expect(posts.slice(-4)).toEqual([...firstRequest, {token,prompt:'Last request',chat:true}, {token,disconnect:true}]);
});

test('quick chat grants five additional clicks in one tab and then requires fresh local approval', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await remember(page, true);
  await ready(page, popup);
  const expected = [...firstRequest];
  expect(posts).toEqual(expected);

  for (const text of ['Add a house and a bridge', 'u decide', 'Try red', 'Make it taller', 'A tree too']) {
    await page.fill('#brief', text);
    await page.click('#previewPrompt');
    await ready(page, popup);
    expected.push({ token, prompt: text, chat: true });
    expect(posts).toEqual(expected);
  }
  expect(context.pages()).toHaveLength(2);
  await expectNoSecrets(page, popup);

  await reviewAgain(page, popup, 'Add a small house');
  await expect(popup.locator('#aiSessionOptions')).toHaveJSProperty('open', false);
  await popup.click('#aiSessionOptions summary');
  await expect(popup.locator('#aiQuick')).toBeVisible();
  await expect(popup.locator('#aiQuick')).not.toBeChecked();
  expect(posts).toEqual(expected);
  await popup.click('#aiEnable');
  await ready(page, popup);
  expected.push({ token, prompt: 'Add a small house', chat: true });
  // Confirming just one more preview does not replenish the allowance.
  await reviewAgain(page, popup, 'Try a small tree');
  expect(posts).toEqual(expected);
  await popup.click('#aiLater');
  await expect(page.locator('output')).toContainText('cancelled');
});

test('a failed quick preview counts once and is never retried without a click', async ({ context, page }) => {
  await page.clock.install();
  const response = { json: { plan } };
  const posts = await setup(context, response);
  const popup = await remember(page, true);
  await ready(page, popup);
  const left = () => page.evaluate(async () => (await import('./src/local-preview.js')).quickPreviewsLeft());
  expect(await left()).toBe(5);

  Object.assign(response, { status: 429, json: { error: 'busy' } });
  const text = 'Choose a bridge for me';
  await page.fill('#brief', text);
  await page.click('#previewPrompt');
  await expect(page.locator('output')).toContainText('busy');
  await page.clock.fastForward(61000);
  const once = [...firstRequest, { token, prompt: text, chat: true }];
  expect(posts).toEqual(once);
  expect(await left()).toBe(4);

  Object.assign(response, { status: 200, json: { plan } });
  await page.click('#previewPrompt');
  await ready(page, popup);
  expect(posts).toEqual([...once, { token, prompt: text, chat: true }]);
  expect(await left()).toBe(3);
});

test('quick chat stays in its linked tab and disconnecting there revokes the session', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await remember(page, true);
  await ready(page, popup);
  const secondTab = await context.newPage();
  const secondPopup = await openChat(secondTab);
  await expect(secondPopup.locator('#aiKey')).toBeEnabled();
  await expect(secondPopup.locator('#aiKey')).toHaveValue('');
  await expect(secondPopup.locator('#aiRemember')).toBeChecked();
  await secondPopup.click('#aiLater');
  await expect(secondTab.locator('output')).toContainText('cancelled');
  expect(posts).toEqual(firstRequest);
  await page.click('#aiSettings');
  await page.click('#aiDisconnect');
  await expect.poll(() => posts).toEqual([...firstRequest, { token, disconnect: true }]);
  await expect.poll(() => popup.isClosed()).toBe(true);
});

test('quick chat cannot be triggered by a window message or a synthetic click', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await remember(page, true);
  await ready(page, popup);
  const text = 'Add a house';
  // A normal postMessage from the right tab and origin still lacks the private channel.
  await page.evaluate(({ local, text }) => {
    window.peer.postMessage({ type: 'agc:quick', id: crypto.randomUUID(), prompt: text, chat: true }, local);
  }, { local, text });
  await expect.poll(() => popup.evaluate(() => window.messages.at(-1).type)).toBe('agc:quick');
  await page.fill('#brief', text);
  await page.evaluate(() => document.querySelector('#previewPrompt').click());
  await expect(page.locator('output')).toContainText('Click Preview with OpenAI');
  await expect(popup.locator('#aiReviewPrompt')).toBeHidden();
  expect(await page.evaluate(() => window.channelMessages)).toEqual([]);
  expect(posts).toEqual(firstRequest);
  await expectNoSecrets(page, popup);
});

test('quick chat also requires a real click in the local window for the initial request', async ({ context, page }) => {
  const posts = await setup(context);
  const popup = await openChat(page);
  await popup.click('#aiSessionOptions summary');
  await popup.check('#aiQuick');
  await popup.fill('#aiKey', key);
  await popup.evaluate(() => document.querySelector('#aiEnable').click());
  await expect(popup.locator('#aiEnable')).toBeEnabled();
  await popup.click('#aiLater');
  await expect(page.locator('output')).toContainText('cancelled');
  expect(posts).toEqual([]);
});

for (const quick of [false, true]) test.describe(quick ? 'quick chat' : 'manual approval', () => {
  for (const action of ['Closing', 'Disconnecting']) {
    test(action + ' the local window removes consent for the next preview', async ({ context, page }) => {
      const posts = await setup(context);
      const popup = await remember(page, quick);
      await ready(page, popup);
      if (action === 'Closing') {
        // Browser teardown can detach Playwright routes before the pagehide keepalive reaches them.
        await popup.evaluate(() => window.close());
      } else {
        await popup.click('#aiDisconnect');
        await expect.poll(() => posts).toEqual([...firstRequest, { token, disconnect: true }]);
      }
      await expect.poll(() => popup.isClosed()).toBe(true);
      const opening = page.waitForEvent('popup');
      await page.click('#previewPrompt');
      const fresh = await opening;
      await expect(fresh.locator('#aiRemember')).toBeChecked();
      await expect(fresh.locator('#aiQuick')).toBeHidden();
      await expect(fresh.locator('#aiKey')).toBeEnabled();
      await expect(fresh.locator('#aiKey')).toHaveValue('');
      await fresh.click('#aiLater');
      await expect(page.locator('output')).toContainText('cancelled');
      expect(posts.filter(body => !body.disconnect)).toEqual(firstRequest);
    });
  }

  test('eight idle hours revoke the session without another provider request', async ({ context, page }) => {
    await page.clock.install();
    const posts = await setup(context);
    const popup = await remember(page, quick);
    await ready(page, popup);
    await page.clock.fastForward((8 * 60 - 1) * 60 * 1000);
    expect(posts).toEqual(firstRequest);
    expect(popup.isClosed()).toBe(false);
    await page.clock.fastForward(61 * 1000);
    await expect.poll(() => posts).toEqual([...firstRequest, { token, disconnect: true }]);
    await expect.poll(() => popup.isClosed()).toBe(true);
  });
});

for (const quick of [false, true]) test('waking after eight hours stops a stale ' + (quick ? 'quick chat' : 'manual review'), async ({context, page}) => {
  const posts = await setup(context);
  const popup = await remember(page, quick);
  await ready(page, popup);
  // Simulate a sleeping computer without running the scheduled timers.
  await popup.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 8 * 60 * 60 * 1000 + 1000;
  });
  await page.click('#previewPrompt');
  await expect(page.locator('output')).toContainText('session expired');
  expect(posts).toEqual([...firstRequest, {token,disconnect:true}]);
});

test('a restarted local service asks to reconnect without blaming the API key', async ({context, page}) => {
  const posts = await setup(context, {status:401,json:{error:'expired'}});
  const popup = await remember(page);
  await expect(page.locator('output')).toContainText('session expired');
  await expect.poll(()=>popup.isClosed()).toBe(true);
  expect(posts).toEqual([...firstRequest, {token,disconnect:true}]);
});

test('a rejected key is forgotten and the linked chat never automatically retries', async ({ context, page }) => {
  const posts = await setup(context, { status: 401, json: { error: 'key' } });
  const popup = await remember(page);
  await expect(page.locator('output')).toContainText('key');
  await expect.poll(() => popup.isClosed()).toBe(true);
  expect(posts).toEqual([...firstRequest, { token, disconnect: true }]);
});

test('a legacy hosted editor cannot silently opt into a reusable session', async ({ context, page }) => {
  const posts = await setup(context);
  await page.goto(site + '/agc/');
  const opening = page.waitForEvent('popup');
  await page.evaluate(({ local, prompt }) => {
    const child = window.open(local + '/agc/#confirm-preview');
    const id = crypto.randomUUID();
    addEventListener('message', ({ data, source }) => {
      if (source !== child) return;
      if (data.type === 'agc:ready') child.postMessage({ type: 'agc:chat-check', id }, local);
      if (data.type === 'agc:chat-ready') child.postMessage({ type: 'agc:preview', id, prompt, chat: true }, local);
    });
  }, { local, prompt });
  const popup = await opening;
  await expect(popup.locator('#aiReviewPrompt')).toHaveText(prompt);
  await expect(popup.locator('#aiKey')).toBeEnabled();
  await expect(popup.locator('#aiRemember')).toBeHidden();
  await expect(popup.locator('#aiQuick')).toBeHidden();
  await popup.fill('#aiKey', key);
  await popup.click('#aiEnable');
  await expect.poll(() => posts).toEqual(confirmed);
});

test('a linked tab can still request a one-shot preview from a previous AGC Local release', async ({ context, page }) => {
  const posts = await setup(context);
  await context.route(local + '/agc/', route => route.fulfill({ contentType: 'text/html', body: `<script>
    onmessage = ({ data }) => {
      const id = data.id;
      if (data.type === 'agc:chat-check') opener.postMessage({ type: 'agc:chat-ready', id }, '${site}');
      if (data.type === 'agc:preview') {
        const accepted = Object.keys(data).length === 4 && data.chat === true && data.prompt === '${prompt}';
        opener.postMessage(accepted ? { type: 'agc:plan', id, plan: ${JSON.stringify(plan)} }
          : { type: 'agc:error', id, code: 'outdated' }, '${site}');
      }
    };
    opener.postMessage({ type: 'agc:ready' }, '${site}');
  </script>` }));
  const popup = await openChat(page);
  await expect(page.locator('output')).toHaveText(JSON.stringify(plan));
  await expect.poll(() => popup.isClosed()).toBe(true);
  expect(posts).toEqual([]);
});

test('an expired follow-up review sends nothing and keeps the reusable session until its idle limit', async ({ context, page }) => {
  await page.clock.install();
  const posts = await setup(context);
  const popup = await remember(page);
  await ready(page, popup);
  await reviewAgain(page, popup, 'Add a river');
  await page.clock.fastForward(181000);
  await expect(page.locator('output')).toContainText('expired');
  await expect(popup.locator('#aiReviewPrompt')).toBeHidden();
  await expect(popup.getByRole('timer')).toHaveCount(0);
  await expect(page.locator('#brief')).toHaveValue('Add a river');
  await reviewAgain(page, popup, 'Add a house');
  expect(posts).toEqual(firstRequest);
  await popup.click('#aiEnable');
  await ready(page, popup);
  expect(posts).toEqual([...firstRequest, { token, prompt: 'Add a house', chat: true }]);
});

test('follow-up confirmation time is capped by the remaining local session', async ({ context, page }) => {
  await page.clock.install();
  const posts = await setup(context);
  const popup = await remember(page);
  await ready(page, popup);
  await page.clock.fastForward((8 * 60 - 1) * 60 * 1000);
  await reviewAgain(page, popup, 'Add a river');
  await expect(popup.getByRole('timer')).toHaveText(/Confirm within (1:00|0:5\d)/);
  await page.clock.fastForward(61000);
  await expect(page.locator('output')).toContainText('expired');
  await expect.poll(() => popup.isClosed()).toBe(true);
  expect(posts).toEqual([...firstRequest, { token, disconnect: true }]);
});
