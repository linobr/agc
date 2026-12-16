import { expect, test } from '@playwright/test';
import { scanFile } from './fixture.js';

const request = 'add a house a river and trees and also a bridge';
const question = 'I can propose a house, decorative river, three trees, and a bridge. What kind of house and bridge would you like?';
const answer = reply => ({ reply, groups: [], commands: [] });
const house = { kind: 'house', count: 1, scale: 1, color: null, placement: 'auto', parts: [] };
const tree = { ...house, kind: 'tree' };
const water = { ...house, kind: 'custom', parts: [
  { shape: 'box', color: '#2266ff', x: 0, y: .05, z: 0, width: .7, height: .1, depth: 2 },
] };
const bridge = { ...house, kind: 'custom', parts: [{ ...water.parts[0], color: '#cd8643' }] };

async function open(page, plans) {
  const prompts = [];
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: req.url().endsWith('/openai') } });
    const body = req.postDataJSON();
    if (body.key) return route.fulfill({ json: { token: 'local-chat-test' } });
    if (body.disconnect) return route.fulfill({ json: {} });
    expect(body.chat).toBe(true);
    prompts.push(body.prompt);
    return route.fulfill({ json: { plan: plans.shift() } });
  });
  await page.goto('./');
  await page.click('#aiSetup');
  await page.fill('#aiKey', 'sk-' + 'synthetic-chat-only-'.repeat(2));
  await page.click('#aiEnable');
  await page.setInputFiles('#fileInput', scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]));
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await page.click('#promptPlus');
  await page.click('#talkMode');
  await page.uncheck('#libraryFirst'); // Exercise the explicit AI design path.
  return prompts;
}

async function ask(page, text, reply) {
  await page.fill('#gamePrompt', text);
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText(reply);
}

test('u decide continues an informal design and stages all objects only after explicit preview', async ({ page }) => {
  const prompts = await open(page, [answer(question), {
    ...answer('A house, a river, three trees and a bridge.'), groups: [house, water, { ...tree, count: 3 }, bridge],
  }]);
  await ask(page, request, question);
  const input = page.locator('#gamePrompt'), box = page.locator('#includeContext');
  for (const reply of ['you choose', 'Use your judgment', 'up to u', 'du entscheidest', 'egal', 'u decide']) {
    await input.fill(reply);
    await expect(box).toBeChecked();
    expect(await page.textContent('#contextPreview')).toBe('Previous request: ' + request +
      '\nAssistant: ' + question + '\nCurrent request: ' + reply);
  }
  const preview = await page.textContent('#contextPreview');
  expect(prompts).toEqual([request]);
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(prompts).toEqual([request, preview]);
  const count = () => page.evaluate(() => window.agcDebug.scenery.items.length);
  expect(await count()).toBe(0);
  await page.click('#applyPrompt');
  expect(await count()).toBe(6);
  await input.fill('u decide');
  await expect(box).not.toBeChecked();
  await page.click('#undoPrompt');
  expect(await count()).toBe(0);
});

test('a new standalone command drops context even after manual selection and a retry', async ({ page }) => {
  const prompts = await open(page, [answer(question), { ...answer('One small house.'), groups: [{ ...house, scale: .7 }] }]);
  await ask(page, request, question);
  const input = page.locator('#gamePrompt'), box = page.locator('#includeContext');
  for (const text of ['u decide', 'with a red roof', 'a wooden bridge please']) {
    await input.fill(text);
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(page.locator('#contextPreview')).toBeHidden();
    await box.check();
    await input.fill('Add a small house');
    await expect(box).not.toBeChecked();
    await expect(page.locator('#contextPreview')).toBeEmpty();
  }
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(prompts).toEqual([request, 'Add a small house']);
});

