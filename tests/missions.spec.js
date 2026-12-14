import { openPromptMenu } from './fixture.js';
import { test, expect } from '@playwright/test';
import { Vector3 } from 'three';
import { analyzeWalk } from '../src/walk.js';
import { GameSession } from '../src/gameplay.js';
import { matchesRoute } from '../src/starter-game.js';
import { designMission, localMission, missions } from '../src/missions.js';
import { validMission } from '../src/prompt-plan.mjs';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function scene() {
  const walk = analyzeWalk(scanEntries(floorMesh(24,24)));
  walk.spawn = new Vector3(0,.04,0);
  walk.activeRegion = walk.regions[0];
  return { walk, definitions: [], presentation: { lighting: 'studio', background: 'light', exposure: 1 } };
}

test('local missions produce complete, replayable games with pickup-controlled enemies', () => {
  for (const { name, text, plan } of missions) {
    expect(localMission(name)).toEqual(plan);
    expect(localMission(text)).toEqual(plan);
    expect(localMission(text + ' Add a second guard')).toBeNull();
    const state = scene();
    const game = designMission(plan, state);
    expect(state.definitions).toEqual([]);
    expect(state.presentation.lighting).toBe('studio');
    expect(game.timeLimit).toBe(plan.seconds);
    expect(matchesRoute(game.route, state.walk.spawn, game.definitions)).toBe(true);
    expect(game.definitions.some(o => o.type === 'checkpoint')).toBe(plan.checkpoint);
    const session = new GameSession(game.definitions);
    const enemies = game.definitions.filter(o => o.type === 'enemy');
    const items = game.definitions.filter(o => o.type === 'collectible');
    for (let i = 0; i < 2; i++) {
      session.restart();
      session.tick(state.walk.spawn);
      expect(session.won).toBe(false);
      for (const [index, e] of plan.enemies.entries())
        expect(session.enabled.get(enemies[index].id)).toBe(e.trigger !== 'activate');
      for (const [j, item] of items.entries()) {
        const pos = new Vector3().fromArray(item.position);
        pos.y -= .7;
        session.tick(pos);
        expect(session.objectives.has(item.name)).toBe(true);
        for (const [index, e] of plan.enemies.entries()) if (j + 1 === e.pickup)
          expect(session.enabled.get(enemies[index].id)).toBe(e.trigger === 'activate');
      }
      session.tick(state.walk.spawn);
      expect(session.won).toBe(true);
    }
  }
  const text = missions[0].text;
  expect(localMission(text.replace('45', '30')).seconds).toBe(30);
  expect(() => localMission(text.replace('45', '601'))).toThrow('10 and 600');
});

test('designs reject hidden fields, invalid references, unbounded arrays and missing routes', () => {
  const plan = missions[1].plan;
  const enemy = plan.enemies[0];
  for (const patch of [{ items: [] }, { items: ['script'] }, { items: Array(6).fill('gem') },
    { seconds: 9 }, { seconds: 10.5 }, { checkpoint: 'true' }, { lighting: 'fog' }, { code: '' },
    { enemies: Array(5).fill(enemy) }, { enemies: [{ ...enemy, pickup: 3 }] },
    { enemies: [{ ...enemy, position: [0,0,0] }] }, { enemies: [{ ...enemy, trigger: 'always' }] }]) {
    expect(validMission({ ...plan, ...patch })).toBe(false);
    expect(() => designMission({ ...plan, ...patch }, scene())).toThrow('collection mission');
  }
  expect(() => designMission(plan, { walk: null })).toThrow('round trip');
});

test('a preview and a single undo restore gameplay, lighting, checkpoints and timer together', async ({page}) => {
  const posts = [];
  page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
  await page.route('**/api/game-prompt', r => r.fulfill({json:{available:true}}));
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  const state = () => page.evaluate(() => ({
    definitions: window.agcDebug.gameplay.editor.definitions,
    timer: document.querySelector('#gameMode').value,
    lighting: document.querySelector('#lightingMode').value,
  }));
  const initial = await state();
  await page.fill('#gamePrompt', 'Add a patrol');
  await openPromptMenu(page);
  await page.click('#missionMode');
  await expect(page.locator('#gamePrompt')).toHaveValue('');
  await page.getByRole('button', {name:'Moonlight escape'}).click();
  await openPromptMenu(page);
  await page.click('#editMode');
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a patrol');
  await page.click('#missionMode');
  await page.click('#promptPlus');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('activated by Star');
  await expect(page.locator('#applyPrompt')).toBeInViewport({ ratio: .99 });
  await expect(page.locator('#cancelPrompt')).toBeInViewport({ ratio: .99 });
  expect(await state()).toEqual(initial);
  await page.click('#cancelPrompt');
  expect(await state()).toEqual(initial);
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const night = await state();
  expect(night).toMatchObject({timer:'60', lighting:'moonlight'});
  await openPromptMenu(page);
  await page.click('#missionMode');
  await page.getByRole('button', {name:'Treasure relay'}).click();
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const relay = await state();
  expect(relay).toMatchObject({timer:'45', lighting:'studio'});
  expect(relay.definitions.some(o => o.type === 'checkpoint')).toBe(true);
  await page.click('#undoPrompt');
  expect(await state()).toEqual(night);
  await page.click('#undoPrompt');
  expect(await state()).toEqual(initial);
  await page.click('#redoPrompt');
  expect(await state()).toEqual(night);
  await page.click('#redoPrompt');
  expect(await state()).toEqual(relay);
  expect(posts).toEqual([]);
});

test('Pine Island has a reachable bridge flag and the mission controls fit a phone screen', async ({page}) => {
  await page.setViewportSize({width:375, height:667});
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#landmarkPlace')).toContainText('Possible bridge');
  await page.fill('#gamePrompt', 'Add a checkpoint at the bridge');
  await page.click('#previewPrompt');
  await expect(page.locator('#promptStatus')).toContainText('Possible bridge');
  await page.click('#applyPrompt');
  const flag = await page.evaluate(() => window.agcDebug.gameplay.editor.definitions.at(-1));
  expect(flag.type).toBe('checkpoint');
  expect(Math.hypot(flag.position[0], flag.position[2])).toBeLessThan(.2);
  await openPromptMenu(page);
  await page.click('#missionMode');
  await page.getByRole('button', {name:'Moonlight escape'}).click();
  await page.click('#previewPrompt');
  await expect(page.locator('#applyPrompt')).toBeInViewport({ ratio: .99 });
  await expect(page.locator('#cancelPrompt')).toBeInViewport({ ratio: .99 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
