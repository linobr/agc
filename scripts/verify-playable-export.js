import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { roomFile } from '../tests/fixture.js';
import { assetById } from '../src/asset-catalog.mjs';
import { MAX_EMBEDDED_SCAN_BYTES, readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES, parseProject } from '../src/project.js';

const url = process.argv[2] || 'http://127.0.0.1:4189/agc/';
const lighthouse = assetById('lighthouse-small-v1');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const browser = await chromium.launch({
  executablePath: process.env.AGC_CHROMIUM_EXECUTABLE,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

// A standalone game must own the drop even where an overlay covers the canvas.
async function verifyDrop(page, selector) {
  const { name, mimeType, buffer } = roomFile();
  const before = page.url();
  const events = await page.locator(selector).evaluate((target, { name, mimeType, bytes }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(bytes)], name, { type: mimeType }));
    return ['dragenter', 'dragover', 'drop'].map(type => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer });
      target.dispatchEvent(event);
      return [type, event.defaultPrevented, document.querySelector('#dropOverlay').classList.contains('show')];
    });
  }, { name, mimeType, bytes: [...buffer] });
  assert.deepEqual(events, [['dragenter', true, false], ['dragover', true, false], ['drop', true, false]]);
  assert.equal(await page.locator('#loadingOverlay').isHidden(), true);
  assert.equal(await page.locator('#projectName').textContent(), 'Pine Island');
  assert.equal(page.url(), before);
}

async function verifyGame(gameURL, offline, { changeModeAfterWin = false, challenge = false, externalScan } = {}) {
  const player = await browser.newContext({ offline, viewport: { width: 1200, height: 800 } });
  const page = await player.newPage();
  const networking = [];
  const pageErrors = [];
  page.on('request', request => { if (/^https?:/i.test(request.url())) networking.push(request.url()); });
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener('securitypolicyviolation', event => {
      window.cspViolations.push(`${event.violatedDirective} blocked ${event.blockedURI}`);
    });
  });
  const response = await page.goto(gameURL);
  if (!offline) assert.match((await response.body()).subarray(0, 1024).toString(), /<meta\s+charset="utf-8"\s*\/?>/i);
  assert.deepEqual(await page.evaluate(() => window.cspViolations), []);
  assert.equal(await page.evaluate(() => document.characterSet), 'UTF-8');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const focus = id => page.waitForFunction(expected => document.activeElement?.id === expected, id);
  if (externalScan) {
    await page.locator('#offlineChoose').waitFor();
    assert.equal(await play.isVisible(), false);
    await page.setInputFiles('#offlineScan', externalScan);
  }
  await page.waitForFunction(() => !document.querySelector('#offlineGamePlay').disabled, null, { timeout: 15_000 });
  if (challenge) assert.deepEqual(await page.locator('#objectList [data-scenery]').allTextContents(), [lighthouse.name + ' 1']);
  assert.equal(await page.inputValue('#offlineMode'), challenge ? '45' : '0');
  await verifyDrop(page, '#offlineGameIntro');
  await play.click();
  if (challenge) assert.match(await page.innerText('#gameHudTime'), /s left/);
  assert.equal(await page.getByRole('button', { name: 'Back to Editor' }).count(), 0);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 0 / 1');
  await page.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  await verifyDrop(page, '#sceneCanvas');
  await page.locator('#gamePause').click();
  await focus('gameResume');
  const paused = await page.locator('#gameHudTime').textContent();
  await page.keyboard.press('w');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#gameHudTime').textContent(), paused);
  await page.locator('#gameResume').click();
  await focus('sceneCanvas');
  await page.keyboard.press('p');
  await page.locator('#pauseOptions').click();
  await focus('offlineMode');
  await page.locator('#offlineMode').selectOption('120');
  await play.click();
  await page.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  assert.match(await page.locator('#gameHudTime').textContent(), /s left/);
  assert.match(await page.locator('#gameMessage').textContent(), /Press W/);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => {
    const height = document.querySelector('#walkTelemetry').textContent.match(/^Player: [^,]+, ([^,]+), /)?.[1];
    return Number(height) > 0.35;
  });
  await page.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  await page.keyboard.down('w');
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 1 / 1');
  await page.keyboard.up('w');
  if (challenge) assert.match(await page.innerText('#gameCheckpoint'), /Checkpoint 1/);
  assert.match(await page.locator('#gameMessage').textContent(), /Press S/);
  await page.keyboard.down('s');
  await page.getByRole('dialog', { name: 'Game complete' }).waitFor();
  await page.keyboard.up('s');
  assert.match(await page.locator('#gameWinStats').textContent(), /Collectibles: 1 \/ 1/);
  await verifyDrop(page, '#gameWin');
  await focus('gameWinRestart');
  if (changeModeAfterWin) {
    await page.keyboard.press('Tab');
    await focus('gameOptions');
    await page.keyboard.press('Enter');
    await focus('offlineMode');
    await page.locator('#offlineMode').selectOption('0');
    await play.click();
    assert.match(await page.locator('#gameHudTime').textContent(), /^Time:/);
  } else {
    if (offline) await page.keyboard.press('Enter');
    else await page.getByRole('button', { name: 'Restart game' }).click();
    assert.match(await page.locator('#gameHudTime').textContent(), /s left/);
  }
  await focus('sceneCanvas');
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 0 / 1');
  assert.equal(await page.isVisible('#gameCheckpoint'), false);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(networking, offline ? [] : [gameURL]);
  assert.deepEqual(await page.evaluate(() => window.cspViolations), []);
  await player.close();
}

