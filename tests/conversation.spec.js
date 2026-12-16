import { expect, test } from '@playwright/test';
import { chatHelp } from '../src/prompt-plan.mjs';
import { scanFile } from './fixture.js';

const key = 'sk-' + 'synthetic-chat-only-'.repeat(2);
const token = 'synthetic-free-chat-session';
const request = prompt => ({ token, prompt, chat: true });
const answer = reply => ({ reply, groups: [], commands: [] });
const tree = { kind: 'tree', count: 1, scale: 1, color: null, placement: 'auto', parts: [] };
const mixed = {
  reply: 'Pick the spinner for the jump.',
  groups: [tree],
  commands: ['Night', 'Add a guard', 'Make the spinner launch me up'],
};

async function openChat(page, plans, withGame = false) {
  const posts = [];
  await page.route('**/api/**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: req.url().endsWith('/openai') } });
    expect(req.url()).toMatch(/\/api\/openai$/);
    const body = req.postDataJSON();
    posts.push(body);
    if (body.key) return route.fulfill({ json: { token } });
    if (body.disconnect) return route.fulfill({ json: {} });
    return route.fulfill({ json: { plan: plans.shift() } });
  });
  await page.goto('./');
  await page.click('#aiSetup');
  await page.fill('#aiKey', key);
  await page.click('#aiEnable');
  await expect(page.locator('#aiSettings')).toHaveText('OpenAI');
  await page.setInputFiles('#fileInput', scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12], [0,1,2,0,2,3]));
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  if (withGame) {
    await page.click('#starterBtn');
    await expect(page.locator('#sceneStatus')).toHaveText('GAME TEST');
    await page.keyboard.press('Escape');
    await expect(page.locator('#gameCount')).toHaveText('2/100');
  }
  await page.click('#promptPlus');
  await page.locator('#promptMenu #talkMode').click();
  await page.uncheck('#libraryFirst'); // Exercise the explicit AI design path.
  await expect(page.locator('#talkMode')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#chatMode')).toHaveText(/chat/i);
  await page.locator('#gamePrompt').focus();
  expect(posts).toEqual([{ key }]);
  return posts;
}

async function ask(page, posts, text) {
  const count = posts.length;
  const input = page.locator('#gamePrompt'), preview = page.locator('#previewPrompt');
  await input.fill(text);
  await expect(preview).toHaveText('Preview with OpenAI');
  await input.press('Enter');
  await expect(page.locator('#promptStatus')).toContainText('API credits');
  await expect(input).toHaveValue(text);
  expect(posts).toHaveLength(count);
  await preview.click();
  await expect.poll(() => posts.length).toBe(count + 1);
}

const authored = page => page.evaluate(() => ({
  gameplay: window.agcDebug.gameplay.editor.definitions,
  scenery: window.agcDebug.scenery.items,
  lighting: document.getElementById('lightingMode').value,
}));

async function pickSpot(page, z) {
  const point = await page.locator('#sceneCanvas').evaluate((canvas, z) => {
    const { THREE, camera } = window.agcDebug;
    camera.updateMatrixWorld(true);
    const ndc = new THREE.Vector3(3, 0, z).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (1 + ndc.x) * r.width / 2, y: r.top + (1 - ndc.y) * r.height / 2 };
  }, z);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('#applyPrompt')).toBeEnabled();
}

