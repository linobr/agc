// End-to-end smoke for the built editor. Uses only the bundled Pine Island.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const url = process.argv[2] || 'http://127.0.0.1:4189/agc/';
const requireModel = process.argv.includes('--require-model');
if (!['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname)) throw new Error('Use a local preview.');
const out = resolve('test-results/prompt-game');
await mkdir(out, { recursive:true });
const browser = await chromium.launch({
  executablePath: process.env.AGC_CHROMIUM_EXECUTABLE,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'],
});
try {
  const editor = await browser.newPage({ viewport:{ width:1440, height:900 } });
  const errors = [], posts = [], requests = [];
  editor.on('pageerror', error => errors.push(error.message));
  editor.on('request', request => {
    if (request.method() === 'POST') posts.push(request.postDataJSON());
  });
  if (!requireModel) {
    await editor.route('**/api/game-prompt', route => route.fulfill({ json:{ available:false } }));
  }
  await editor.goto(url);
  await editor.locator('#tryIslandBtn').click();
  await editor.locator('#gamePrompt').waitFor();
  const prompt = 'Erstelle ein Spiel mit drei Kristallen und einem patrouillierenden Gegner.';
  await editor.locator('#gamePrompt').fill(prompt);
  await editor.locator('#previewPrompt').click();
  await editor.locator('#applyPrompt').waitFor({ timeout:46000 });
  const summary = await editor.locator('#promptStatus').innerText();
  assert.match(summary, /Replace all 2 gameplay objects .*3 gems .*Add 1 enemy to patrol/);
  assert.match(summary, requireModel ? /^On-device AI/ : /^Command/);
  assert.deepEqual(posts, requireModel ? [{ prompt }] : []);
  assert.equal(await editor.locator('#gameCount').textContent(), '2/100');
  await editor.screenshot({ path:resolve(out,'preview.png') });
  await editor.locator('#applyPrompt').click();
  assert.equal(await editor.locator('#gameCount').textContent(), '5/100');

  async function download(button, name) {
    const exported = editor.waitForEvent('download');
    await editor.locator(button).click();
    await (await exported).saveAs(resolve(out,name));
  }
  await download('#exportBtn','scene.agc');
  const project = JSON.parse(await readFile(resolve(out,'scene.agc'),'utf8'));
  assert.equal(project.version, 6);
  assert.equal(project.gameplay.at(-1).behavior, 'patrol');
  assert.equal(project.route.length, 7);
  assert.equal(JSON.stringify(project).includes(prompt), false);
  await download('#exportPlayableBtn','pine-island.zip');
  await editor.close();

  const archive = resolve(out,'pine-island.zip');
  execFileSync('unzip',['-tq',archive]);
  const html = execFileSync('unzip',['-p',archive,'index.html'],{ maxBuffer:4*1024*1024 });
  await writeFile(resolve(out,'index.html'),html);
  const game = await browser.newPage({ offline:true, viewport:{ width:1440, height:900 } });
  game.on('pageerror', error => errors.push(error.message));
  game.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  await game.goto(pathToFileURL(resolve(out,'index.html')).href);
  await game.locator('#offlineGamePlay').click();
  await game.waitForFunction(() => document.querySelector('#walkTelemetry').textContent.includes('grounded'));
  await game.screenshot({ path:resolve(out,'playing.png') });
  assert.match(await game.locator('#gameMessage').textContent(), /Press W.*gem 1 of 3/);
  await game.keyboard.down('w');
  await game.locator('#gameMessage').filter({ hasText:'Press S' }).waitFor();
  await game.keyboard.up('w');
  await game.keyboard.down('s');
  await game.locator('#gameWin').waitFor();
  await game.keyboard.up('s');
  assert.match(await game.locator('#gameWinStats').textContent(), /Collectibles: 3 \/ 3/);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(summary + ' Verified v6, ZIP integrity, offline win 3/3 and no HTTP requests during play.');
} finally {
  await browser.close();
}
