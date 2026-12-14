import { advanced, openPromptMenu } from './fixture.js';
import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { createEnemy } from '../src/enemies.js';
import { GameSession } from '../src/gameplay.js';
import { pickupRule } from '../src/pickup-rule.js';

const star = { id: 's', name: 'Star', type: 'collectible', shape: 'star', enabled: true, position: [1, .7, 2], size: [.5,.5,.5], rules: [] };
const guard = createEnemy([4, .6, 1], 'guard');
const other = createEnemy([-4, .6, 1], 'guard');

test('a local pickup rule uses exact IDs, takes effect at contact and resets on restart', () => {
  const base = {definitions:[star,guard,other], route:[[1,2,3]]};
  const plan = pickupRule('Wenn ich den Stern einsammle, deaktiviere die zweite Wache.', base);
  expect(plan.definitions[0].rules[0].action).toEqual({ type:'deactivate', targetId:other.id });
  expect(plan.route).toEqual(base.route);
  expect(star.rules).toHaveLength(0);
  const session = new GameSession(plan.definitions);
  expect(session.enabled.get(other.id)).toBe(true);
  session.tick(new Vector3(1, 0, 2));
  expect(session.enabled.get(guard.id)).toBe(true);
  expect(session.enabled.get(other.id)).toBe(false);
  session.restart();
  expect(session.enabled.get(other.id)).toBe(true);
  expect(() => pickupRule('When I collect the star, disable the guard', base)).toThrow('Several matches');
  expect(() => pickupRule('When I collect the star, disable the third guard', base)).toThrow('No matching');
  expect(() => pickupRule('When I collect the star, disable the second guard', plan)).toThrow('already controls');
  expect(() => pickupRule('When I collect the coin, disable all guards', base)).toThrow();
  expect(() => pickupRule('When I collect the star, disable the second guard and add a coin', base)).toThrow();
  const off = {definitions:[star,{...guard,enabled:false}]};
  const activated = pickupRule('Beim Einsammeln des Sterns aktiviere die Wache', off);
  expect(activated.definitions[0].rules[0].action.type).toBe('activate');
});

test('undo and redo restore whole games, rule targets, route and lighting without model calls', async ({page}) => {
  const posts=[];
  page.on('request', r => { if (r.method()==='POST') posts.push(r.url()); });
  await page.route('**/api/game-prompt', r => r.fulfill({json:{available:true}}));
  await page.goto('./');
  await page.locator('#tryIslandBtn').click();
  const apply = async selector => {
    await openPromptMenu(page);
    await page.locator(selector).click();
    await page.locator('#previewPrompt').click();
    await page.locator('#applyPrompt').click();
  };
  const items = () => page.evaluate(() => window.agcDebug.gameplay.editor.definitions);
  await expect(page.locator('#gameCount')).toHaveText('2/100');
  const original = await items();
  await apply('[data-prompt*="treasure chest and a guard"]');
  const created = await items();
  expect(created.slice(0,3).map(o=>o.shape)).toEqual(['star','coin','chest']);
  await apply('#starSwitch');
  const triggered = await items();
  expect(triggered[0].rules[0].action.targetId).toBe(created.at(-1).id);
  await openPromptMenu(page);
  await page.click('#moreExamples');
  await apply('[data-prompt="Switch to moonlight"]');
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  const undo = page.locator('#undoPrompt'), redo = page.locator('#redoPrompt');
  await undo.click();
  await expect(page.locator('#lightingMode')).toHaveValue('studio');
  expect(await items()).toEqual(triggered);
  await undo.click();
  expect(await items()).toEqual(created);
  await undo.click();
  expect(await items()).toEqual(original);
  await expect(undo).toBeHidden();
  await redo.click(); await redo.click(); await redo.click();
  await expect(redo).toBeHidden();
  expect(await items()).toEqual(triggered);
  await expect(page.locator('#lightingMode')).toHaveValue('moonlight');
  await page.locator('#gameBtn').click();
  await expect(page.locator('#gameMessage')).toContainText('star 1 of 3');
  await page.keyboard.press('Escape');
  await undo.click();
  await apply('[data-prompt="Add a treasure chest"]');
  await expect(redo).toBeHidden();
  await advanced(page, 'gamePanel');
  await page.locator('#addTrigger').click();
  await page.click('#promptTab');
  await expect(undo).toBeHidden();
  expect(posts).toEqual([]);
});

test('time excludes explicit and nested automatic pauses, including messages longer than the trial', async ({page}) => {
  await page.goto('./');
  await page.locator('#tryIslandBtn').click();
  await page.locator('#gameMode').selectOption('30');
  await page.locator('#gameBtn').click();
  await page.waitForFunction(() => window.agcDebug.walk.player?.grounded);
  const time = () => page.evaluate(() => window.agcDebug.gameplay.session.time());
  await page.keyboard.press('p');
  await expect(page.locator('#gameResume')).toBeFocused();
  const frozen = await time();
  await page.keyboard.press('w');
  expect(await time()).toBe(frozen);
  await page.keyboard.press('p');
  await expect(page.locator('#sceneCanvas')).toBeFocused();
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpDialog')).toBeVisible();
  const hidden = value => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable:true, value:hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await hidden(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#helpDialog')).toBeHidden();
  await page.evaluate(() => {
    const session = window.agcDebug.gameplay.session;
    const base = session.clock;
    session.clock = () => base() + 40000;
  });
  expect(await time()).toBeLessThan(30);
  await hidden(false);
  await page.waitForFunction(() => !window.agcDebug.gameplay.session.paused);
  expect(await time()).toBeLessThan(30);
  await expect(page.locator('#gameWin')).toBeHidden();
  await page.evaluate(() => { window.agcDebug.gameplay.session.started -= 31000; });
  await expect(page.locator('#gameWinRestart')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#gameWinExit')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#gameBtn')).toBeFocused();
});

test.describe('touch playtest', () => {
  test.use({ viewport:{width:320,height:568}, hasTouch:true, isMobile:true });
  test('small screens show arrow guidance and reachable pause controls in both orientations', async ({page}) => {
    await page.goto('./');
    await page.locator('#tryIslandBtn').tap();
    await expect(page.locator('#gameCount')).toHaveText('2/100');
    await page.locator('#gameBtn').tap();
    await expect(page.locator('#gameMessage')).toContainText('Hold ↑');
    for (const size of [{width:320,height:568},{width:568,height:320}]) {
      await page.setViewportSize(size);
      await expect(page.locator('#gameHud')).toBeInViewport();
      for (const button of ['#gamePause','#gameSound','#gameRestart','[data-key=w]','[data-key=jump]']) {
        await expect.poll(() => page.locator(button).evaluate(el => {
          const box = el.getBoundingClientRect();
          return box.height >= 34 && document.elementFromPoint(box.x+box.width/2, box.y+box.height/2) === el;
        })).toBe(true);
      }
      await page.locator('#gamePause').tap();
      await expect(page.locator('#pauseDialog')).toBeVisible();
      await page.locator('#gameResume').tap();
    }
  });
});