test('free chat previews a tree, moonlight, guard and scanned jump spot as one reversible edit', async ({ page }) => {
  const posts = await openChat(page, [mixed, mixed]);
  const before = await authored(page);
  const german = 'Bei Nacht soll eine Wache am Baum stehen und der Spinner mich in den Himmel befördern.';
  const english = 'Imagine a tree watched by a sentry after sunset with a spinner that sends me skyward.';
  const apply = page.locator('#applyPrompt');
  for (const text of [german, english]) {
    await ask(page, posts, text);
    expect(posts.at(-1)).toEqual(request(text));
    await expect(page.locator('#launchTip')).toBeVisible();
    await expect(apply).toBeDisabled();
    expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(1);
    await pickSpot(page, 3);
    expect(await authored(page)).toEqual(before);
    if (text === german) {
      await page.click('#cancelPrompt');
      await expect(apply).toBeHidden();
      expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(0);
      expect(await authored(page)).toEqual(before);
    }
  }
  // A repick must preserve the guard from this same pending reply.
  await page.click('#pickLaunchpad');
  await expect(apply).toBeDisabled();
  await pickSpot(page, -2);
  await apply.click();
  const after = await authored(page);
  expect(after.lighting).toBe('moonlight');
  expect(after.scenery).toMatchObject([{ kind: 'tree' }]);
  // A first guard on an empty scan also starts a gem hunt.
  expect(after.gameplay.filter(o => o.type === 'enemy')).toMatchObject([{ behavior: 'guard' }]);
  const pads = after.gameplay.filter(o => o.type === 'launchpad');
  expect(pads).toMatchObject([{ surface: true }]);
  expect(pads[0].position[0]).toBeCloseTo(3, 0);
  expect(pads[0].position[2]).toBeCloseTo(-2, 0);
  await page.click('#undoPrompt');
  expect(await authored(page)).toEqual(before);
  await page.click('#redoPrompt');
  expect(await authored(page)).toEqual(after);
  expect(posts).toEqual([{ key }, request(german), request(english)]);
});

test('answers go straight into chat and new requests require opt-in to share earlier messages', async ({ page }) => {
  const first = 'What could make this place playful?', second = 'Was wäre ein guter Anfang?', third = 'Why that idea?';
  const replies = ['Which surface?', 'Ein Sprungfeld wäre ein Anfang.', 'It adds a new way to travel.'];
  const posts = await openChat(page, replies.map(answer));
  const before = await authored(page);
  const history = page.locator('#chatHistory'), context = page.locator('#includeContext');
  for (const [index, text] of [first, second, third].entries()) {
    if (index === 1) await expect(context).not.toBeChecked();
    if (index === 2) await context.check();
    await ask(page, posts, text);
    await expect(history).toContainText(text);
    await expect(history).toContainText(replies[index]);
    await expect(page.locator('#applyPrompt')).toBeHidden();
    await expect(page.locator('#previewBadge')).toBeHidden();
  }
  expect(posts.slice(0, 3)).toEqual([{ key }, request(first), request(second)]);
  const last = posts.at(-1);
  expect(last).toEqual(request(expect.any(String)));
  for (const part of [second, replies[1], third]) expect(last.prompt).toContain(part);
  for (const omitted of [first, replies[0], key, token]) expect(last.prompt).not.toContain(omitted);
  await expect(context).not.toBeChecked();
  expect(await authored(page)).toEqual(before);
});

test('a bad command or a replacement cannot partially edit an existing game through chat', async ({ page }) => {
  const invalid = { ...mixed, commands: ['Night', 'Delete the map'] };
  const replace = { ...mixed, commands: ['Night', 'Create a game with 2 gems'] };
  const posts = await openChat(page, [invalid, replace], true);
  const before = await authored(page);
  expect(before.gameplay.map(o => o.type)).toEqual(['collectible', 'goal']);
  const text = 'Give this place more atmosphere and an extra challenge.';
  for (const issue of [chatHelp, 'replace your current game']) {
    await ask(page, posts, text);
    await expect(page.locator('#promptStatus')).toContainText(issue);
    await expect(page.locator('#applyPrompt')).toBeHidden();
    await expect(page.locator('#previewBadge')).toBeHidden();
    expect(await page.evaluate(() => window.agcDebug.scenery.previewCount)).toBe(0);
    expect(await authored(page)).toEqual(before);
  }
  expect(posts).toEqual([{ key }, request(text), request(text)]);
});

