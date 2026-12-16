import { expect, test } from '@playwright/test';
import { roomFile } from './fixture.js';

const floor = {
  name: 'floor.obj', mimeType: 'text/plain',
  buffer: Buffer.from('v -4 0 -4\nv -4 0 4\nv 4 0 4\nv 4 0 -4\nf 1 2 3 4\n'),
};

test('the mesh converter loads only for other formats and a failed worker keeps the current GLB', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const converter = /\/model-import\.worker(?:-[\w-]+)?\.js/;
  let count = 0;
  await page.route(converter, route => {
    count++;
    return count === 1 ? route.abort() : route.continue();
  });
  await page.goto('./');
  await page.setInputFiles('#fileInput', roomFile());
  await expect(page.locator('#selectionLabel')).toHaveText('generated-scan');
  expect(count).toBe(0);

  await page.setInputFiles('#fileInput', floor);
  await expect(page.locator('#projectStatus')).toContainText('Could not start the local model converter');
  await expect(page.locator('#selectionLabel')).toHaveText('generated-scan');
  await expect(page.locator('#loadingOverlay')).toBeHidden();

  await page.setInputFiles('#fileInput', floor);
  await expect(page.locator('#projectStatus')).toContainText('Converted locally');
  await expect(page.locator('#selectionLabel')).toHaveText(floor.name);
  expect(count).toBe(2);
  expect(errors).toEqual([]);
});
