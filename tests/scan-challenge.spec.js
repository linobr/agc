import { expect, test } from '@playwright/test';
import { Group, Mesh, PlaneGeometry, Vector3 } from 'three';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { scanAction } from '../src/scan-actions.js';
import { GameSession } from '../src/gameplay.js';
import { inspectGameReadiness } from '../src/game-readiness.js';
import { scanFile } from './fixture.js';

function room(height, table=false, width=12) {
  const root = new Group();
  function plane(width,y,flip=false) {
    const mesh=new Mesh(new PlaneGeometry(width,width));
    mesh.rotation.x=flip ? Math.PI/2 : -Math.PI/2;
    mesh.position.y=y;
    root.add(mesh);
  }
  plane(width,0);
  if(height) plane(width,height,true);
  if(table) plane(1,.75);
  const walk=analyzeWalk([{kind:'model',root}]);
  walk.spawn=new Vector3(0,.04,width/3);
  expect(walk.validateSpawn(walk.spawn).valid).toBe(true);
  return {walk,definitions:[],scenery:[]};
}

function play(state, change, reaction) {
  const spawn = new Vector3().fromArray(change.spawnChange.spawn);
  const walk = {...state.walk,spawn};
  expect(walk.validateSpawn(spawn).valid).toBe(true);
  const player = new WalkPlayer(walk,change.definitions);
  const game = new GameSession(change.definitions,()=>0);
  const pad = change.definitions[0];
  const heading = new Vector3().fromArray(pad.position).sub(spawn).setY(0).normalize();
  let picked;
  // Begin walking on the first tick, as when holding a key while Game Test opens.
  for (let step=0;step<700 && !game.won;step++) {
    const sign = picked!==undefined && step>=picked+reaction ? -1 : 1;
    player.step(1/120,heading.x*sign,heading.z*sign);
    game.tick(player.position,1/120,walk,player.grounded);
    if (picked===undefined && game.collected.size) {
      expect(player.grounded).toBe(false);
      expect(player.launchVersion).toBe(1);
      picked=step;
    }
  }
  expect(game.won).toBe(true);
  expect(player.launchVersion).toBe(1);
  expect(player.respawnVersion).toBe(1);
}

test('a room keeps its star above head height and below the ceiling, open air keeps a tall jump',()=>{
  for (const height of [2.4,2.76,undefined]) {
    const state=room(height), original=state.walk.spawn.clone();
    const change=scanAction(state,{point:new Vector3(),label:'Spinner'},'challenge');
    expect(state.walk.spawn).toEqual(original);
    expect(state.definitions).toEqual([]);
    const star=change.definitions[1];
    expect(star.position[1]-star.size[1]/2).toBeGreaterThan(1.8);
    if (height) expect(star.position[1]+star.size[1]/2).toBeLessThan(height);
    else expect(star.position[1]).toBeCloseTo(3.65);
    for (const reaction of [0,36]) play(state,change,reaction);
  }
});

test('a blocked first choice beside a tabletop item falls back to a playable nearby site',()=>{
  const state=room(2.76,true);
  // The nearest available floor sample at z=.8 overlaps the decoration.
  state.scenery.push({kind:'flower',scale:.5,position:[0,0,1]});
  const change=scanAction(state,{point:new Vector3(0,.75,0),label:'Spinner'},'challenge');
  const [x,y,z]=change.definitions[0].position;
  expect(Math.hypot(x,z)).toBeLessThanOrEqual(1.151);
  expect(z).toBeLessThan(.8);
  expect(y).toBeCloseTo(.12);
  expect(change.summary).toContain('Trigger moved');
  play(state,change,20);
});

test('no challenge is offered with too little headroom or no safe start',()=>{
  for (const state of [room(2.24),room(2.76,false,2)]) {
    const original=state.walk.spawn.clone();
    expect(()=>scanAction(state,{point:new Vector3(),label:'Spinner'},'challenge')).toThrow(/No clear jump/);
    expect(state.walk.spawn).toEqual(original);
    expect(state.definitions).toEqual([]);
  }
});

test('a high door marker chooses ground on the visible side and respects intervening walls',()=>{
  const state=room(2.76);
  const pick={label:'Door',point:new Vector3(0,1.7,0),normal:new Vector3(0,0,1)};
  const change=scanAction(state,pick,'checkpoint');
  const [x,y,z]=change.definitions[0].position;
  expect(z).toBeGreaterThan(0);
  expect(y).toBeLessThan(1);
  expect(Math.hypot(x,z)).toBeLessThan(.46);
  expect(change.summary).toContain('Trigger moved');
  state.walk.cameraClearance=()=>0;
  expect(()=>scanAction(state,pick,'checkpoint')).toThrow(/No clear standing/);
});