test('the main composer understands questions and follows up on placed objects without billing', async ({ page }) => {
  const posts = await openChat(page, [answer('Try a lighthouse.')]);
  await page.click('#promptPlus');
  await page.click('#editMode');
  await page.locator('#gamePrompt').focus();
  const question = 'What else could we build?';
  await ask(page, posts, question);
  await expect(page.locator('#chatHistory')).toContainText('Try a lighthouse.');
  await page.click('#promptPlus');
  await page.click('#editMode');
  await page.fill('#gamePrompt', 'Add a lighthouse');
  await expect(page.locator('#previewPrompt')).not.toHaveAttribute('data-cloud', '');
  await page.press('#gamePrompt', 'Enter');
  await page.click('#applyPrompt');
  const original = (await authored(page)).scenery[0];
  const input = page.locator('#gamePrompt');
  for (const text of ['Mach ihn höher', 'Make it blue', 'Turn it']) {
    await input.fill(text);
    await input.press('Enter');
    await expect(page.locator('#applyPrompt')).toBeEnabled();
    await page.click('#applyPrompt');
  }
  const { scenery } = await authored(page);
  expect(scenery).toHaveLength(1);
  expect(scenery[0]).toMatchObject({ id: original.id, position: original.position, color: '#0000ff' });
  expect(scenery[0]).toMatchObject({ kind: 'asset', assetId: 'lighthouse-small-v1', parts: [] });
  expect(scenery[0].scale).toBeGreaterThan(original.scale);
  expect(scenery[0].yaw).not.toBe(original.yaw);
  await input.fill('Make it smaller');
  await input.press('Enter');
  await page.click('#cancelPrompt');
  expect((await authored(page)).scenery).toEqual(scenery);
  expect(await page.evaluate(id => window.agcDebug.scenery.rootFor(id).visible, original.id)).toBe(true);
  expect(posts).toEqual([{ key }, request(question)]);
});

test('a confirmed chat model and scanned launch spot stay together, including after repicking', async ({ page }) => {
  const groups = [{ ...tree, kind: 'asset', assetId: 'lighthouse-small-v1' }];
  const incomplete = { reply: 'Add a lighthouse.', groups, commands: [] };
  const plan = { reply: 'Click your spinner.', groups, commands: ['Make the spinner launch me up'] };
  const posts = await openChat(page, [incomplete, plan]);
  const text = 'Add a lighthouse and make the spinner launch me up';
  await ask(page, posts, text);
  await expect(page.locator('#promptStatus')).toContainText('missed your jump spot');
  await expect(page.locator('#applyPrompt')).toBeHidden();
  expect((await authored(page)).scenery).toEqual([]);
  await ask(page, posts, text);
  await expect(page.locator('#launchTip')).toBeVisible();
  await pickSpot(page, 3);
  await page.click('#pickLaunchpad');
  await pickSpot(page, -2);
  await page.click('#applyPrompt');
  expect(await authored(page)).toMatchObject({
    scenery: [{ kind: 'asset', assetId: 'lighthouse-small-v1' }],
    gameplay: [{ type: 'launchpad', surface: true }],
  });
  await page.click('#undoPrompt');
  expect(await authored(page)).toMatchObject({ scenery: [], gameplay: [] });
  expect(posts).toEqual([{ key }, request(text), request(text)]);
});

test('chat cannot silently drop a scanned jump spot with attached context or a custom design', async ({ page }) => {
  const groups = [{ ...tree, kind: 'asset', assetId: 'lighthouse-small-v1' }];
  const incomplete = { reply: 'A lighthouse.', groups, commands: [] };
  const posts = await openChat(page, [answer('Choose a spot.'), incomplete, incomplete]);
  const before = await authored(page);
  await ask(page, posts, 'What could I add?');
  await page.check('#includeContext');
  for (const subject of ['a lighthouse', 'a lighthouse with a red roof']) {
    await ask(page, posts, 'Add ' + subject + ' and make the spinner launch me up');
    await expect(page.locator('#promptStatus')).toContainText('missed your jump spot');
    await expect(page.locator('#applyPrompt')).toBeHidden();
    expect(await authored(page)).toEqual(before);
    await page.uncheck('#includeContext');
  }
  expect(posts[2].prompt).toContain('Choose a spot.');
});

