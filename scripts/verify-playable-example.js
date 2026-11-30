import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.argv[2] || 'http://127.0.0.1:4189/agc/';
const examples = [
  { name: 'production-game.agc', mimeType: 'application/json', button: '#openProjectBtn' },
  { name: 'generated-scan.glb', mimeType: 'model/gltf-binary', button: '#chooseProjectScan' },
];
const browser = await chromium.launch({
  executablePath: process.env.AGC_CHROMIUM_EXECUTABLE || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const app = await page.goto(url);
  assert.equal(app.status(), 200);
  assert.equal(await page.evaluate(() => typeof window.agcDebug), 'undefined');

  for (const { name, mimeType, button } of examples) {
    const response = await page.request.get(new URL(`examples/${name}`, app.url()).href);
    assert.equal(response.status(), 200, `Example download failed: ${name}`);
    const buffer = await response.body();
    const source = await readFile(new URL(`../public/examples/${name}`, import.meta.url));
    assert.ok(buffer.equals(source), `Download differs from the committed file: ${name}`);
    const fileChooser = page.waitForEvent('filechooser');
    await page.locator(button).click();
    await (await fileChooser).setFiles({ name, mimeType, buffer });
    const status = name.endsWith('.agc') ? 'Choose original GLB' : 'Project opened';
    await page.getByText(new RegExp(status)).first().waitFor();
  }

  await page.locator('#gameBtn').click();
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 0 / 1');
  await page.keyboard.down('w');
  await page.waitForFunction(() => document.querySelector('#gameHudCount').textContent === 'Collectibles: 1 / 1');
  await page.keyboard.up('w');
  await page.keyboard.down('s');
  const win = page.getByRole('dialog', { name: 'Game complete' });
  await win.getByRole('heading', { name: 'Game complete!' }).waitFor();
  await page.keyboard.up('s');
  assert.match(await win.locator('#gameWinStats').textContent(), /Collectibles: 1 \/ 1/);
  assert.deepEqual(pageErrors, []);
  console.log(`Example downloads matched the repository. Chromium ${browser.version()} reached Game complete! with 1/1 collectibles.`);
} finally {
  await browser.close();
}
