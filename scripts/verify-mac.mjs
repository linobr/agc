// Verify the ZIP, native launcher, bundled Node and server lifecycle. No GUI,
// real secrets, OpenAI calls or changes to system security settings.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const release = process.argv[2] === '--release';
if (process.argv.length !== (release ? 3 : 2)) throw Error('Usage: node scripts/verify-mac.mjs [--release]');
const zip = release ? 'agc-local-mac.zip' : 'agc-local-mac-dev.zip';
const archive = fileURLToPath(new URL('../build/mac/' + zip, import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'AGC Mac test ä '));
const app = join(home, 'AGC Local.app');
const launcher = join(app, 'Contents/MacOS/AGC Local');
const runtime = join(app, 'Contents/Helpers/node');
const env = { HOME: home, PATH: '/usr/bin:/bin' };
const arch = process.env.AGC_TEST_ARCH || (process.arch === 'arm64' ? 'arm64' : 'x86_64');
assert(['arm64', 'x86_64'].includes(arch));
const active = new Set();

async function start() {
  // A shell startup file or inherited Node settings must not affect the server.
  const child = spawn('/usr/bin/arch', ['-' + arch, launcher, '--verify'], {
    cwd: home, env: { ...env, NODE_OPTIONS: '--invalid-for-agc' }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  active.add(child);
  const lines = createInterface({ input: child.stdout });
  const [url] = await Promise.race([
    once(lines, 'line', { signal: AbortSignal.timeout(60000) }),
    once(child, 'exit').then(([code]) => { throw Error('Launcher stopped before publishing an address: ' + code); }),
  ]);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/agc\/$/);
  const request = (path, headers = {}) => fetch(url + path, { headers, signal: AbortSignal.timeout(5000) });
  const page = await request('');
  assert.equal(page.status, 200);
  assert.equal(await page.text(), readFileSync(join(app, 'Contents/Resources/agc/index.html'), 'utf8'));
  assert.equal((await request('examples/pine-island.glb')).status, 200);
  assert.equal((await request('api/openai', { Origin: 'https://example.com' })).status, 403);
  assert.deepEqual(await (await request('api/openai', { 'Sec-Fetch-Site': 'same-origin' })).json(), { available: true });
  assert.equal((await request('../mac-server.mjs')).status, 404);
  return { child, url, port: Number(new URL(url).port) };
}

// Run the real packaged editor against the app's socket in a clean browser.
// Forbid all network traffic outside this launch, including API POSTs.
async function verifyEditor(url, software = false) {
  const { webkit, chromium } = await import('playwright');
  const engine = software ? 'Chromium (SwiftShader)' : 'WebKit';
  const browser = software ? await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  }) : await webkit.launch();
  try {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => {
      errors.push(error.message);
      console.error(engine, error.message);
    });
    await page.route('**/*', route => {
      const req = route.request();
      if (req.method() === 'GET' && req.url().startsWith(url)) return route.continue();
      errors.push('Unexpected browser request');
      return route.abort();
    });
    await page.goto(url);
    // A page can still display its static controls when the renderer failed
    // before binding the click handlers. Never treat a timeout as a GPU issue.
    const bound = await page.evaluate(() => typeof document.getElementById('promptExample').onclick === 'function');
    if (!bound) {
      // A virtual GPU can advertise WebGL2 while returning a null shader
      // precision format. Confirm the precise failure on an independent canvas.
      const status = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2', {
          antialias: true, alpha: true, powerPreference: 'high-performance',
        });
        if (!gl) return 'no-context';
        if (!gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT)) return 'no-vertex-precision';
        return 'ready';
      });
      console.log(engine + ' · WebGL2 probe: ' + status);
      const confirmed = errors.length === 1 && (
        (status === 'no-context' && errors[0] === 'Error creating WebGL context.') ||
        (status === 'no-vertex-precision' && errors[0].includes('getShaderPrecisionFormat') &&
          errors[0].includes('VERTEX_SHADER') && errors[0].includes('HIGH_FLOAT'))
      );
      if (!software && process.env.AGC_INTEL_VM === '1' && arch === 'x86_64' && confirmed) {
        console.warn('::warning::Intel VM WebKit renderer unavailable (' + status + '). Testing the entire editor with Chromium software rendering.');
        return verifyEditor(url, true);
      }
      throw Error(engine + ' failed to initialize the editor: ' + errors.join(' / '));
    }
    assert.deepEqual(errors, []);
    await page.fill('#firstIdea', 'Make a game with two gems.');
    await page.click('#promptExample');
    try {
      await page.waitForSelector('#gamePrompt', { timeout: 60000 });
    } catch (error) {
      console.error(engine, await page.innerText('#projectStatus'), errors);
      throw error;
    }
    assert.equal(await page.inputValue('#gamePrompt'), 'Make a game with two gems.');
    await page.click('#previewPrompt');
    await page.click('#applyPrompt');
    await page.click('#gameBtn');
    await page.waitForSelector('#gameHud');
    assert.match(await page.innerText('#gameHudCount'), /0 \/ 2/);
    await page.click('#gameExit');
    await page.click('#aiSettings');
    await page.waitForSelector('#aiKey:enabled');
    assert.equal(await page.inputValue('#aiKey'), '');
    await page.click('#aiLater');
    await page.waitForSelector('#gamePrompt:focus');
    assert.deepEqual(errors, []);
    console.log('Packaged ' + engine + ' editor passed · fresh profile · prompt, example, game and AI setup · no external requests');
  } finally {
    await browser.close();
  }
}

