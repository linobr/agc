import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const url = process.argv[2] || 'http://127.0.0.1:4189/agc/';
const dropBytes = Array.from(await readFile(new URL('../public/examples/generated-scan.glb', import.meta.url)));
const browser = await chromium.launch({
  executablePath: process.env.AGC_CHROMIUM_EXECUTABLE,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});
async function verifyGame(gameURL, offline) {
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
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 15_000 });
  await page.locator('#sceneCanvas:focus').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Back to Editor' }).count(), 0);
  const drop = await page.evaluate(bytes => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(bytes)], 'drop-test.glb', { type: 'model/gltf-binary' }));
    const viewport = document.querySelector('#viewport');
    const dispatch = type => viewport.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    dispatch('dragenter');
    const importPromptVisible = document.querySelector('#dropOverlay').classList.contains('show');
    const browserDropCancelled = !dispatch('drop');
    const loadingHidden = document.querySelector('#loadingOverlay').hidden;
    return { importPromptVisible, browserDropCancelled, loadingHidden };
  }, dropBytes);
  assert.deepEqual(drop, { importPromptVisible: false, browserDropCancelled: true, loadingHidden: true });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 0 / 1');
  await page.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => {
    const height = document.querySelector('#walkTelemetry').textContent.match(/^Player: [^,]+, ([^,]+), /)?.[1];
    return Number(height) > 0.35;
  });
  await page.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  await page.keyboard.down('w');
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 1 / 1');
  await page.keyboard.up('w');
  await page.keyboard.down('s');
  await page.getByRole('dialog', { name: 'Game complete' }).waitFor();
  await page.keyboard.up('s');
  assert.match(await page.locator('#gameWinStats').textContent(), /Collectibles: 1 \/ 1/);
  await page.locator('#gameWinRestart:focus').waitFor();
  await page.keyboard.press('Enter');
  await page.locator('#sceneCanvas:focus').waitFor();
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 0 / 1');
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(networking, offline ? [] : [gameURL]);
  assert.deepEqual(await page.evaluate(() => window.cspViolations), []);
  await player.close();
}

let host;
try {
  const editor = await browser.newPage();
  assert.equal((await editor.goto(url)).status(), 200);
  await editor.getByRole('button', { name: 'Try example' }).click();
  await editor.waitForFunction(() => document.querySelector('#projectStatus').textContent.includes('Project opened'));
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
  await verifyGame(pathToFileURL(artifactPath).toString(), true);
  await verifyGame(new URL('play/example/', url).toString(), false);

  host = createServer((request, response) => {
    if (request.url === '/index.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    } else response.writeHead(404).end();
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  await verifyGame(`http://127.0.0.1:${host.address().port}/index.html`, false);
  console.log('ZIP integrity verified. Jump, finish and restart passed offline from disk, from a standalone hosted ZIP and at the production example URL.');
} finally {
  await browser.close();
  host?.close();
}
