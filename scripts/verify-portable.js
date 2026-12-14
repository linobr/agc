// Exercise the shipped ZIP and a local fake provider without using API credits.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES } from '../src/project.js';
import { ALL_MODELS, LIBRARY } from '../src/asset-catalog.mjs';

const root = await mkdtemp(join(tmpdir(), 'AGC Local '));
const archive = fileURLToPath(new URL('../dist/agc-local.zip', import.meta.url));
const mock = new URL('../tests/portable-provider.mjs', import.meta.url);
let server, browser;
try {
  execFileSync('unzip', ['-q', archive, '-d', root]);
  await access(join(root, 'Start AGC.command'), constants.X_OK);
  await access(join(root, 'Start AGC.cmd'));
  const catalog = await import(pathToFileURL(join(root, 'src', 'asset-catalog.mjs')).href);
  assert(LIBRARY.length, 'Expected a local model library');
  assert.deepEqual(catalog.ALL_MODELS, ALL_MODELS, 'The packaged catalog is out of date');
  server = spawn(process.execPath, ['--import', mock.href, 'agc.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: server.stdout });
  const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) });
  const url = line.match(/http:\/\/127\.0\.0\.1:\d+\/agc\//)?.[0];
  assert(url, 'Expected a local AGC address');
  browser = await chromium.launch({
    executablePath: process.env.AGC_CHROMIUM_EXECUTABLE,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage();
  for (const { file, thumb, bytes, sha256 } of LIBRARY) {
    const model = await page.request.get(url + file, { maxRedirects: 0 });
    assert.equal(model.status(), 200, file);
    assert.equal(model.headers()['content-type'], 'model/gltf-binary');
    const buffer = await model.body();
    assert.equal(buffer.length, bytes, file);
    assert.equal(createHash('sha256').update(buffer).digest('hex'), sha256, file);
    const image = await page.request.get(url + thumb, { maxRedirects: 0 });
    assert.equal(image.status(), 200, thumb);
    const ext = extname(thumb).slice(1);
    assert.equal(image.headers()['content-type'], 'image/' + ({ jpg: 'jpeg', svg: 'svg+xml' }[ext] || ext), thumb);
    assert((await image.body()).length, thumb);
  }
  const errors = [], posts = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const request = route.request();
    if (/^https?:/.test(request.url()) && !request.url().startsWith(url)) {
      errors.push('Unexpected external request');
      return route.abort();
    }
    if (request.method() === 'POST') posts.push(request.postDataJSON());
    return route.continue();
  });
  const click = id => page.locator('#' + id).click();
  await page.goto(url);
  const key = 'sk-' + 'portable-test-only-'.repeat(2);
  await click('aiSetup');
  await page.locator('#aiChoose:enabled').waitFor();
  await page.locator('#aiFile').setInputFiles({name: 'test.txt', mimeType:'text/plain', buffer:Buffer.from(key)});
  await page.waitForFunction(() => document.activeElement.id === 'aiEnable');
  await page.locator('#aiSingle').check();
  await click('aiEnable');
  await click('tryIslandBtn');
  await page.locator('#gamePrompt').fill('2 gems');
  await click('localPreview');
  await click('cancelPrompt');
  assert.deepEqual(posts, [{ key, single:true }]);
  const prompt = 'Turn this scan into a treasure hunt with two gems.';
  await page.locator('#gamePrompt').fill(prompt);
  await page.getByRole('button', {name:'Preview with OpenAI', exact:true}).click();
  await page.locator('#applyPrompt').waitFor();
  assert.match(await page.locator('#promptStatus').innerText(), /^OpenAI .*2 gems/);
  await click('applyPrompt');
  const { token } = posts[1];
  assert.equal(token.length, 64);
  assert.deepEqual(posts[1], { token, prompt });
  await page.locator('#gamePrompt').fill('3 gems');
  assert.equal(await page.locator('#previewPrompt').innerText(), 'Preview locally');
  await click('previewPrompt');
  await click('cancelPrompt');
  await click('promptPlus');
  await click('sceneryMode');
  await page.fill('#gamePrompt', 'Add a red car');
  await click('previewPrompt');
  await click('applyPrompt');
  const outputs = [await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))];
  for (const id of ['exportBtn', 'exportPlayableBtn']) {
    const download = page.waitForEvent('download');
    await click(id);
    const file = await (await download).path();
    if (id === 'exportBtn') {
      outputs.push(await readFile(file, 'utf8'));
      continue;
    }
    const html = execFileSync('unzip', ['-p', file, 'index.html'], { encoding:'utf8', maxBuffer:32*1024*1024 });
    const embedded = html.match(/<script type="application\/json" id="agcOfflineGame">([^<]+)<\/script>/);
    assert(embedded, 'Expected a playable payload');
    const { project, scan } = readPlayableData(embedded[1], MAX_PROJECT_BYTES);
    assert(project.length && scan.length, 'The example must contain both project and GLB');
    const saved = new TextDecoder().decode(project);
    assert.deepEqual(JSON.parse(saved), JSON.parse(outputs[1]));
    assert.equal(JSON.parse(saved).version, 9);
    assert.equal(JSON.parse(saved).scenery[0].kind, 'car');
    outputs.push(html, saved, new TextDecoder().decode(scan));
  }
  for (const content of outputs)
    for (const secret of [key, token, prompt]) assert(!content.includes(secret), 'Unexpected session data in an export or browser storage');
  await click('aiSettings');
  assert.equal(await page.locator('#aiKeyStatus').innerText(), 'API connection verified');
  const disconnected = page.waitForResponse(url+'api/openai');
  await click('aiDisconnect');
  assert.equal((await disconnected).status(), 200);
  assert.deepEqual(posts.slice(2), [{token, disconnect:true}]);
  assert.equal(await readFile(join(root, 'preview-count'), 'utf8'), '1');
  // Serve the built editor under its Pages origin, fully intercepted. The
  // popup uses the real extracted loopback server and its real response headers.
  {
    const standard = 'http://127.0.0.1:41683/agc/';
    const site = 'https://linobr.github.io/agc/';
    const context = await browser.newContext();
    const web = await context.newPage();
    const brief = 'Create a 45 second escape under the stars.';
    const localCalls = [];
    await context.route('**/*', async route => {
      const request = route.request(), address = request.url();
      if (address.startsWith(site) && request.method() === 'GET') {
        const asset = await context.request.get(url + address.slice(site.length), { maxRedirects: 0 });
        return route.fulfill({ response: asset });
      }
      if (address.startsWith(standard)) {
        if (request.method() === 'POST') localCalls.push(request.postDataJSON());
        if (standard === url) return route.continue();
        // A real editor may be occupying the default port. Keep both browser
        // origins intact, but route only to our isolated test server. Preserve
        // cross-origin headers so the server can still reject invalid requests.
        const headers = await request.allHeaders();
        headers.host = new URL(url).host;
        if (headers.origin === new URL(standard).origin) headers.origin = new URL(url).origin;
        // Chromium adds Fetch Metadata after interception. Only simulate it
        // for API reads from the actual first-party confirmation window.
        if (address === standard + 'api/openai' && request.method() === 'GET') {
          assert.equal(request.frame().url(), standard + '#confirm-preview');
          headers['sec-fetch-site'] ??= 'same-origin';
        }
        const response = await route.fetch({
          url: url + address.slice(standard.length), headers, maxRedirects: 0,
        });
        return route.fulfill({ response });
      }
      errors.push('Unexpected request outside the web editor and AGC Local');
      return route.abort();
    });
    context.on('weberror', e => errors.push(e.error().message));
    await web.goto(site);
    await web.click('#aiSetup');
    await web.click('#aiLink');
    await web.click('#tryIslandBtn');
    await web.waitForSelector('#gamePrompt');
    await web.click('#promptPlus');
    await web.click('#missionMode');
    await web.fill('#gamePrompt', brief);
    const windowOpened = web.waitForEvent('popup');
    await web.getByRole('button', { name:'Preview with OpenAI', exact:true }).click();
    const popup = await windowOpened;
    await popup.waitForSelector('#aiKey:enabled');
    assert.equal(await popup.innerText('#aiReviewPrompt'), brief);
    assert.deepEqual(localCalls, []);
    await popup.fill('#aiKey', key);
    await popup.click('#aiEnable');
    await web.click('#applyPrompt');
    assert.equal(await web.inputValue('#gameMode'), '45');
    assert.equal(await web.inputValue('#lightingMode'), 'moonlight');
    const session = localCalls[1].token;
    assert.deepEqual(localCalls, [{ key, single:true }, { token:session, prompt:brief, mission:true },
      { token:session, disconnect:true }]);
    const saved = await web.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.body.innerHTML]));
    for (const value of [key, session]) assert(!saved.includes(value), 'Unexpected session data in web editor');
    assert.equal(await readFile(join(root, 'preview-count'), 'utf8'), '11');
    await web.click('#promptPlus');
    await web.click('#sceneryMode');
    await web.getByRole('button', { name:'Windmill · AI' }).click();
    const design = 'Build a windmill with red blades';
    assert.equal(await web.inputValue('#gamePrompt'), design);
    const opened = web.waitForEvent('popup');
    await web.getByRole('button', { name:'Preview with OpenAI', exact:true }).click();
    const confirm = await opened;
    await confirm.waitForSelector('#aiKey:enabled');
    assert.equal(await confirm.innerText('#aiReviewPrompt'), design);
    assert.equal(localCalls.length, 3);
    await confirm.fill('#aiKey', key);
    await confirm.click('#aiEnable');
    await web.click('#applyPrompt');
    const second = localCalls[4].token;
    assert.deepEqual(localCalls.slice(3), [{ key, single:true }, { token:second, prompt:design, scenery:true },
      { token:second, disconnect:true }]);
    assert.equal(await readFile(join(root, 'preview-count'), 'utf8'), '111');
    await web.click('#promptPlus');
    await web.click('#talkMode');
    const idea = 'Add a jump pad and switch to daylight';
    await web.fill('#gamePrompt', idea);
    // Local combinations work without the relay. Ask explicitly for the
    // provider path here so this test still exercises hosted confirmation.
    assert.equal(await web.innerText('#previewPrompt'), 'Preview locally');
    await web.click('#previewPrompt');
    await web.waitForSelector('#applyPrompt:enabled');
    assert.equal(localCalls.length, 6);
    await web.click('#cancelPrompt');
    await web.uncheck('#libraryFirst');
    await web.fill('#gamePrompt', idea);
    const chatWindow = web.waitForEvent('popup');
    await web.getByRole('button', { name:'Preview with OpenAI', exact:true }).click();
    const chat = await chatWindow;
    await chat.waitForSelector('#aiKey:enabled');
    assert.equal(await chat.innerText('#aiReviewPrompt'), idea);
    assert.equal(localCalls.length, 6);
    await chat.fill('#aiKey', key);
    await chat.click('#aiEnable');
    await web.waitForSelector('#applyPrompt', { timeout:10000 });
    await web.click('#applyPrompt');
    assert.equal(await web.inputValue('#lightingMode'), 'studio');
    const third = localCalls[7].token;
    assert.deepEqual(localCalls.slice(6), [{ key, single:true }, { token:third, prompt:idea, chat:true },
      { token:third, disconnect:true }]);
    assert.equal(await readFile(join(root, 'preview-count'), 'utf8'), '1111');
    // Reopen the saved project with the original scan before creating the
    // offline player. The editor must not need another model response.
    const saving = web.waitForEvent('download');
    await web.click('#exportBtn');
    const buffer = await readFile(await (await saving).path());
    const snapshot = JSON.parse(buffer);
    for (const secret of [key, session, second, third, design, brief, idea])
      assert(!buffer.includes(secret), 'Unexpected private data in saved project');
    await web.reload();
    await web.setInputFiles('#projectInput', { name:'windmill.agc', mimeType:'application/json', buffer });
    await web.waitForSelector('#chooseProjectScan');
    await web.setInputFiles('#projectScanInput', join(root, 'agc', 'examples', 'pine-island.glb'));
    await web.waitForFunction(() => document.querySelector('#projectStatus').textContent.includes('Project opened'));
    assert.equal(localCalls.length, 9);
    const download = web.waitForEvent('download');
    await web.click('#exportPlayableBtn');
    const zip = await (await download).path();
    const html = execFileSync('unzip', ['-p', zip, 'index.html'], { encoding:'utf8', maxBuffer:32*1024*1024 });
    const data = html.match(/<script type="application\/json" id="agcOfflineGame">([^<]+)<\/script>/);
    const project = new TextDecoder().decode(readPlayableData(data[1], MAX_PROJECT_BYTES).project);
    const game = JSON.parse(project);
    assert.equal(game.version, 10);
    assert.equal(game.gameplay.filter(o => o.type === 'launchpad').length, 1);
    assert.deepEqual(game.scenery, snapshot.scenery);
    assert.deepEqual(game.gameplay, snapshot.gameplay);
    assert.equal(game.scenery[0].kind, 'custom');
    assert.equal(game.scenery[0].parts.length, 4);
    assert.equal(game.timeLimit, 45);
    for (const secret of [key, session, second, third, design, brief, idea])
      assert(!project.includes(secret), 'Unexpected private data in exported game');
    execFileSync('unzip', ['-q', zip, 'index.html', '-d', join(root, 'player')]);
    await context.close();
    const offline = await browser.newContext({ offline:true });
    offline.on('weberror', e => errors.push(e.error().message));
    const player = await offline.newPage();
    await player.goto(pathToFileURL(join(root, 'player', 'index.html')).href);
    await player.click('#offlineGamePlay');
    await player.waitForFunction(() => document.querySelector('#gameHudCount').textContent.includes('0 / 2'));
    assert.match(await player.innerText('#gameHudTime'), /s left/);
    await offline.close();
    console.log('Hosted mission, custom object and AI chat previews passed with a simulated provider. Reopened project and started offline game.');
    if (url !== standard) console.log('Default port in use. Browser requests were routed to the isolated test server.');
  }
  assert.deepEqual(errors, []);
  console.log('Portable ZIP passed. Local preview, one-request limit, private exports and disconnect verified.');
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  await rm(root, { recursive:true, force:true });
}
