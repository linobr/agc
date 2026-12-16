import { openPromptMenu } from './fixture.js';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseProject, projectVersion, MAX_SCENERY } from '../src/project.js';

const example = JSON.parse(readFileSync('public/examples/pine-island.agc', 'utf8'));
const tower = { shape:'cylinder', color:'#fff4c7', x:0, y:1, z:0, width:.8, height:2, depth:.8 };
const parts = [tower, { ...tower, y:2.25, height:.5, color:'#ffe744' },
  { ...tower, shape:'cone', color:'#ff0000', y:2.75, height:.5, width:1.2, depth:1.2 }];
const design = { kind:'custom', color:null, scale:1, parts };
const lighthouse = { ...design, id:'custom-1', position:[0,0,0], yaw:0 };
const plan = { groups:[{ ...design, count:1, placement:'auto' }] };
const token = 'synthetic-per-tab-token', key = 'sk-' + 'scenery-fixture-only-'.repeat(2);

test('version 9 only accepts bounded decorations with unique IDs and a scan', () => {
  const project = { ...example, version:9, scenery:[lighthouse], timeLimit:45 };
  const parse = fields => parseProject(JSON.stringify({ ...project, ...fields }));
  expect(projectVersion([], null, null, 0, [lighthouse])).toEqual(9);
  expect(parse({}).scenery).toEqual([lighthouse]);
  expect(parse({timeLimit:undefined}).version).toBe(9);
  expect(parse({scenery:Array.from({length:MAX_SCENERY},(_,i)=>({...lighthouse,id:'id-'+i}))}).scenery).toHaveLength(48);
  for (const fields of [{ version:8 }, { version:9, scenery:undefined }, { scenery:[] }, { objects:[] },
    { scenery:[lighthouse, lighthouse] }, { scenery:Array.from({length:49},(_,i)=>({...lighthouse,id:'id-'+i})) },
    ...[{ id:example.objects[0].id }, { id:example.gameplay[0].id }, { kind:'html' }, { id:key },
      { yaw:500 }, { position:[0,1] }, { position:[0,null,0] }, { scale:3 }, { color:'red' },
      { src:'invalid' }, { parts:[{ ...tower, y:3 }] }, { parts:[{ ...tower, code:'invalid' }] }]
      .map(patch=>({scenery:[{...lighthouse,...patch}]}))]) expect(()=>parse(fields)).toThrow();
});

async function start(page, reply = () => plan) {
  const errors = [], posts = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({json:{available:request.url().endsWith('/openai')}});
    const body = request.postDataJSON();
    posts.push(body);
    if (body.key) return route.fulfill({json:{token}});
    if (body.disconnect) return route.fulfill({json:{}});
    return route.fulfill({json:{plan:await reply(body)}});
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await page.waitForSelector('#gamePrompt');
  return { errors, posts };
}
const placed = page => page.evaluate(() => window.agcDebug.scenery.items);
const gameplay = page => page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
async function save(page) {
  const event = page.waitForEvent('download');
  await page.click('#exportBtn');
  return JSON.parse(await readFile(await (await event).path(), 'utf8'));
}
async function connect(page) {
  await page.click('#aiSettings');
  await page.fill('#aiKey', key);
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
}

