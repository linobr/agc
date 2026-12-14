import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseProject } from '../src/project.js';
import { scanFile } from './fixture.js';

const english = 'add an island connectet with a bridge';
const german = 'füge die schwebende insel neben die jetzige und setzte die brücke so auf die beiden sinseln das jedes ende der brücke eine insel berührt';
const freeForm = "I'd love to explore another island. Could you link it to mine with a bridge?";
const dummy = { reply: 'Would you like me to add these as decorations?', groups: [], commands: [] };
const suggest = kind => ({ reply: 'Check both ends of the proposed bridge.', groups: [], commands: ['Build walkable ' + kind + ' auto'] });

async function setup(page, plans = null) {
  const log = [];
  page.on('pageerror', e => log.push(e.message));
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: !!plans && req.url().endsWith('/openai') } });
    const body = req.postDataJSON();
    if (body.key && plans) return route.fulfill({ json: { token: 'test-construction' } });
    log.push(body.prompt || req.url());
    return route.fulfill({ json: { plan: plans?.shift() } });
  });
  await page.goto('./');
  if (plans) {
    await page.click('#aiSetup');
    await page.fill('#aiKey', 'sk-' + 'local-simulation-'.repeat(3));
    await page.click('#aiEnable');
    await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  }
  return log;
}
async function example(page) {
  await page.click('#tryIslandBtn');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
}
async function talk(page) {
  await page.click('#promptPlus');
  await page.click('#talkMode');
}
async function ask(page, text) {
  await page.fill('#gamePrompt', text);
  await page.press('#gamePrompt', 'Enter');
}
async function save(page) {
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  return parseProject(await readFile(await (await download).path(), 'utf8'));
}
async function walk(page, key, target) {
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(({ key, target }) => {
      const p = window.agcDebug.walk.player;
      return p?.grounded && (key === 's' ? p.position.z >= target : p.position.z <= target);
    }, { key, target }, { timeout: 25000 });
  } finally { await page.keyboard.up(key); }
  expect(await page.evaluate(() => window.agcDebug.walk.player.respawnVersion)).toBe(1);
}

