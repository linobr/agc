// Run from the repository root after npm run build. Only the portable ZIP,
// Node on PATH and a clean browser profile participate in the launch.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

async function verifyEditor(url) {
  const channel = process.env.AGC_TEST_CHROMIUM === '1' ? undefined : 'msedge';
  const browser = await chromium.launch({
    channel,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const request = route.request();
      if (request.method() === 'GET' && request.url().startsWith(url)) return route.continue();
      errors.push('Unexpected request outside the local GET checks.');
      return route.abort();
    });
    await page.goto(url);
    assert.deepEqual(errors, []);
    // Exercise a bound handler and the renderer, not just the HTML shell.
    await page.click('#tryIslandBtn');
    await page.waitForSelector('#gamePrompt', { timeout: 60000 });
    await page.click('#aiSettings');
    await page.waitForSelector('#aiKey:enabled');
    assert.equal(await page.inputValue('#aiKey'), '');
    assert.deepEqual(errors, []);
    console.log((channel || 'Chromium') + ' passed the bundled example and AI setup checks.');
  } finally {
    await browser.close();
  }
}

async function verifyServer(url, folder) {
  const request = (path, headers) => fetch(url + path, { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
  const page = await request('');
  assert.equal(page.status, 200);
  assert.equal(await page.text(), readFileSync(join(folder, 'agc', 'index.html'), 'utf8'));
  assert.equal((await request('api/openai', { Origin: 'https://example.com' })).status, 403);
  const status = await request('api/openai', { 'Sec-Fetch-Site': 'same-origin' });
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { available: true });
  await verifyEditor(url);
}

function checkStopped(url) {
  return new Promise((resolve, reject) => {
    const socket = connect(Number(new URL(url).port), '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error('AGC Local is still listening after closing the starter.'));
    });
    socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
  });
}

if (process.platform !== 'win32') throw new Error('Run this check on Windows with Node.js 22+.');
const system = join(process.env.SystemRoot, 'System32');
const home = mkdtempSync(join(tmpdir(), 'AGC Windows test '));
const app = join(home, 'AGC Local');
const archive = fileURLToPath(new URL('../dist/agc-local.zip', import.meta.url));
let child, url;
try {
  // Pass paths as values so spaces and PowerShell metacharacters stay literal.
  execFileSync(join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
    '-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
      '[System.IO.Compression.ZipFile]::ExtractToDirectory($env:AGC_ARCHIVE, $env:AGC_TARGET)',
  ], { env: { ...process.env, AGC_ARCHIVE: archive, AGC_TARGET: app }, windowsHide: true });

  // Start outside the app directory. /s strips the outer quotes, leaving
  // the actual batch path quoted. Do not open a second desktop browser.
  child = spawn(join(system, 'cmd.exe'), ['/d', '/s', '/c', '""AGC Local\\Start AGC.cmd""'], {
    cwd: home, windowsVerbatimArguments: true, windowsHide: true,
    env: { ...process.env, AGC_NO_BROWSER: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout });
  const [first] = await Promise.race([
    once(lines, 'line', { signal: AbortSignal.timeout(60000) }),
    once(child, 'exit').then(([code]) => { throw new Error('Windows starter exited early: ' + code); }),
  ]);
  const match = first.match(/^Open (http:\/\/127\.0\.0\.1:\d+\/agc\/) in your browser\./);
  assert(match, 'Unexpected Windows starter output: ' + first);
  url = match[1];
  if (process.env.AGC_REQUIRE_DEFAULT_PORT === '1') assert.equal(new URL(url).port, '41683');
  await verifyServer(url, app);
} finally {
  try {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      // The cmd.exe wrapper owns a node.exe child. Stop only this process tree.
      const closed = once(child, 'close', { signal: AbortSignal.timeout(15000) });
      execFileSync(join(system, 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      await closed;
    }
    if (url) await checkStopped(url);
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}
console.log('Windows ZIP passed. Start AGC.cmd, local API, editor and shutdown verified.');