test('known boat and campfire aliases stay local with OpenAI connected', async ({ page }) => {
  const posts = await openChat(page, []);
  await page.click('#promptPlus');
  await page.click('#editMode');
  for (const text of ['Add a boat', 'Add a campfire', 'Füge ein Boot hinzu', 'Füge ein Lagerfeuer hinzu']) {
    await page.fill('#gamePrompt', text);
    await expect(page.locator('#previewPrompt')).toHaveText('Preview locally');
    await page.press('#gamePrompt', 'Enter');
    await expect(page.locator('#applyPrompt')).toBeEnabled();
    await page.click('#cancelPrompt');
  }
  expect(posts).toEqual([{ key }]);
});

test('one-request Pine Island walkthrough waits for consent and preserves the original game', async ({ page }) => {
  const posts = [];
  const groups = ['lighthouse-small-v1', 'palm-tree-v1'].map(assetId => ({ ...tree, kind: 'asset', assetId }));
  await page.route('**/api/**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    const body = route.request().postDataJSON();
    posts.push(body);
    return route.fulfill({ json: body.key ? { token } : { plan: { reply: 'Two models.', groups, commands: [] } } });
  });
  await page.goto('./#test-openai');
  await expect(page.locator('#aiKey')).toBeEnabled();
  await expect(page.locator('#aiSingle')).toBeChecked();
  expect(posts).toEqual([]);
  const before = await authored(page);
  expect(before.gameplay.length).toBeGreaterThan(0);
  await page.fill('#aiKey', key);
  await page.click('#aiEnable');
  const text = 'Add a lighthouse and a palm tree';
  await expect(page.locator('#gamePrompt')).toHaveValue(text);
  await expect(page.locator('#previewPrompt')).toHaveText('Preview with OpenAI');
  await page.press('#gamePrompt', 'Enter');
  expect(posts).toEqual([{ key, single: true }]);
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(await authored(page)).toEqual(before);
  await page.click('#applyPrompt');
  expect((await authored(page)).scenery.map(item => item.assetId)).toEqual(groups.map(g => g.assetId));
  await page.click('#undoPrompt');
  expect(await authored(page)).toEqual(before);
  expect(posts.filter(p => p.prompt)).toEqual([request(text)]);
});

test('yes after a clarification includes only the last exchange and stages a reversible scene', async ({ page }) => {
  const text = 'Add a house and a river with trees';
  const question = 'I can add the house and trees, but a river isn’t a supported decorative object. Would you like a blue custom water feature instead?';
  const groups = [
    { ...tree, kind: 'house' },
    { ...tree, kind: 'custom', parts: [
      { shape: 'box', color: '#2266ff', x: 0, y: .05, z: 0, width: .7, height: .1, depth: 2 },
    ] },
    { ...tree, count: 3 },
  ];
  const posts = await openChat(page, [answer('Would you like a lighthouse?'), answer(question),
    { reply: 'A house, blue water and three trees.', groups, commands: [] }]);
  await ask(page, posts, 'Any ideas for the coast?');
  await expect(page.locator('#chatHistory')).toContainText('Would you like a lighthouse?');
  await page.fill('#gamePrompt', '> ' + text);
  await expect(page.locator('#gamePrompt')).toHaveValue(text);
  await page.click('#previewPrompt');
  await expect(page.locator('#chatHistory')).toContainText(question);
  expect(posts[2]).toEqual(request(text));
  const before = await authored(page);
  await page.fill('#gamePrompt', 'yes');
  await expect(page.locator('#includeContext')).toBeChecked();
  await expect(page.locator('#contextNotice')).toContainText('Uncheck');
  const expected = 'Previous request: ' + text + '\nAssistant: ' + question + '\nCurrent request: yes';
  await expect(page.locator('#contextPreview')).toBeVisible();
  expect(await page.textContent('#contextPreview')).toBe(expected);
  await ask(page, posts, 'yes');
  expect(posts[3]).toEqual(request(expected));
  await expect(page.locator('#promptStatus')).toContainText('1 decorative river');
  await expect(page.locator('#applyPrompt')).toBeEnabled();
  expect(await authored(page)).toEqual(before);
  await page.click('#applyPrompt');
  expect((await authored(page)).scenery.map(o => o.kind)).toEqual(['house', 'custom', 'tree', 'tree', 'tree']);
  await page.fill('#gamePrompt', 'yes');
  await expect(page.locator('#includeContext')).not.toBeChecked();
  await page.click('#undoPrompt');
  expect(await authored(page)).toEqual(before);
});