test('a scenery preview is separate from the game and survives apply, undo, redo, save and reopen', async ({page}) => {
  const { errors, posts } = await start(page);
  await page.fill('#gamePrompt', 'Make a treasure hunt with three gems and a slow enemy.');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const before = await save(page);
  expect(before.gameplay).toHaveLength(5);
  await page.fill('#gamePrompt', 'Add two trees and a bench');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('2 trees, 1 bench');
  await expect(page.locator('#applyPrompt')).toHaveText('Apply changes');
  expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(3);
  expect(await placed(page)).toEqual([]);
  expect(await save(page)).not.toHaveProperty('scenery');
  await page.click('#cancelPrompt');
  expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(0);
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const scenery = await placed(page);
  expect(scenery.map(o=>o.kind)).toEqual(['tree','tree','bench']);
  expect(await gameplay(page)).toEqual(before.gameplay);
  await expect(page.locator('#objectCount')).toHaveText('4');
  await page.click('#undoPrompt');
  expect(await placed(page)).toEqual([]);
  await page.click('#redoPrompt');
  expect(await placed(page)).toEqual(scenery);
  await page.click('#gameBtn');
  await expect(page.locator('#gameHudCount')).toContainText('0 / 3');
  await page.click('#gameExit');
  const after = await save(page);
  expect(after).toMatchObject({ version:9, gameplay:before.gameplay, route:before.route, scenery });
  await page.reload();
  await page.setInputFiles('#projectInput',{ name:'decorated.agc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(after)) });
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput','public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  expect(await placed(page)).toEqual(scenery);
  await page.click('.scenery-chip');
  await expect(page.locator('#sceneryManager')).toBeVisible();
  await page.click('#newSceneBtn');
  await expect(page.locator('#objectCount')).toHaveText('0');
  expect(await placed(page)).toEqual([]);
  expect([...errors,...posts]).toEqual([]);
});

test('the Objects tab preserves input and supports resizing, rotating, moving and deleting with undo', async ({page}) => {
  const {errors, posts} = await start(page);
  await page.fill('#gamePrompt','Add a guard');
  await openPromptMenu(page);
  await page.click('#sceneryMode');
  await expect(page.locator('#gamePrompt')).toBeEmpty();
  await page.click('#sceneryLibrary summary');
  await expect(page.locator('#sceneryChoices button')).toHaveCount(16);
  await page.locator('#sceneryChoices').getByText('Lamp',{exact:true}).click();
  await openPromptMenu(page);
  await page.click('#editMode');
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a guard');
  await page.click('#sceneryMode');
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a lamp');
  await page.click('#promptPlus');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const [original] = await placed(page);
  await page.click('#sceneryRotate');
  expect((await placed(page))[0].yaw).toBeCloseTo(original.yaw+Math.PI/4);
  await page.locator('#scenerySize').press('End');
  expect((await placed(page))[0].scale).toBe(2);
  await page.click('#sceneryMove');
  await page.click('#advancedTab');
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
  await page.click('#promptTab');
  await page.click('#sceneryMove');
  const xy = await page.evaluate(() => {
    const { walk, camera } = window.agcDebug;
    const dest = walk.data.spawn.clone();
    dest.z -= 1;
    dest.project(camera);
    const rect = document.querySelector('#sceneCanvas').getBoundingClientRect();
    return { x:rect.x+rect.width*(dest.x+1)/2, y:rect.y+rect.height*(1-dest.y)/2 };
  });
  await page.mouse.click(xy.x, xy.y);
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
  const moved = await placed(page);
  expect(moved[0].position).not.toEqual(original.position);
  await page.click('#sceneryRemove');
  expect(await placed(page)).toHaveLength(0);
  await page.click('#undoPrompt');
  expect(await placed(page)).toEqual(moved);
  await expect.poll(()=>page.evaluate(()=>Object.entries(localStorage)
    .filter(([k])=>k.startsWith('agc.draft.')).map(([,v])=>JSON.parse(v).project.scenery))).toContainEqual(moved);
  expect([...errors,...posts]).toEqual([]);
});

test('custom designs send only text on explicit paid preview, with bounded local geometry in the saved project', async ({page}) => {
  const {errors, posts} = await start(page);
  const before = await gameplay(page);
  const prompt='Build a lighthouse with a red roof';
  await openPromptMenu(page);
  await page.click('#sceneryMode');
  await page.fill('#gamePrompt',prompt);
  await expect(page.locator('#connectForObjects')).toBeVisible();
  await page.click('#connectForObjects');
  await page.fill('#aiKey', key);
  await page.check('#aiSingle');
  await page.click('#aiEnable');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await expect(page.locator('#localPreview')).toBeHidden();
  expect(posts).toEqual([{key,single:true}]);
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  expect(posts[1]).toEqual({token, prompt, scenery:true});
  await page.click('#applyPrompt');
  const data = await save(page);
  expect(data.gameplay).toEqual(before);
  expect(data.scenery).toHaveLength(1);
  expect(data.scenery[0]).toMatchObject(design);
  for (const secret of [key,token,prompt]) expect(JSON.stringify(data)).not.toContain(secret);
  await page.fill('#gamePrompt','Add a bench');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('a mixed local preview can be discarded, excessive counts and wrong model replies stay blocked', async ({page}) => {
  const {errors, posts}=await start(page);
  await connect(page);
  const before=await gameplay(page);
  await page.fill('#gamePrompt','Add 99 trees');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  await page.fill('#gamePrompt','Add a car and a guard');
  await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('stand guard');
  await expect(page.locator('#promptStatus')).toContainText(/car/i);
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(await gameplay(page)).toEqual(before);
  await page.click('#cancelPrompt');
  expect(await placed(page)).toEqual([]);
  expect(await gameplay(page)).toEqual(before);
  await page.fill('#gamePrompt','Add a red car');
  await page.click('#localPreview');
  await expect(page.locator('#promptStatus')).toContainText('1 car');
  await page.click('#cancelPrompt');
  expect(posts).toHaveLength(1);
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('does not match');
  expect(posts).toHaveLength(2);
  expect(await placed(page)).toEqual([]);
  expect(await gameplay(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('the scene rail moves, rotates and scales the selected decoration without activating the scan', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});
  const {errors,posts}=await start(page);
  await page.fill('#gamePrompt','Add two trees and a bench');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  await expect(page.locator('#sceneryMove')).toBeInViewport();
  await page.locator('.scenery-chip').first().click();
  const before=await save(page);
  await page.click('[data-tool="translate"]');
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#cancelSceneryMove')).toBeVisible();
  const rect=await page.locator('#sceneCanvas').boundingBox();
  await page.mouse.click(rect.x+.57*rect.width,rect.y+.765*rect.height);
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#selectionLabel')).toHaveText('Tree 1');
  const after=await save(page);
  expect(after.objects).toEqual(before.objects);
  expect(after.walk).toEqual(before.walk);
  expect(after.scenery[0].position).not.toEqual(before.scenery[0].position);
  expect(after.scenery.slice(1)).toEqual(before.scenery.slice(1));
  await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  await page.click('#undoPrompt');
  expect(await placed(page)).toEqual(before.scenery);
  await page.click('[data-tool="rotate"]');
  expect((await placed(page))[0].yaw).not.toEqual(before.scenery[0].yaw);
  await page.click('[data-tool="scale"]');
  await expect(page.locator('#scenerySize')).toBeFocused();
  await page.locator('.object-chip:not(.scenery-chip)').first().click();
  await expect(page.locator('#selectionLabel')).toHaveText('Pine Island');
  await expect(page.locator('#sceneryRemove')).toBeHidden();
  await page.locator('.scenery-chip').first().click();
  await page.click('#sceneryMove');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
  expect([...errors,...posts]).toEqual([]);
});

test('object follow-ups recognise gameplay, keep prior drafts and do not need retyping', async ({page}) => {
  const {errors,posts}=await start(page);
  await page.fill('#gamePrompt','Add a coin');
  await openPromptMenu(page);
  await page.click('#sceneryMode');
  await page.fill('#gamePrompt','Add a bench');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  await page.fill('#gamePrompt','Add a guard');
  await expect(page.locator('#promptLabel')).toContainText('game');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('stand guard');
  await page.click('#applyPrompt');
  await expect(page.locator('#editMode')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a coin');
  expect((await gameplay(page)).filter(o=>o.type==='enemy')).toHaveLength(1);
  expect(await placed(page)).toHaveLength(1);
  expect([...errors,...posts]).toEqual([]);
});

test('mixed object preflight and unrelated actions cannot consume a single request', async ({page}) => {
  const {errors,posts}=await start(page);
  await connect(page);
  await openPromptMenu(page);
  await page.click('#sceneryMode');
  for(const text of ['Add a huge house and a lighthouse near the start','Add a tree and reset my score']){
    await page.fill('#gamePrompt',text);
    await page.click('#previewPrompt');
    await expect(page.locator('#promptStatus')).toBeVisible();
    await expect(page.locator('#applyPrompt')).toBeHidden();
    await expect(page.locator('#promptUsage')).toContainText('One OpenAI request available');
    expect(posts).toHaveLength(1);
  }
  await page.fill('#gamePrompt','Add a huge house near the start');
  await page.click('#localPreview');
  await page.click('#trySmallHouse');
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a small house');
  await page.click('#localPreview');
  await expect(page.locator('#applyPrompt')).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('phone preview links the 3D scene and the review without losing the change', async ({page}) => {
  await page.setViewportSize({width:375,height:667});
  const {errors,posts}=await start(page);
  await page.click('#promptShortcut');
  await page.fill('#gamePrompt','Add a flower');
  await page.click('#previewPrompt');
  await expect(page.locator('#viewPromptScene')).toBeInViewport();
  await page.click('#viewPromptScene');
  await expect(page.locator('#sceneCanvas')).toBeInViewport({ratio:.9});
  await expect(page.locator('#previewBadge')).toBeInViewport();
  await page.click('#previewBadge');
  await expect(page.locator('#applyPrompt')).toBeInViewport();
  await expect(page.locator('#cancelPrompt')).toBeInViewport();
  await page.click('#applyPrompt');
  await page.click('#sceneryMove');
  await expect(page.locator('#cancelSceneryMove')).toBeInViewport();
  await expect(page.locator('#toast')).toContainText('Choose a spot');
  const cancel = await page.locator('#cancelSceneryMove').boundingBox();
  const hint = await page.locator('#toast').boundingBox();
  expect(hint.y).toBeGreaterThan(cancel.y + cancel.height);
  await page.click('#cancelSceneryMove');
  await expect(page.locator('#sceneryMove')).toBeInViewport();
  expect(await placed(page)).toHaveLength(1);
  expect([...errors,...posts]).toEqual([]);
});

test('an overlapping decoration is named on reopen and can be repositioned or undone', async ({page}) => {
  const {errors,posts}=await start(page);
  const box = {...lighthouse, kind:'crate', parts:[], position:[0,2,-2.7]};
  const project = {...example,version:9,scenery:[box]};
  await page.setInputFiles('#projectInput',{name:'overlap.agc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput','public/examples/pine-island.glb');
  await expect(page.locator('#sceneryNotice')).toContainText('Crate 1');
  await expect(page.locator('#sceneryIssue')).toContainText('Sun crystal');
  await expect(page.locator('#playState')).toHaveText('Review objects');
  await page.click('#fixScenery');
  await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','true');
  await page.click('#cancelSceneryMove');
  await page.click('#sceneryRemove');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#undoPrompt');
  await expect(page.locator('#sceneryNotice')).toBeVisible();
  await page.click('#redoPrompt');
  await expect(page.locator('#sceneryNotice')).toBeHidden();
  expect([...errors,...posts]).toEqual([]);
});

test('orbiting the camera does not place a decoration or clear selection', async ({page}) => {
  const {errors,posts} = await start(page);
  await page.fill('#gamePrompt', 'Add a bench');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const before = await placed(page);
  const camera = () => page.evaluate(() => window.agcDebug.camera.position.toArray());
  const originalView = await camera();
  const rect = await page.locator('#sceneCanvas').boundingBox();
  const x = rect.x + rect.width * .57, y = rect.y + rect.height * .765;
  async function orbit() {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x + 65,y - 20,{steps:5});
    await page.mouse.up();
  }
  await page.click('#sceneryMove');
  await orbit();
  expect(await camera()).not.toEqual(originalView);
  expect(await placed(page)).toEqual(before);
  await expect(page.locator('#cancelSceneryMove')).toBeVisible();
  await page.keyboard.press('Escape');
  await orbit();
  await expect(page.locator('#selectionLabel')).toHaveText('Bench 1');
  await page.click('#focusBtn');
  const [bx,by,bz] = before[0].position;
  const [cx,cy,cz] = await camera();
  expect(Math.hypot(cx-bx,cy-by,cz-bz)).toBeLessThan(6);
  await page.click('#undoPrompt');
  expect(await placed(page)).toEqual([]);
  await expect(page.locator('#focusBtn')).toBeDisabled();
  await page.click('#redoPrompt');
  await expect(page.locator('#scenerySelect')).toHaveValue(before[0].id);
  await expect(page.locator('#focusBtn')).toBeEnabled();
  await page.click('#gameBtn');
  await page.click('#gameExit');
  await expect(page.locator('#focusBtn')).toBeEnabled();
  await expect(page.locator('#groundBtn')).toBeDisabled();
  await expect(page.locator('#resetTransformBtn')).toBeDisabled();
  expect([...errors,...posts]).toEqual([]);
});

test('discarding an object preview keeps a scan selection and undo restores the edited object', async ({page}) => {
  const {errors,posts} = await start(page);
  await page.fill('#gamePrompt','Add two trees and a bench');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const original = await placed(page);
  await page.click('.object-chip:not(.scenery-chip)');
  await page.fill('#gamePrompt','Add a flower');
  await page.click('#previewPrompt');
  await page.click('#cancelPrompt');
  await expect(page.locator('#selectionLabel')).toHaveText('Pine Island');
  await expect(page.locator('#sceneryRemove')).toBeHidden();
  await page.locator('.scenery-chip').first().click();
  await page.click('#sceneryRemove');
  expect(await placed(page)).toEqual(original.slice(1));
  await page.click('#undoPrompt');
  await expect(page.locator('#scenerySelect')).toHaveValue(original[0].id);
  await page.click('#sceneryRotate');
  const after = await placed(page);
  expect(after[0].yaw).not.toBe(original[0].yaw);
  expect(after.slice(1)).toEqual(original.slice(1));
  expect([...errors,...posts]).toEqual([]);
});

test('overlapping decorations are named on reopen and a repair can be undone', async ({page}) => {
  const {errors,posts} = await start(page);
  await page.fill('#gamePrompt','Add a crate');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const project = await save(page);
  project.scenery.push({ ...project.scenery[0], id:'other-crate' });
  await page.reload();
  await page.setInputFiles('#projectInput',{name:'overlap.agc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await page.waitForSelector('#chooseProjectScan');
  await page.setInputFiles('#projectScanInput','public/examples/pine-island.glb');
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await expect(page.locator('#sceneryIssue')).toHaveText('Crate 2 may overlap Crate 1.');
  await page.click('#fixScenery');
  await expect(page.locator('#scenerySelect')).toHaveValue('other-crate');
  await page.click('#cancelSceneryMove');
  await page.click('#sceneryRemove');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  await page.click('#undoPrompt');
  await expect(page.locator('#playState')).toHaveText('Review objects');
  expect([...errors,...posts]).toEqual([]);
});

test.describe('touch placement', () => {
  test.use({ viewport:{width:375,height:667}, hasTouch:true, isMobile:true });
  test('a single tap still moves the selected prop and returns to its controls', async ({page}) => {
    const {errors,posts}=await start(page);
    await page.tap('#promptShortcut');
    await page.fill('#gamePrompt', 'Add a bench');
    await page.tap('#previewPrompt');
    await page.tap('#applyPrompt');
    const [before] = await placed(page);
    await page.tap('#sceneryMove');
    const rect = await page.locator('#sceneCanvas').boundingBox();
    await page.touchscreen.tap(rect.x + rect.width * .57, rect.y + rect.height * .765);
    await expect(page.locator('#sceneryMove')).toHaveAttribute('aria-pressed','false');
    await expect(page.locator('#sceneryMove')).toBeInViewport();
    expect((await placed(page))[0].position).not.toEqual(before.position);
    await page.tap('#undoPrompt');
    expect(await placed(page)).toEqual([before]);
    expect([...errors,...posts]).toEqual([]);
  });
});
