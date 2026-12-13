import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { roomFile } from '../tests/fixture.js';

const url = process.argv[2] || 'http://127.0.0.1:4189/agc/';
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

async function verifyGame(gameURL, offline, { changeModeAfterWin = false, challenge = false } = {}) {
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
  await page.goto(gameURL);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const focus = id => page.waitForFunction(expected => document.activeElement?.id === expected, id);
  await page.waitForFunction(() => !document.querySelector('#offlineGamePlay').disabled, null, { timeout: 15_000 });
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

let host;
try {
  const editor = await browser.newPage();
  await editor.route('**/api/game-prompt', route => route.fulfill({ json: { available: false } }));
  assert.equal((await editor.goto(url)).status(), 200);
  await editor.getByRole('button', { name: 'Try example' }).click();
  await editor.waitForFunction(() => document.querySelector('#projectStatus').textContent.includes('Project opened'));
  for (const text of ['Add a checkpoint', 'Make it a 45-second race']) {
    await editor.fill('#gamePrompt', text);
    await editor.click('#previewPrompt');
    await editor.click('#applyPrompt');
  }
  const download = editor.waitForEvent('download');
  await editor.getByRole('button', { name: 'Export playable ZIP' }).click();
  const artifact = await download;
  assert.equal(artifact.suggestedFilename(), 'agc-playable.zip');
  await mkdir('test-results/playable', { recursive: true });
  const archive = resolve('test-results/playable/agc-playable.zip');
  await artifact.saveAs(archive);
  await editor.context().close();
  assert.equal(execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim(), 'index.html');
  execFileSync('unzip', ['-tq', archive]); // Checks the stored bytes against the ZIP CRC.
  const html = execFileSync('unzip', ['-p', archive, 'index.html'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  assert.match(html, /script-src 'sha256-[+\w/=]+' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=/i);
  assert.doesNotMatch(html, /<link\b[^>]*\bhref=/i);
  const artifactPath = resolve('test-results/playable/index.html');
  await writeFile(artifactPath, html);
  await verifyGame(pathToFileURL(artifactPath).toString(), true, { challenge: true });
  await verifyGame(new URL('play/example/', url).toString(), false, { changeModeAfterWin: true });

  host = createServer((request, response) => {
    if (request.url === '/index.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    } else response.writeHead(404).end();
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  await verifyGame(`http://127.0.0.1:${host.address().port}/index.html`, false, { challenge: true });
  console.log('ZIP integrity, timed defaults, checkpoints, drop handling, pause, mode switching, jump, finish and restart verified across disk, hosted ZIP and production example.');
} finally {
  await browser.close();
  host?.close();
}