test('a free connection is previewed, saved, walked both ways, undone, redone and reopened', async ({ page }) => {
  const log = await setup(page);
  await example(page);
  const original = await save(page);
  await ask(page, english);
  await expect(page.locator('#promptStatus')).toContainText(/bridge to a new island/i);
  await expect(page.locator('#objectCount')).toHaveText('1');
  expect((await save(page)).objects).toEqual(original.objects);
  await page.click('#cancelPrompt');
  await expect(page.locator('#objectCount')).toHaveText('1');
  await ask(page, english);
  await page.click('#applyPrompt');
  const built = await save(page);
  const names = built.objects.map(o => o.name);
  expect(names).toEqual(expect.arrayContaining(['Pine Island', 'Bridge deck', 'Island meadow']));
  expect(built.gameplay).toEqual(original.gameplay);
  expect(built.walk).toEqual(original.walk);
  expect(built.scenery).toEqual(original.scenery);
  await page.click('#walkBtn');
  await walk(page, 's', 14);
  await walk(page, 'w', 3.4);
  await page.keyboard.press('Escape');
  await page.click('#undoPrompt');
  expect((await save(page)).objects).toEqual(original.objects);
  await page.click('#redoPrompt');
  expect((await save(page)).objects).toEqual(built.objects);
  await page.reload();
  await page.setInputFiles('#projectInput', { name: 'walk.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(built)) });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', 'public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await page.click('#gameBtn');
  await walk(page, 's', 14);
  await expect(page.locator('#gameHudCount')).toContainText('0 / 1');
  expect(log).toEqual([]);
});

test('German placement keeps an existing box, scenery and gameplay, even with chat enabled', async ({ page }) => {
  const log = await setup(page, []);
  await example(page);
  await page.click('#addBoxBtn');
  await talk(page);
  await ask(page, 'Add a house');
  await page.click('#applyPrompt');
  const before = await save(page);
  expect(before.objects).toHaveLength(2);
  expect(before.scenery).toHaveLength(1);
  await ask(page, german);
  await expect(page.locator('#promptStatus')).toContainText('bridge to a new island');
  await page.click('#applyPrompt');
  const after = await save(page);
  expect(after.objects.slice(0, 2)).toEqual(before.objects);
  expect(after.scenery).toEqual(before.scenery);
  expect(after.gameplay).toEqual(before.gameplay);
  expect(after.objects.map(o => o.name)).toContain('Island meadow');
  await page.click('#undoPrompt');
  expect((await save(page)).objects).toEqual(before.objects);
  await page.click('#undoPrompt');
  await expect(page.locator('#objectCount')).toHaveText('2');
  expect(log).toEqual([]);
});

test('AI cannot substitute one prop, drop the landing or turn an unrelated request into a build', async ({ page }) => {
  const partial = { ...dummy, groups: [{ kind: 'tree', color: null, placement: 'auto', count: 1, scale: 1, parts: [] }] };
  const log = await setup(page, [partial, suggest('bridge'), suggest('island'), dummy, suggest('island'), { ...dummy, reply: 'I cannot build paths.' }]);
  await example(page);
  await talk(page);
  await page.uncheck('#libraryFirst');
  for (const [index, text] of [freeForm, freeForm, 'Give me some ideas for a treasure hunt'].entries()) {
    await page.fill('#gamePrompt', text);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText(/did not (?:include|match)/);
    await expect(page.locator('#applyPrompt')).toBeHidden();
    await expect(page.locator('#objectCount')).toHaveText('1');
    expect(log).toHaveLength(index + 1);
  }
  await page.fill('#gamePrompt', freeForm);
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText(dummy.reply);
  await page.fill('#gamePrompt', 'ja führe aus');
  await expect(page.locator('#includeContext')).toBeChecked();
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('bridge to a new island');
  await page.click('#applyPrompt');
  expect(log).toHaveLength(4); // Confirmation can use the full local draft.
  expect((await save(page)).objects.map(o => o.name)).toContain('Island meadow');
  await page.click('#undoPrompt');
  for (const prefix of ['Build a', 'Local alternative']) {
    await page.fill('#gamePrompt', freeForm);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText(prefix);
    await expect(page.locator('#promptStatus')).toContainText('bridge to a new island');
    await page.click('#cancelPrompt');
  }
  expect(log).toHaveLength(6);
});

test('no gap means no false crossing and the next local chat action still works', async ({ page }) => {
  const log = await setup(page);
  await page.setInputFiles('#fileInput', scanFile([-9,0,-9, -9,0,9, 9,0,9, 9,0,-9], [0,1,2,0,2,3]));
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await talk(page);
  await ask(page, 'Connect the two islands with a bridge');
  await expect(page.locator('#promptStatus')).toContainText('No clear crossing');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await expect(page.locator('#objectCount')).toHaveText('1');
  await ask(page, 'Add a lighthouse and make the spinner launch me up');
  await expect(page.locator('#launchTip')).toBeVisible();
  await expect(page.locator('#applyPrompt')).toBeDisabled();
  await page.click('#cancelPrompt');
  await ask(page, 'Build a walkable platform on the left');
  await expect(page.locator('#promptStatus')).toContainText('bridge to a new platform');
  await page.click('#applyPrompt');
  const platform = (await save(page)).objects.find(o => o.name === 'Platform');
  expect(platform.transform.position[0]).toBeLessThan(-9);
  expect(log).toEqual([]);
});

test('ordinary game tools also work from AI chat without an account or a network request', async ({ page }) => {
  const log = await setup(page);
  await example(page);
  await talk(page);
  for (const text of ['Add a guard', 'Switch to moonlight', 'Add a checkpoint']) {
    await ask(page, text);
    await expect(page.locator('#applyPrompt')).toBeVisible();
    await page.click('#applyPrompt');
  }
  const project = await save(page);
  expect(project.presentation.lighting).toBe('moonlight');
  expect(project.gameplay.map(o => o.type)).toEqual(expect.arrayContaining(['enemy', 'checkpoint']));
  expect(log).toEqual([]);
});

test('mixed chat changes apply and undo together, even with a provider connected', async ({ page }) => {
  const log = await setup(page, []);
  await example(page);
  await talk(page);
  const before = await save(page);
  await ask(page, 'Make it night, add a guard and build a lighthouse');
  await expect(page.locator('#promptStatus')).toContainText('Local preview');
  await page.click('#applyPrompt');
  const after = await save(page);
  expect(after.presentation.lighting).toBe('moonlight');
  expect(after.scenery).toMatchObject([{ kind: 'asset', assetId: 'lighthouse-small-v1' }]);
  expect(after.gameplay).toContainEqual(expect.objectContaining({ type: 'enemy', behavior: 'guard' }));
  await page.click('#undoPrompt');
  const undo = await save(page);
  expect(undo.gameplay).toEqual(before.gameplay);
  expect(undo.scenery).toEqual(before.scenery);
  expect(undo.presentation).toEqual(before.presentation);
  expect(log).toEqual([]);
});