const readiness = (walkData, definitions, extra = {}) => inspectGameReadiness(definitions,
  { hasScan:true, hasWalkData:true, hasSpawn:true, walkData, ...extra });

test('readiness verifies an airborne pickup and return once, then rechecks edits and rebuilt collisions', () => {
  const state = room();
  const { definitions, spawnChange } = scanAction(state, { point:new Vector3(), label:'Spinner' }, 'challenge');
  const [pad, star, goal] = definitions;
  star.name = 'Renamed prize';
  const spawn = new Vector3().fromArray(spawnChange.spawn);
  let probes = 0;
  const walk = { ...state.walk, spawn, nearby(p) { probes++; return state.walk.nearby(p); } };
  const ready = () => readiness(walk,definitions);
  const warning = () => expect(ready().notes).toContainEqual({
    objectId:star.id, message:expect.stringContaining('No standing position'),
  });
  expect(ready()).toEqual({ blockers:[], notes:[] });
  const once = probes;
  expect(once).toBeGreaterThan(0);
  expect(once).toBeLessThanOrEqual(1400);
  expect(ready().notes).toEqual([]);
  expect(probes).toBe(once);

  const height = star.position[1];
  star.position[1] = 9;
  warning();
  expect(probes).toBeGreaterThan(once);
  star.position[1] = height;
  expect(ready().notes).toEqual([]);
  pad.enabled = false;
  warning();
  pad.enabled = true;
  pad.position[1] += .8;
  warning();
  pad.position[1] -= .8;
  goal.position[1] += 5;
  warning();
  expect(ready().notes.some(n => n.objectId === goal.id)).toBe(true);
  goal.position[1] -= 5;
  spawn.x += .75;
  warning();
  spawn.x -= .75;
  expect(ready().notes).toEqual([]);

  // The same item coordinates are unreachable under a new low ceiling.
  const lower = { ...room(2.4).walk, spawn };
  expect(readiness(lower,definitions).notes.some(n => n.objectId === star.id)).toBe(true);
  expect(readiness(walk,definitions,{ scenery:[{ id:'plant',kind:'flower',position:[0,0,0],scale:1 }] })
    .notes.some(n => n.sceneryId === 'plant')).toBe(true);
});

test('an applied jump challenge remains Ready to play after saving and reopening its scan', async ({ page }) => {
  const file = scanFile([-12,0,-12, -12,0,12, 12,0,12, 12,0,-12],[0,1,2,0,2,3]);
  await page.route('**/agc/api/vision', route => route.fulfill({ json:route.request().method()==='GET'
    ? {available:true} : {results:[{ label:'toy train', score:.87, view:0, box:[.26,.24,.36,.34] }]} }));
  await page.goto('./');
  await page.setInputFiles('#fileInput',file);
  await page.fill('#gamePrompt','Turn the toy train in my scan into a jump challenge');
  await page.press('#gamePrompt','Enter');
  await page.click('#itemPreview');
  await page.click('#applyPrompt');
  const check = async () => {
    await expect(page.locator('#playState')).toHaveText('Ready to play');
    await expect(page.locator('#gameReadinessMessages')).toBeEmpty();
    await expect(page.locator('#exportPlayableBtn')).toBeEnabled();
  };
  await check();
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  const path = test.info().outputPath('jump.agc');
  await (await download).saveAs(path);
  await page.reload();
  await page.setInputFiles('#projectInput',path);
  await page.setInputFiles('#projectScanInput',file);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await check();
});

test('a moving or stationary enemy must not intercept the verified jump and return', async () => {
  const { verifiedJumpPickup } = await import('../src/jump-verification.js');
  const { createEnemy } = await import('../src/enemies.js');
  const state = room(2.76);
  const { definitions, spawnChange } = scanAction(state, { point:new Vector3(), label:'Toy' }, 'challenge');
  const [pad, star] = definitions;
  const spawn = new Vector3().fromArray(spawnChange.spawn);
  const walk = {...state.walk,spawn};
  for (const kind of ['guard','patrol']) {
    const enemy = createEnemy([4,.6,3],kind);
    const game = [...definitions,enemy];
    expect(verifiedJumpPickup(walk,game,star)).toBe(true);
    enemy.position = [(pad.position[0]+spawn.x)/2,.6,(pad.position[2]+spawn.z)/2];
    enemy.radius = .25;
    expect(verifiedJumpPickup(walk,game,star)).toBe(false);
  }
});