test('multiple clarifications keep the original brief past 400 characters and honor Clear chat', async ({ page }) => {
  const first = 'How could I decorate this area?';
  const style = 'What kind of house would you like?';
  const material = 'Wood or stone?';
  const last = 'A simple design works on level ground. '.repeat(6) + 'Which color?';
  const prompts = await open(page, [answer(style), answer(material), answer(last), answer('A blue house.')]);
  await ask(page, first, style);
  await ask(page, 'a small cottage', material);
  await page.fill('#gamePrompt', 'u decide');
  const full = 'Previous request: ' + first + '\nAssistant: ' + style + '\nReply: a small cottage\nAssistant: ' +
    material + '\nCurrent request: u decide';
  expect(await page.textContent('#contextPreview')).toBe(full);
  await ask(page, 'u decide', last);
  expect(prompts[2]).toBe(full);
  await page.fill('#gamePrompt', 'blue');
  await expect(page.locator('#contextNotice')).toContainText('2400');
  const continued = await page.textContent('#contextPreview');
  expect(continued.length).toBeGreaterThan(400);
  expect(continued).toBe(full.replace('Current request: u decide',
    'Reply: u decide\nAssistant: ' + last + '\nCurrent request: blue'));
  await page.click('#clearChat');
  await expect(page.locator('#contextOption')).toBeHidden();
  await expect(page.locator('#contextPreview')).toBeEmpty();
  await ask(page, 'blue', 'A blue house.');
  expect(prompts.at(-1)).toBe('blue');
});

test('only complete recent pairs travel with the first brief and latest question when chat fills up', async ({ page }) => {
  const first = 'How could I decorate this area?';
  const replies = Array.from({ length: 8 }, (_, i) =>
    'Place ' + i + '. ' + 'Keep a wide landing near the water. '.repeat(10) + ' Which color?');
  const prompts = await open(page, [...replies.map(answer), answer('Ready.')]);
  await ask(page, first, replies[0]);
  for (let i = 1; i < replies.length; ++i) await ask(page, 'blue ' + i, replies[i]);
  await page.fill('#gamePrompt', 'you choose');
  await expect(page.locator('#contextNotice')).toContainText('omitted');
  const visible = await page.textContent('#contextPreview');
  expect(visible.length).toBeLessThanOrEqual(2400);
  expect(visible).toContain('Previous request: ' + first);
  expect(visible).not.toContain(replies[0]);
  expect(visible).not.toContain('Reply: blue 1');
  expect(visible).toContain('Assistant: ' + replies[6] + '\nReply: blue 7\nAssistant: ' + replies[7]);
  expect(prompts).toHaveLength(8);
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText('Ready.');
  expect(prompts.at(-1)).toBe(visible);
});

test('a manually included follow-up stays in the visible thread until the user starts fresh', async ({ page }) => {
  const first = 'How could I decorate this area?';
  const question = 'Which surface would you like to use?';
  const extra = 'Why would a wooden bridge work here?';
  const followup = 'It would connect two river banks. What material should it use?';
  const prompts = await open(page, [answer(question), answer(followup), answer('All right.')]);
  await ask(page, first, question);
  await page.fill('#gamePrompt', extra);
  await expect(page.locator('#includeContext')).not.toBeChecked();
  await page.check('#includeContext');
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText(followup);
  await page.fill('#gamePrompt', 'you choose');
  await expect(page.locator('#includeContext')).toBeChecked();
  expect(await page.textContent('#contextPreview')).toBe('Previous request: ' + first +
    '\nAssistant: ' + question + '\nReply: ' + extra + '\nAssistant: ' + followup + '\nCurrent request: you choose');
  await page.uncheck('#includeContext');
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText('All right.');
  expect(prompts.at(-1)).toBe('you choose');
});

test('yes to a smaller alternative does not require the excluded bridge', async ({ page }) => {
  const text = 'Add a house, a tree and a bridge';
  const offer = 'Would you like a decorative house and tree instead?';
  const prompts = await open(page, [answer(offer), { ...answer('A house and tree.'), groups: [house, tree] }]);
  await ask(page, text, offer);
  await page.fill('#gamePrompt', 'yes');
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(prompts[1]).toContain(offer);
  await page.click('#applyPrompt');
  expect(await page.evaluate(() => window.agcDebug.scenery.items.map(o => o.kind))).toEqual(['house', 'tree']);
});