function listening(port) {
  return new Promise(resolve => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

async function stop({ child, port }, abrupt = false) {
  const done = once(child, 'exit', { signal: AbortSignal.timeout(8000) });
  if (abrupt) child.kill('SIGKILL');
  else child.stdin.end();
  const [code, signal] = await done;
  active.delete(child);
  if (abrupt) assert.equal(signal, 'SIGKILL');
  else assert.equal(code, 0);
  for (let i = 0; i < 50 && await listening(port); i++) await delay(50);
  assert.equal(await listening(port), false, 'Server outlived its launcher');
}

try {
  execFileSync('/usr/bin/ditto', ['-x', '-k', archive, home]);
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--all-architectures', app]);
  if (release) {
    execFileSync('/usr/bin/xcrun', ['stapler', 'validate', app]);
    execFileSync('/usr/sbin/spctl', ['--assess', '--type', 'execute', app]);
  }
  for (const binary of [launcher, runtime]) {
    // Some lipo versions parse a second architecture as an extra input file.
    for (const target of ['arm64', 'x86_64']) {
      execFileSync('/usr/bin/lipo', [binary, '-verify_arch', target]);
    }
    const linked = execFileSync('/usr/bin/otool', ['-arch', 'all', '-L', binary], { encoding: 'utf8' });
    assert.doesNotMatch(linked, /\t\/(?:opt|usr\/local|Users)\//);
  }
  const first = await start();
  if (process.env.AGC_REQUIRE_DEFAULT_PORT === '1') assert.equal(first.port, 41683);
  if (process.env.AGC_TEST_WEBKIT === '1') await verifyEditor(first.url);
  // Exercise V8 and Node's WebAssembly-based fetch under the signed runtime.
  const probe = "fetch(process.argv[1]).then(r => process.exit(r.ok ? 0 : 1))";
  execFileSync('/usr/bin/arch', ['-' + arch, runtime, '-e', probe, first.url], { env, cwd: home, timeout: 60000 });
  const second = await start();
  assert.notEqual(second.port, first.port);
  assert.notEqual(second.port, 41683);
  await stop(second, true);
  assert(await listening(first.port));
  await stop(first);
  const restarted = await start();
  if (first.port === 41683) assert.equal(restarted.port, 41683);
  await stop(restarted);
  console.log('Mac ZIP passed · ' + arch + ' · ' + (first.port === 41683 ? 'standard + fallback ports' : 'fallback port (standard already busy)') +
    ' · isolated HOME · no installed Node · quit, crash and relaunch');
} finally {
  for (const child of active) child.kill('SIGKILL');
  rmSync(home, { recursive: true, force: true });
}
