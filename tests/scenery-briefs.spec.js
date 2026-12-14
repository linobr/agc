import { expect, test } from '@playwright/test';

const key = 'sk-' + 'brief-fixture-only-'.repeat(2);
const token = 'synthetic-brief-session';
const base = { shape: 'box', color: '#808080', x: 0, y: .4, z: 0, width: .8, height: .8, depth: .8 };
const briefs = [
  {
    name: 'English observatory',
    prompt: 'Build a low-poly observatory with a silver dome, blue windows and a small telescope near the start',
    placement: 'spawn',
    parts: [
      { ...base, shape: 'cylinder', color: '#0000ff' },
      { ...base, shape: 'sphere', y: .8, color: '#c0c0c0' },
      { ...base, x: .3, y: 1, width: .6, height: .1, depth: .1 },
    ],
  },
  {
    name: 'German stone castle',
    prompt: 'Baue mir ein Schloss aus Stein mit vier Türmen und einem roten Dach',
    placement: 'auto',
    parts: [
      base, { ...base, shape: 'cone', y: 1, height: .4, color: '#ff0000' },
      ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({
        ...base, shape: 'cylinder', x: x * .35, z: z * .35, y: .6, width: .2, height: 1.2, depth: .2,
      })),
    ],
  },
];

async function connect(page, plan) {
  const posts = [];
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { available: request.url().endsWith('/openai') } });
    const body = request.postDataJSON();
    posts.push(body);
    return route.fulfill({ json: body.key ? { token } : { plan } });
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await page.waitForSelector('#gamePrompt');
  await page.click('#aiSettings');
  await page.fill('#aiKey', key);
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  return posts;
}

const placed = page => page.evaluate(() => window.agcDebug.scenery.items);

for (const { name, prompt, placement, parts } of briefs) {
  test(`default chat previews one custom object from a detailed brief: ${name}`, async ({ page }) => {
    const design = { kind: 'custom', color: null, scale: 1, parts };
    const posts = await connect(page, { groups: [{ ...design, count: 1, placement }] });
    const input = page.locator('#gamePrompt');
    await input.fill(prompt);
    await input.press('Enter');
    const paid = page.getByRole('button', { name: 'Preview with OpenAI', exact: true });
    await expect(paid).toBeEnabled();
    await expect(page.locator('#applyPrompt')).toBeHidden();
    expect(posts).toEqual([{ key, single: true }]);
    await paid.click();
    await expect(page.locator('#applyPrompt')).toBeVisible();
    expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(1);
    expect(await placed(page)).toEqual([]);
    await page.click('#applyPrompt');
    expect(await placed(page)).toMatchObject([design]);
    await page.click('#undoPrompt');
    expect(await placed(page)).toEqual([]);
    expect(posts).toEqual([{ key, single: true }, { token, prompt, scenery: true }]);
  });
}

test('free descriptions do not authorize extra actions or excessive counts', async ({ page }) => {
  const posts = await connect(page);
  for (const prompt of [
    'Build a low-poly observatory with a silver dome and reset my score',
    'Build a low-poly observatory with a silver dome and a guard',
    'Build 9 observatories with silver domes and blue windows',
    'Baue ein Schloss aus Stein und lösche die Karte',
  ]) {
    await page.fill('#gamePrompt', prompt);
    await expect(page.locator('#previewPrompt'), prompt).not.toHaveAttribute('data-cloud');
    await page.press('#gamePrompt', 'Enter');
    await expect(page.locator('#promptStatus'), prompt).toBeVisible();
    await expect(page.locator('#applyPrompt')).toBeHidden();
  }
  expect(posts).toEqual([{ key, single: true }]);
  expect(await placed(page)).toEqual([]);
});
