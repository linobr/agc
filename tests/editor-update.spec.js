import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const site = 'https://linobr.github.io/agc/';
const script = readFileSync(new URL('../src/editor-update.js', import.meta.url), 'utf8');
const fixture = `<!doctype html><header class="topbar"></header>
  <div class="project-notice">Draft saved</div><textarea>Unsent idea</textarea>
  <script type="module" src="./assets/index-current.js"></script>`;

// Serve the production-shaped module and intercept every request in the test.
async function open(page, address = site) {
  await page.clock.install();
  await page.route('**/*', route => {
    if (route.request().url() === address)
      return route.fulfill({ contentType: 'text/html', body: fixture });
    if (route.request().url().endsWith('/assets/index-current.js'))
      return route.fulfill({ contentType: 'text/javascript', body: script + '\nwatchEditorUpdate();' });
    return route.abort();
  });
  await page.addInitScript(() => {
    window.checks = [];
    window.fetch = async (url, options) => {
      const { signal, ...rest } = options;
      checks.push({ url, ...rest });
      if (!window.version) throw new Error('Unavailable');
      return { ok: true, json: async () => ({ 'index.html': { isEntry: true, file: version } }) };
    };
  });
  await page.goto(address);
}

async function returnToTab(page, file, elapsed = 15 * 60 * 1000) {
  if (elapsed) await page.clock.fastForward(elapsed);
  return page.evaluate(file => {
    window.version = file;
    document.dispatchEvent(new Event('visibilitychange'));
    return checks;
  }, file);
}

test('a changed release preserves focus, draft status and text, and can be dismissed', async ({ page }) => {
  await open(page);
  const input = page.locator('textarea');
  await input.focus();
  const changed = 'assets/index-new.js';
  expect(await returnToTab(page, changed, 1000)).toEqual([]);
  expect(await returnToTab(page, changed)).toEqual([{
    url: '/agc/editor-version.json', cache: 'no-cache', mode: 'same-origin',
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  }]);
  await expect(page.getByRole('status')).toContainText('Save your project');
  await expect(input).toBeFocused();
  await expect(page.getByText('Draft saved')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  expect(await returnToTab(page, changed)).toHaveLength(1);
  await expect(page.locator('#editorUpdate')).toHaveCount(0);
  await expect(input).toHaveValue('Unsent idea');
});

test('missing, invalid and unchanged entries do not warn or cause repeated checks', async ({ page }) => {
  await open(page);
  expect(await returnToTab(page, null)).toHaveLength(1);
  expect(await returnToTab(page, 'assets/index-new.js', 500)).toHaveLength(1);
  expect(await returnToTab(page, 'https://other.example/index-new.js')).toHaveLength(2);
  expect(await returnToTab(page, 'assets/index-current.js')).toHaveLength(3);
  await expect(page.locator('#editorUpdate')).toHaveCount(0);
});

test('AGC Local skips release checks entirely', async ({ page }) => {
  await open(page, 'http://127.0.0.1:41683/agc/');
  expect(await returnToTab(page, 'assets/index-new.js')).toEqual([]);
});