test('explicit references can continue an AI suggestion but cannot repeat an applied edit', async ({ page }) => {
  const first = 'How could I decorate the hill?';
  const suggestion = 'A single oak tree could mark the summit.';
  const prompts = await open(page, [answer(suggestion), { ...answer('One tree.'), groups: [tree] }]);
  await ask(page, first, suggestion);
  const input = page.locator('#gamePrompt'), box = page.locator('#includeContext');
  for (const text of ['Add a tree', 'Undo', 'Yes', 'What is a checkpoint?']) {
    await input.fill(text);
    await expect(box).not.toBeChecked();
  }
  for (const text of ['Was meinst du damit?', 'that sounds good', 'can you do that?']) {
    await input.fill(text);
    await expect(box).toBeChecked();
    await expect(page.locator('#contextPreview')).toContainText(suggestion);
  }
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  expect(prompts[1]).toContain('Current request: can you do that?');
  await input.fill('can you do that?');
  await expect(box).not.toBeChecked();
  await page.click('#undoPrompt');
  await expect(page.locator('#contextOption')).toBeHidden();
  await expect(page.locator('#chatHistory')).toContainText(suggestion);
});

test('a style answer refines parts of an open design while preserving the river, trees and sizes', async ({ page }) => {
  const detail = 'a small house and a wooden bridge';
  const followup = 'What color should the bridge be?';
  const correct = [{ ...house, scale: .7 }, water, { ...tree, count: 3 }, bridge];
  const prompts = await open(page, [
    answer(question), { ...answer('Here is the full design.'), groups: correct },
    answer(followup), answer('What should I add?'),
  ]);
  await ask(page, request, question);
  await page.fill('#gamePrompt', detail);
  await expect(page.locator('#includeContext')).toBeChecked();
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Here is the full design.');
  await expect(page.locator('#promptStatus')).toContainText('1 house (0.7×), 1 decorative river, 3 trees, 1 decorative bridge');
  await page.click('#cancelPrompt');
  await ask(page, detail, followup);
  await page.fill('#gamePrompt', 'you choose');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Using local defaults');
  expect(prompts.at(-1)).toContain('Reply: ' + detail);
  await page.click('#applyPrompt');
  const items = await page.evaluate(() => window.agcDebug.scenery.items);
  expect(items.map(o => o.kind)).toEqual(['house', 'custom', 'tree', 'tree', 'tree', 'custom']);
  expect(items[0].scale).toBe(.7);
});

test('the optional game summary is visible, one-shot, and separate from the conversation', async ({page})=>{
  const prompts = await open(page, [answer('What kind of game?'), answer('Try a timer.'), answer('Add an enemy.')]);
  const input = page.locator('#gamePrompt'), share = page.locator('#includeGameInfo');
  const text = 'How can I improve the game?';
  await input.fill(text);
  await expect(share).not.toBeChecked();
  await share.check();
  await expect(page.locator('#historyOption')).toBeHidden();
  const reviewed = await page.textContent('#contextPreview');
  expect(reviewed).toMatch(/^Game summary: no active gameplay objects/);
  expect(reviewed).toContain('\nCurrent request: ' + text);
  expect(prompts).toEqual([]);
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText('What kind of game?');
  expect(prompts).toEqual([reviewed]);
  await input.fill('u decide');
  await expect(share).not.toBeChecked();
  await expect(page.locator('#includeContext')).toBeChecked();
  await expect(page.locator('#contextPreview')).not.toContainText('Game summary');
  await share.check();
  const followup = await page.textContent('#contextPreview');
  expect(followup).toContain('\nPrevious request: ' + text);
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText('Try a timer.');
  expect(prompts[1]).toBe(followup);
  await input.fill('How do I make a harder game?');
  await share.check();
  await input.fill('How do I make a much harder game?');
  await expect(share).not.toBeChecked();
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText('Add an enemy.');
  expect(prompts[2]).toBe('How do I make a much harder game?');
});

test('the shared game summary uses counts without project text, asset data or scan coordinates', async () => {
  const { gameSummary } = await import('../src/game-summary.js');
  const secret = 'private room name';
  const def = { name:secret, id:secret, position:[1155,11,66], enabled:true };
  const info = gameSummary({ sceneName:secret, scenery:[{assetId:secret}], timeLimit:30,
    walk:{bridgePath:[[1155,11,66]],portals:[{label:secret}]},presentation:{lighting:secret},
    definitions:[{...def,type:'enemy',behavior:'guard'}, {...def,type:'enemy',behavior:'chase',enabled:false},
      {...def,type:'launchpad',scanCopy:{frame:[1155,11,66]}},{...def,type:'goal',requireAll:true}] });
  for (const word of ['1 goal','1 guard','1 scan copy','walkable bridge','portals','30 s timer']) expect(info).toContain(word);
  expect(info).not.toMatch(/private|1155|chaser/);
});
