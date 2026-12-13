// Exercise the shipped ZIP and a local fake provider without using API credits.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES } from '../src/project.js';

const root = await mkdtemp(join(tmpdir(), 'AGC Local '));
const archive = fileURLToPath(new URL('../dist/agc-local.zip', import.meta.url));
const mock = new URL('../tests/portable-provider.mjs', import.meta.url);
let server, browser;
try {
  execFileSync('unzip', ['-q', archive, '-d', root]);
  await access(join(root, 'Start AGC.command'), constants.X_OK);
  await access(join(root, 'Start AGC.cmd'));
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
  const outputs = [await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))];
  for (const id of ['exportBtn', 'exportPlayableBtn']) {
    const download = page.waitForEvent('download');
    await click(id);
    const file = await (await download).path();
    if (id === 'exportBtn') {
      outputs.push(await readFile(file, 'utf8'));
      continue;
    }
    const html = execFileSync('unzip', ['-p', file, 'index.html'], { encoding:'utf8', maxBuffer:4*1024*1024 });
    const embedded = html.match(/<script type="application\/json" id="agcOfflineGame">([^<]+)<\/script>/);
    assert(embedded, 'Expected a playable payload');
    const { project, scan } = readPlayableData(embedded[1], MAX_PROJECT_BYTES);
    assert(project.length && scan.length, 'The example must contain both project and GLB');
    outputs.push(html, new TextDecoder().decode(project), new TextDecoder().decode(scan));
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
  assert.deepEqual(errors, []);
  console.log('Portable ZIP passed. Local preview, one simulated request, private exports and disconnect verified.');
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  await rm(root, { recursive:true, force:true });
}