test('German answers, explicit opt-out, unrelated edits and Clear chat honor visible context', async ({ page }) => {
  const first = 'Welche Ideen hast du?', reply = 'Soll ich eine Palme hinzufügen?';
  const posts = await openChat(page, [answer(reply), answer('Möchtest du einen zweiten Baum?'), answer(reply), answer('Was genau?')]);
  await ask(page, posts, first);
  await expect(page.locator('#chatHistory')).toContainText(reply);
  const box = page.locator('#includeContext');
  for (const text of ['Yes, please!', 'Do it.', 'Go ahead', 'Die erste Option', 'Ja, bitte!']) {
    await page.fill('#gamePrompt', text);
    await expect(box).toBeChecked();
  }
  for (const text of ['No enemies', 'Yes, add a guard', 'Ja und baue eine Hütte', '']) {
    await page.fill('#gamePrompt', text);
    await expect(box).not.toBeChecked();
    await expect(page.locator('#contextPreview')).toBeHidden();
  }
  await ask(page, posts, 'Ja, bitte!');
  expect(posts[2]).toEqual(request('Previous request: ' + first + '\nAssistant: ' + reply + '\nCurrent request: Ja, bitte!'));
  await expect(page.locator('#chatHistory')).toContainText('Möchtest du einen zweiten Baum?');
  await page.fill('#gamePrompt', 'ja');
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(page.locator('#contextPreview')).toBeHidden();
  await ask(page, posts, 'ja bitte');
  expect(posts[3]).toEqual(request('ja bitte'));
  await expect(page.locator('#gamePrompt')).toHaveValue('');
  await page.fill('#gamePrompt', 'ja');
  await expect(box).toBeChecked();
  await page.click('#clearChat');
  await expect(page.locator('#contextOption')).toBeHidden();
  await expect(page.locator('#contextPreview')).toBeEmpty();
  await ask(page, posts, 'ja');
  expect(posts[4]).toEqual(request('ja'));
});

test('a long exchange can be reviewed and omitted before sending the current reply alone', async ({ page }) => {
  const posts = await openChat(page, [answer('A tree near the river. '.repeat(15) + 'Should I add it?'), answer('Ready.')]);
  await ask(page, posts, 'How could I decorate the forest?');
  await expect(page.locator('#chatHistory')).toContainText('Should I add it?');
  await page.fill('#gamePrompt', 'yes');
  await expect(page.locator('#includeContext')).toBeChecked();
  await expect(page.locator('#contextNotice')).toContainText('400 characters');
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  expect((await page.textContent('#contextPreview')).length).toBeGreaterThan(400);
  expect(posts).toHaveLength(2);
  await page.uncheck('#includeContext');
  await expect(page.locator('#previewPrompt')).toBeEnabled();
  await ask(page, posts, 'yes');
  expect(posts.at(-1)).toEqual(request('yes'));
});

test('pasted blockquotes become visible plain prompts and quoted keys never enter drafts or a request', async ({ page }) => {
  const posts = [];
  await page.route('**/api/**', route => {
    if (route.request().method() === 'POST') posts.push(route.request().url());
    return route.fulfill({ json: { available: false } });
  });
  await page.goto('./');
  const prompt = 'Add a lighthouse and make the Fidget Spinner launch me straight up.';
  const first = page.locator('#firstIdea'), input = page.locator('#gamePrompt');
  await first.fill('> ' + key);
  await expect(first).toHaveValue('');
  await expect(page.locator('#ideaWarning')).toBeVisible();
  await first.fill('> ' + prompt);
  await expect(first).toHaveValue(prompt);
  await first.press('Enter');
  await expect(page.locator('#launchTip')).toBeVisible();
  await expect(input).toHaveValue(prompt);
  await page.click('#cancelPrompt');
  for (const plain of ['Compare A > B', '> 2 objects', '> my quote\nkeep the second line']) {
    await input.fill(plain);
    await expect(input).toHaveValue(plain);
  }
  await input.fill('> Add a lighthouse\n> ' + key);
  await expect(input).toHaveValue('');
  await expect(page.locator('#promptStatus')).toContainText('API key');
  await input.fill('> ' + prompt);
  await expect(input).toHaveValue(prompt);
  await input.press('Enter');
  await expect(page.locator('#launchTip')).toBeVisible();
  expect(posts).toEqual([]);
});

