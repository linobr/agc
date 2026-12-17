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

test('an unsized island grows to fit all requested models while keeping its path', async ({ page }) => {
  const log = await setup(page);
  await example(page);
  await talk(page);
  await ask(page, 'Create a second island with a lighthouse and two palm trees, then connect it back to my map with a bridge. Use moonlight.');
  await expect(page.locator('#promptStatus')).toContainText('12 × 12 m');
  await page.click('#applyPrompt');
  const built = await save(page);
  expect(built.scenery).toHaveLength(3);
  expect(built.editor.bridgePath.length).toBeGreaterThan(1);
  expect(built.objects.find(o => o.name === 'Island meadow').transform.scale[0]).toBe(12);
  expect(log).toEqual([]);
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

const withTree = 'Add an island connected with a bridge. AND also a tree';

test('a connected island, a library model and lighting are one reversible local action', async ({ page }) => {
  const log = await setup(page, []);
  await example(page);
  await talk(page);
  const before = await save(page);
  await ask(page, 'Make it night, ' + withTree);
  await expect(page.locator('#promptStatus')).toContainText('on the new island');
  await page.click('#applyPrompt');
  const after = await save(page);
  expect(after.presentation.lighting).toBe('moonlight');
  expect(after.gameplay).toEqual(before.gameplay);
  expect(after.editor.bridgePath).toHaveLength(2);
  expect(after.objects.filter(o => o.name === 'Trunk')).toHaveLength(0);
  const meadow = after.objects.find(o => o.name === 'Island meadow').transform;
  expect(after.scenery).toMatchObject([{ kind: 'asset', assetId: 'kenney-nature-kit-tree-default-v1' }]);
  const [x, y, z] = after.scenery[0].position;
  expect(y).toBeCloseTo(meadow.position[1] + meadow.scale[1] / 2, 5);
  expect(Math.abs(x - meadow.position[0])).toBeLessThan(meadow.scale[0] / 2);
  expect(Math.abs(z - meadow.position[2])).toBeLessThan(meadow.scale[2] / 2);
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#undoPrompt');
  const undo = await save(page);
  expect(undo.presentation).toEqual(before.presentation);
  expect(undo.objects).toEqual(before.objects);
  expect(undo.scenery).toEqual(before.scenery);
  expect(undo.editor.bridgePath).toBeUndefined();
  await page.click('#redoPrompt');
  expect((await save(page)).editor.bridgePath).toEqual(after.editor.bridgePath);
  await page.reload();
  await page.setInputFiles('#projectInput', { name: 'bridge.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(after)) });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', 'public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await page.click('#walkBtn');
  await page.click('#followPath');
  await expect(page.locator('#followPath')).toHaveText('Walk back', { timeout: 30000 });
  await page.click('#followPath');
  await expect(page.locator('#followPath')).toHaveText('Follow path', { timeout: 30000 });
  expect(log).toEqual([]);
});

test('a provider may combine a connection and scenery, a refusal can fall back locally', async ({ page }) => {
  const tree = { kind: 'tree', count: 1, scale: 1, color: null, placement: 'auto', parts: [] };
  const wrong = { ...suggest('island'), groups: [{ ...tree, kind: 'car' }] };
  const log = await setup(page, [{ ...suggest('island'), groups: [tree] }, dummy, wrong]);
  await example(page);
  await talk(page);
  await page.uncheck('#libraryFirst');
  for (const kind of ['tree', 'asset', 'asset']) {
    await page.fill('#gamePrompt', withTree);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toContainText('on the new island');
    await page.click('#applyPrompt');
    const project = await save(page);
    expect(project.objects.map(o => o.name)).toContain('Island meadow');
    expect(project.scenery).toMatchObject([{ kind }]);
    if (kind === 'asset') expect(project.scenery[0].assetId).toContain('tree');
    await page.click('#undoPrompt');
  }
  expect(log).toHaveLength(3);
});

test('a missing decoration is named before an explicit partial preview is applied', async ({ page }) => {
  const log = await setup(page);
  await example(page);
  await talk(page);
  await ask(page, withTree + ' and a moon puppy');
  await expect(page.locator('#promptStatus')).toContainText(/not found locally: moon puppy/i);
  await expect(page.locator('#applyPrompt')).toHaveText('Apply available changes');
  await page.click('#cancelPrompt');
  await expect(page.locator('#objectCount')).toHaveText('1');
  expect(log).toEqual([]);
});

test('a closed room offers a pair of portals and verifies the outside deck in both directions', async ({ page }) => {
  const log = await setup(page);
  const model = scanFile([-4,0,-4, -4,0,4, 4,0,4, 4,0,-4, -4,3,-4, -4,3,4, 4,3,4, 4,3,-4],
    [0,1,2, 0,2,3, 0,4,1, 1,4,5, 1,5,2, 2,5,6, 2,6,3, 3,6,7, 3,7,0, 0,7,4]);
  await page.setInputFiles('#fileInput', model);
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await ask(page, withTree);
  await expect(page.locator('#promptStatus')).toContainText('No direct exit');
  await expect(page.locator('#applyPrompt')).toHaveText('Use portal and bridge');
  expect((await save(page)).objects).toHaveLength(1);
  await page.click('#applyPrompt');
  const project = await save(page);
  expect(project.version).toBe(12);
  expect(project.objects.filter(o => o.portal)).toHaveLength(2);
  expect(project.scenery).toHaveLength(1);
  await page.reload();
  await page.setInputFiles('#projectInput', { name: 'room.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', model);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await page.click('#walkBtn');
  expect(project.editor.bridgePath).toHaveLength(4);
  const renderState = () => page.evaluate(() => {
    const { objects, renderer, camera } = window.agcDebug;
    return {
      rings:objects[0].root.parent.getObjectsByProperty('name','portal').filter(o=>o.visible).length,
      room:objects.find(o=>o.kind==='model').root.visible,
      deck:objects.find(o=>o.name==='Bridge deck').root.visible,
      shadows:renderer.shadowMap.enabled, fov:camera.fov,
    };
  });
  const indoors = await renderState();
  expect(indoors).toMatchObject({ room:true, deck:true, rings:4 });
  const resolution = () => page.evaluate(() => {
    const { renderer, THREE } = window.agcDebug;
    const { width, height } = renderer.domElement;
    return { pixels:width*height, basic:renderer.shadowMap.type===THREE.BasicShadowMap };
  });
  const beforeCrossing = await resolution();
  const guide = page.locator('#followPath');
  await expect(guide).toHaveText('Follow path');
  await expect(page.locator('#portalCue')).toContainText('Blue portal');
  const [x, , z] = project.objects.find(o => o.name === 'Island meadow').transform.position;
  const [sx, , sz] = project.walk.spawn;
  for (const [label, tx, tz, uses] of [['Walk back', x, z, 1], ['Follow path', sx, sz, 2]]) {
    await guide.click();
    await expect(guide).toHaveText(label, { timeout: 25000 });
    const player = await page.evaluate(() => {
      const p = window.agcDebug.walk.player;
      return [p.portalVersion, p.respawnVersion, p.grounded, p.position.x, p.position.z];
    });
    expect(await renderState()).toEqual(uses === 1 ?
      { room:false, deck:false, shadows:true, fov:54, rings:2 } : indoors);
    const view = await resolution();
    if (uses === 1 && view.basic) expect(view.pixels).toBeLessThanOrEqual(512*288);
    if (uses === 2) expect(view).toEqual(beforeCrossing);
    expect(player.slice(0, 3)).toEqual([uses, 1, true]);
    expect(Math.hypot(player[3] - tx, player[4] - tz)).toBeLessThan(.3);
  }
  await page.keyboard.press('Escape');
  expect(await renderState()).toEqual(indoors);
  const afterWalk = await save(page);
  expect(afterWalk.objects).toEqual(project.objects);
  expect(afterWalk.scenery).toEqual(project.scenery);
  await page.click('#portalGameBtn');
  await expect(page.locator('#gameMessage')).toContainText('Press W ↑ to reach the blue portal');
  await expect(page.locator('#portalCue')).toBeHidden();
  await expect(guide).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#undoStarterBtn');
  expect((await save(page)).gameplay).toEqual(project.gameplay);
  expect(log).toEqual([]);
});

// These use the actual chat and project writer, with paid requests intercepted.
test('island choice previews the library, then upgrades one model without an API call or duplicate', async ({ page }) => {
  const log = await setup(page, []);
  await example(page);
  await talk(page);
  await ask(page, 'add an island');
  const choices = page.locator('#promptChoices button');
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toContainText('Walkable second world');
  await expect(choices.first()).toContainText('12 × 12 m');
  await expect(choices.last()).toContainText('Decoration');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await choices.last().click();
  await expect(page.locator('#promptStatus')).toContainText(/tropical island/i);
  await page.click('#applyPrompt');
  const before = await save(page);
  expect(before.scenery).toHaveLength(1);
  const followup = 'the island schould be big next to the currend object';
  await ask(page, followup);
  await expect(page.locator('#applyPrompt')).toHaveText('Replace island');
  await expect(page.locator('#promptStatus')).toContainText('Replace Tropical Island 1');
  await expect(page.locator('#promptStatus')).toContainText('12 × 12 m');
  const originalVisible = () => page.evaluate(id => window.agcDebug.scenery.rootFor(id)?.visible, before.scenery[0].id);
  expect(await originalVisible()).toBe(false);
  expect((await save(page)).scenery).toEqual(before.scenery);
  await page.click('#cancelPrompt');
  expect(await originalVisible()).toBe(true);
  expect((await save(page)).objects).toEqual(before.objects);
  await ask(page, followup);
  await page.click('#applyPrompt');
  const after = await save(page);
  expect(after.scenery).toBeUndefined();
  expect(after.objects.filter(o => o.name === 'Island meadow').map(o => o.transform.scale)).toEqual([[12, .18, 12]]);
  expect(after.objects.filter(o => o.name === 'Bridge deck')).toHaveLength(1);
  expect(after.gameplay).toEqual(before.gameplay);
  expect(after.walk).toEqual(before.walk);
  await page.click('#undoPrompt');
  const undone = await save(page);
  expect(undone.objects).toEqual(before.objects);
  expect(undone.scenery).toEqual(before.scenery);
  expect(await originalVisible()).toBe(true);
  await page.click('#redoPrompt');
  expect((await save(page)).objects).toEqual(after.objects);
  await page.reload();
  await page.setInputFiles('#projectInput', { name: 'world.agc', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(after)) });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput', 'public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await page.click('#walkBtn');
  const [, , z] = after.objects.find(o => o.name === 'Island meadow').transform.position;
  await walk(page, 's', z - .3);
  await walk(page, 'w', after.walk.spawn[2] + .35);
  await page.keyboard.press('Escape');
  expect(log).toEqual([]);
});

test('island choice clears on edits and asks which decoration should be replaced', async ({ page }) => {
  const log = await setup(page);
  await example(page);
  await talk(page);
  await ask(page, 'Füge eine Insel hinzu');
  const choices = page.locator('#promptChoices button');
  await expect(choices).toHaveCount(2);
  await page.fill('#gamePrompt', 'Add two islands');
  await expect(choices).toHaveCount(0);
  await page.press('#gamePrompt', 'Enter');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await page.click('#applyPrompt');
  const before = await save(page);
  expect(before.scenery).toHaveLength(2);
  await ask(page, 'Make the island walkable');
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toHaveText('Tropical Island 1');
  await choices.first().click();
  await expect(page.locator('#promptStatus')).toContainText('Replace Tropical Island 1');
  await page.click('#applyPrompt');
  expect((await save(page)).scenery).toEqual(before.scenery.slice(1));
  await page.click('#undoPrompt');
  expect((await save(page)).scenery).toEqual(before.scenery);
  expect(log).toEqual([]);
});

test('island choice keeps other follow-ups and refuses to detach gameplay silently', async ({ page }) => {
  const log = await setup(page);
  // A checkpoint needs standing room all around its anchor, unlike a decoration.
  const field = scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2, 0,2,3]);
  await page.setInputFiles('#fileInput', field);
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await talk(page);
  await ask(page, 'Add a decorative island');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await page.click('#applyPrompt');
  await ask(page, 'Make it a checkpoint');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  await page.click('#applyPrompt');
  const before = await save(page);
  await ask(page, 'Make it bigger');
  await expect(page.locator('#promptStatus')).toContainText('gameplay action');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  const unchanged = await save(page);
  expect(unchanged.scenery).toEqual(before.scenery);
  expect(unchanged.gameplay).toEqual(before.gameplay);
  await ask(page, 'Add a flower');
  await page.click('#applyPrompt');
  await ask(page, 'Make it bigger');
  await expect(page.locator('#promptStatus')).toContainText(/Resize|clearer spot/);
  expect(log).toEqual([]);
});

test('island choice offers a large second world and keeps portal access in a saved room', async ({ page }) => {
  const log = await setup(page);
  const room = scanFile([-4,0,-4, -4,0,4, 4,0,4, 4,0,-4, -4,3,-4, -4,3,4, 4,3,4, 4,3,-4],
    [0,1,2, 0,2,3, 0,4,1, 1,4,5, 1,5,2, 2,5,6, 2,6,3, 3,6,7, 3,7,0, 0,7,4]);
  await page.setInputFiles('#fileInput', room);
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await ask(page, 'Add an island');
  await page.locator('#promptChoices button').first().click();
  await expect(page.locator('#applyPrompt')).toHaveText('Use portal and bridge');
  await expect(page.locator('#promptStatus')).toContainText('12 × 12 m');
  await page.click('#cancelPrompt');
  await ask(page, 'Add a decorative island');
  await page.click('#applyPrompt');
  const before = await save(page);
  await ask(page, 'Make the island bigger');
  await expect(page.locator('#applyPrompt')).toContainText('Replace island with portal access');
  await page.click('#applyPrompt');
  const after = await save(page);
  expect(after.version).toBe(12);
  expect(after.scenery).toBeUndefined();
  expect(after.objects.filter(o => o.portal)).toHaveLength(2);
  expect(after.objects.find(o => o.name === 'Island meadow').transform.scale).toEqual([12, .18, 12]);
  expect(after.walk).toEqual(before.walk);
  await page.click('#undoPrompt');
  expect((await save(page)).scenery).toEqual(before.scenery);
  expect(log).toEqual([]);
});