async function openEditor() {
  const editor = await browser.newPage();
  await editor.route('**/api/**', route => route.fulfill({ json: { available: false } }));
  assert.equal((await editor.goto(url)).status(), 200);
  return editor;
}

async function exportGame(editor, directory, separate = false) {
  const download = editor.waitForEvent('download');
  await editor.getByRole('button', { name: 'Export playable ZIP' }).click();
  const artifact = await download;
  assert.equal(artifact.suggestedFilename(), 'agc-playable.zip');
  await mkdir(directory, { recursive: true });
  const archive = resolve(directory, 'agc-playable.zip');
  await artifact.saveAs(archive);
  await editor.context().close();
  assert.equal(execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim(),
    separate ? 'index.html\nscan.glb' : 'index.html');
  execFileSync('unzip', ['-tq', archive]); // Checks the stored bytes against the ZIP CRC.
  const html = execFileSync('unzip', ['-p', archive, 'index.html'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  assert.match(html, /script-src 'sha256-[+\w/=]+' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=/i);
  assert.doesNotMatch(html, /<link\b[^>]*\bhref=/i);
  const payload = html.match(/<script type="application\/json" id="agcOfflineGame">([^<]+)<\/script>/);
  const files = readPlayableData(payload[1], MAX_PROJECT_BYTES);
  const project = parseProject(new TextDecoder().decode(files.project));
  assert.equal(project.version, 11);
  assert.equal(project.scenery[0].assetId, lighthouse.id);
  assert.deepEqual([...files.assets.keys()], [lighthouse.id]);
  assert.equal(digest(files.assets.get(lighthouse.id)), lighthouse.sha256);
  assert.equal(files.externalScan, separate ? 'scan.glb' : undefined);
  const externalScan = separate ? resolve(directory, 'scan.glb') : undefined;
  if (separate) execFileSync('unzip', ['-oq', archive, 'scan.glb', '-d', directory]);
  const artifactPath = resolve(directory, 'index.html');
  await writeFile(artifactPath, html);
  await verifyGame(pathToFileURL(artifactPath).toString(), true, { challenge: true, externalScan });
  return { html, project, scan: files.scan };
}

let host;
try {
  const editor = await openEditor();
  await editor.getByRole('button', { name: 'Try example' }).click();
  await editor.waitForFunction(() => document.querySelector('#projectStatus').textContent.includes('Project opened'));
  for (const text of ['Add a checkpoint', 'Make it a 45-second race', 'Add a lighthouse']) {
    await editor.fill('#gamePrompt', text);
    await editor.click('#previewPrompt');
    await editor.click('#applyPrompt');
  }
  const { html, project, scan } = await exportGame(editor, 'test-results/playable');

  // Reopen the same library project with a valid GLB just above the inline
  // limit. An extra, ignored GLB chunk leaves Pine Island's geometry intact.
  const large = Buffer.alloc(MAX_EMBEDDED_SCAN_BYTES + 4);
  large.set(scan);
  large.writeUInt32LE(large.length, 8);
  large.writeUInt32LE(large.length - scan.length - 8, scan.length);
  large.write('TEST', scan.length + 4);
  const source = project.objects.find(o => o.kind === 'model').source;
  Object.assign(source, { byteLength: large.length, sha256: digest(large) });
  const reopened = await openEditor();
  await reopened.setInputFiles('#projectInput', { name: 'island.agc', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)) });
  await reopened.locator('#chooseProjectScan').waitFor();
  await reopened.setInputFiles('#projectScanInput', { name: source.fileName, mimeType: 'model/gltf-binary', buffer: large });
  await reopened.waitForFunction(() => document.querySelector('#projectStatus').textContent.includes('Project opened'));
  await exportGame(reopened, 'test-results/playable/large', true);
  await verifyGame(new URL('play/example/', url).toString(), false, { changeModeAfterWin: true });

  host = createServer((request, response) => {
    if (request.url === '/index.html') {
      // A static host may omit the charset. The game must declare its own.
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
    } else response.writeHead(404).end();
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  await verifyGame(`http://127.0.0.1:${host.address().port}/index.html`, false, { challenge: true });
  console.log('Verified the library lighthouse offline with embedded and separate scans, then the production example and hosted ZIP. Checked integrity, timers, checkpoints, drag and drop, pause, modes, jumps, finish and restart.');
} finally {
  await browser.close();
  host?.close();
}
