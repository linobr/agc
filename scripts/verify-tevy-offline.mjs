// After npm run build and starting the preview server:
// node scripts/verify-tevy-offline.mjs http://127.0.0.1:4299/agc/
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { assetById } from '../src/asset-catalog.mjs';
import { readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES, parseProject } from '../src/project.js';

const url = new URL(process.argv[2] || 'http://127.0.0.1:4299/agc/');
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use the local production preview.');
const bridge = assetById('tevy-wooden-footbridge-v1');
const coin = assetById('tevy-online-gold-coin-v1-lod2');
const entries = [bridge, coin];
const ids = entries.map(entry => entry.id);
const fixture = await readFile(new URL('../tests/fixtures/tevy-gold-coin.glb', import.meta.url));
const digest = data => createHash('sha256').update(data).digest('hex');
assert.equal(digest(fixture), coin.sha256);
const directory = resolve('test-results/tevy-offline');
await mkdir(directory, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.AGC_CHROMIUM_EXECUTABLE,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

// Listen to the real Three.js worker and native image decoder. Missing textures
// can otherwise fail silently while the scene graph still contains both names.
function observeTextures() {
  const log = window.textureLog = { decoded: [], images: [], violations: [] };
  document.addEventListener('securitypolicyviolation', event => log.violations.push(event.violatedDirective));
  window.Worker = new Proxy(window.Worker, {
    construct(target, args) {
      const worker = Reflect.construct(target, args);
      worker.addEventListener('message', ({ data }) => {
        if (data?.type !== 'transcode') return;
        const level = data.data.faces[0].mipmaps[0];
        if (level.data.byteLength > 0) log.decoded.push([level.width, level.height]);
      });
      return worker;
    },
  });
  const native = window.createImageBitmap;
  window.createImageBitmap = function(...args) {
    const result = native.apply(this, args);
    const blob = args[0];
    if (blob instanceof Blob && blob.type === 'image/png') {
      log.images.push(result.then(async () => {
        const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        return [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join('');
      }));
    }
    return result;
  };
}

function bridgeImages(bytes) {
  const glb = Buffer.from(bytes);
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, jsonEnd).toString());
  return doc.images.map(image => {
    assert.equal(image.mimeType, 'image/png');
    const view = doc.bufferViews[image.bufferView];
    const offset = jsonEnd + 8 + (view.byteOffset || 0);
    return digest(glb.subarray(offset, offset + view.byteLength));
  });
}

async function verifyTextures(page, pngHashes) {
  const log = await page.evaluate(async () => ({
    ...window.textureLog, images: await Promise.all(window.textureLog.images),
  }));
  assert.deepEqual(log.violations, []);
  assert.deepEqual(log.decoded, Array(3).fill([256, 256]), 'Expected the three Gold Coin KTX2 maps.');
  assert(pngHashes.length > 0 && pngHashes.every(hash => log.images.includes(hash)), 'Missing bridge texture.');
}

async function download(page, locator) {
  const event = page.waitForEvent('download');
  await locator.click();
  const file = await event;
  const name = file.suggestedFilename();
  assert(/^[^/\\]+\.agc$/.test(name) || name === 'agc-playable.zip', 'Unexpected download name.');
  const path = resolve(directory, name);
  await file.saveAs(path);
  return path;
}

const errors = [];
async function ready(page, selector, status) {
  try {
    await Promise.race([
      page.locator(selector + ':enabled').waitFor({ timeout: 15000 }),
      page.waitForEvent('pageerror', { timeout: 15000 }).then(error => { throw error; }),
    ]);
  } catch (error) {
    throw new Error((await page.textContent(status)) + '\n' + errors.join('\n'), { cause: error });
  }
}

async function openPage(offline) {
  const page = await browser.newPage({ offline, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /THREE\.|texture|WebAssembly|Content Security Policy/i.test(message.text()))
      errors.push(message.text().slice(0, 240));
  });
  await page.addInitScript(observeTextures);
  return page;
}

try {
  const page = await openPage(false);
  const external = [];
  await page.route(/^https?:/, route => {
    const request = route.request();
    if (new URL(request.url()).origin === url.origin) return route.continue();
    external.push([request.method(), request.url()]);
    if (request.method() !== 'GET' || request.url() !== coin.source) return route.abort();
    if (request.headers().referer || request.postData()) {
      errors.push('The model request must not send the project URL or a request body.');
      return route.abort();
    }
    return route.fulfill({
      contentType: 'model/gltf-binary', body: fixture, headers: { 'access-control-allow-origin': '*' },
    });
  });
  assert.equal((await page.goto(url.href)).status(), 200);
  await page.getByRole('button', { name: 'Try example', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#projectStatus').textContent.includes('Project opened'));
  await page.click('#promptPlus');
  await page.click('#openLibrary');
  await page.check('#libraryOnline');
  for (const entry of entries) {
    await page.fill('#librarySearch', entry.name);
    await page.click('#modelCards [data-model="' + entry.id + '"]');
  }
  await page.click('#insertModels');
  assert.deepEqual(external, []);
  const dialog = page.waitForEvent('dialog');
  const submit = page.click('#previewPrompt');
  const confirmation = await dialog;
  assert.match(confirmation.message(), /tevy\.dev/);
  assert.deepEqual(external, []);
  await confirmation.accept();
  await submit;
  await ready(page, '#applyPrompt', '#promptStatus');
  await page.click('#applyPrompt');
  assert.deepEqual(external, [['GET', coin.source]]);
  const path = await download(page, page.locator('#exportBtn'));
  const project = parseProject(await readFile(path, 'utf8'));
  assert.deepEqual(project.scenery.map(item => item.assetId), ids);
  const archive = await download(page, page.getByRole('button', { name: 'Export playable ZIP' }));
  assert.equal(execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim(), 'index.html');
  execFileSync('unzip', ['-tq', archive]);
  const html = execFileSync('unzip', ['-p', archive, 'index.html'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const payload = html.match(/<script type="application\/json" id="agcOfflineGame">([^<]+)<\/script>/);
  assert(payload, 'Missing playable project.');
  const files = readPlayableData(payload[1], MAX_PROJECT_BYTES);
  assert.deepEqual(parseProject(new TextDecoder().decode(files.project)).scenery, project.scenery);
  assert.deepEqual([...files.assets.keys()], ids);
  for (const entry of entries) assert.equal(digest(files.assets.get(entry.id)), entry.sha256);
  const pngHashes = bridgeImages(files.assets.get(bridge.id));
  await verifyTextures(page, pngHashes);
  assert.deepEqual(external, [['GET', coin.source]]);
  await page.context().close();

  const gamePath = resolve(directory, 'index.html');
  await writeFile(gamePath, html);
  const game = await openPage(true); // New context, no cache, no routes and no network.
  const requests = [];
  game.on('request', request => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  await game.goto(pathToFileURL(gamePath).href);
  await ready(game, '#offlineGamePlay', '#offlineGameStatus');
  assert.deepEqual(await game.locator('#objectList [data-scenery]').allTextContents(),
    entries.map((entry, index) => entry.name + ' ' + (index + 1)));
  await game.click('#offlineGamePlay');
  await game.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  await verifyTextures(game, pngHashes);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log('Verified the production ZIP offline. Both tevy models match the saved project and pinned files. Bridge PNGs and all three Gold Coin KTX2 textures decoded, the player reached solid ground, and the offline game made no HTTP requests.');
} finally {
  await browser.close();
}