test('a delegated design can recover from a lost question without billing again or applying a partial draft', async ({ page }) => {
  const brief = 'add a house a river and trees and also a bridge';
  const style = 'I can propose a house, decorative river, three trees, and a bridge. What kind of house and bridge would you like?';
  const posts = await openChat(page, [answer(style), answer('What would you like me to add or change in your game?')]);
  const initial = await authored(page);
  await ask(page, posts, brief);
  await expect(page.locator('#chatHistory')).toContainText(style);
  await ask(page, posts, 'u decide');
  expect(posts.at(-1)).toEqual(request('Previous request: ' + brief + '\nAssistant: ' + style + '\nCurrent request: u decide'));
  await expect(page.locator('#promptStatus')).toContainText('Using local defaults');
  await expect(page.locator('#promptStatus')).toContainText('1 decorative river, 3 trees, 1 decorative bridge');
  expect(await authored(page)).toEqual(initial);
  await page.click('#applyPrompt');
  expect((await authored(page)).scenery.map(o => o.kind)).toEqual(['house', 'custom', 'tree', 'tree', 'tree', 'custom']);
  await expect(page.locator('.scenery-chip')).toHaveText(['House 1', 'River 2', 'Tree 3', 'Tree 4', 'Tree 5', 'Bridge 6']);
  await page.click('#undoPrompt');
  expect(await authored(page)).toEqual(initial);
  expect(posts).toHaveLength(3);
});

test('a supported bridge and a fresh small house survive unsupported and mismatched provider answers', async ({ page }) => {
  const brief = 'add a house a tree and a bridge no questions just add it';
  const posts = await openChat(page, [
    answer('I can propose the house and tree, but a bridge isn’t available as a supported decoration. Would you like a decorative house and tree instead?'),
    answer('Would you like a decorative house and tree instead?'),
    { reply: 'Here are both.', groups: [{ ...tree, kind: 'house' }, tree], commands: ['Night'] },
    { reply: 'Here is the house.', groups: [{ ...tree, kind: 'house' }], commands: [] },
  ]);
  const before = await authored(page);
  await ask(page, posts, brief);
  await expect(page.locator('#promptStatus')).toContainText('1 decorative bridge');
  await page.click('#applyPrompt');
  await expect(page.locator('.scenery-chip')).toHaveText(['House 1', 'Tree 2', 'Bridge 3']);
  await page.click('#undoPrompt');
  await ask(page, posts, 'What could you add instead?');
  await expect(page.locator('#chatHistory')).toContainText('Would you like a decorative house');
  await page.fill('#gamePrompt', 'u decide');
  await expect(page.locator('#includeContext')).toBeChecked();
  const tiny = 'Add a small house';
  for (const reason of ['other actions', 'differed from your request']) {
    await ask(page, posts, tiny);
    await expect(page.locator('#promptStatus')).toContainText(reason);
    expect(posts.at(-1)).toEqual(request(tiny));
    await page.click('#applyPrompt');
    const after = await authored(page);
    expect(after.scenery).toMatchObject([{ kind: 'house', scale: .7 }]);
    expect(after.lighting).toEqual(before.lighting);
    await page.click('#undoPrompt');
  }
  await page.fill('#gamePrompt', brief);
  await page.click('#localPreview');
  await page.click('#applyPrompt');
  await page.fill('#gamePrompt', 'Make the bridge red');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  expect((await authored(page)).scenery[2].color).toBe('#ff0000');
  expect(posts).toHaveLength(5);
});
