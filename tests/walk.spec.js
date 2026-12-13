import { test, expect } from '@playwright/test';
import { advanced, roomFile, scanFile } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';
import { analyzeWalk, chaseCamera, WalkPlayer } from '../src/walk.js';
import { BoxGeometry, Mesh, PerspectiveCamera, Vector3 } from 'three';

test('scan walk: supported spawn, gravity, movement, wall, respawn and editor', async ({ page }) => {
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#walkStatus')).toContainText('2 walkable candidates');
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
  await advanced(page, 'walkPanel');
  await page.locator('#walkSurfaces').check();
  await page.locator('#walkColliders').check();
  await page.locator('#walkBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('WALK TEST');
  await expect(page.locator('#sceneCanvas')).toBeFocused();
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  const start=await page.evaluate(()=>window.agcDebug.walk.player.position.toArray());
  expect(start[1]).toBeCloseTo(0,2); // import normalization grounds the scan, not an artificial plane
  await page.keyboard.down('Space');
  await expect.poll(() => page.evaluate(() => window.agcDebug.walk.player.position.y)).toBeGreaterThan(start[1] + 0.35);
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  await page.keyboard.down('Space'); // A held key repeats even after landing.
  const peakAfterRepeat = await page.evaluate(() => new Promise(resolve => {
    const player = window.agcDebug.walk.player;
    let peak = player.position.y;
    let frames = 0;
    function sample() {
      peak = Math.max(peak, player.position.y);
      if (++frames < 5) requestAnimationFrame(sample);
      else resolve(peak);
    }
    requestAnimationFrame(sample);
  }));
  await page.keyboard.up('Space');
  expect(peakAfterRepeat).toBeCloseTo(start[1], 2);
  await page.keyboard.down('d');
  await expect.poll(async()=>page.evaluate(()=>window.agcDebug.walk.player.position.x)).toBeGreaterThan(start[0]+0.5);
  await expect.poll(async()=>page.evaluate(()=>window.agcDebug.walk.player.position.x), {timeout:30000}).toBeGreaterThan(-0.4);
  // Deterministic sustained pressure uses the same controller step as production.
  await page.evaluate(()=>{ for(let i=0;i<600;i++) window.agcDebug.walk.player.step(1/120,1,0); });
  await page.keyboard.up('d');
  const blocked=await page.evaluate(()=>window.agcDebug.walk.player.position.toArray());
  expect(blocked[0]).toBeLessThan(-0.28);
  expect(blocked[0]).toBeGreaterThan(-0.4);
  expect(blocked[1]).toBeCloseTo(start[1],2);
  await page.locator('#walkRespawn').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#sceneCanvas')).toBeFocused();
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  const reset=await page.evaluate(()=>window.agcDebug.walk.player.position.toArray());
  expect(reset[0]).toBeCloseTo(start[0],2);
  await page.screenshot({path:test.info().outputPath('walk.png')});
  await page.keyboard.press('Escape');
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
  await advanced(page, 'objectPanel');
  const y=page.locator('[data-vector="position"][data-axis="y"]');
  await y.fill('4'); await y.press('Tab');
  await expect(page.locator('#walkStatus')).toContainText('Scene changed');
  await page.locator('#walkBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
  await page.locator('#walkRebuild').click();
  await page.locator('#walkBtn').click();
  await expect(page.locator('#walkTelemetry')).toContainText('grounded');
  expect(await page.evaluate(()=>window.agcDebug.walk.player.position.y)).toBeCloseTo(6,2);
  await page.locator('#walkBtn').click();
  await page.locator('#addBoxBtn').click();
  await expect(page.locator('#objectCount')).toHaveText('2');
  expect(errors).toEqual([]);
});

test('no support or headroom refuses walk without breaking editor; thresholds invalidate analysis', async ({page})=>{
  await page.goto('/');
  await page.locator('#walkBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
  await page.locator('#fileInput').setInputFiles(scanFile([-2,0,0,2,0,0,2,3,0],[0,1,2]));
  await expect(page.locator('#walkStatus')).toContainText('No safe spawn');
  await page.locator('#walkBtn').click();
  await expect(page.locator('#sceneStatus')).toHaveText('EDITOR MODE');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await expect(page.locator('#walkStatus')).toContainText('Spawn found.');
  await expect(page.locator('.inspector')).toHaveJSProperty('inert', false);
  await advanced(page, 'walkPanel');
  await page.locator('#walkSlope').fill('80'); await page.locator('#walkSlope').press('Tab');
  await page.locator('#walkRebuild').click();
  await expect(page.locator('#walkStatus')).toContainText('Use slope 0–50');
});

test('analysis rejects unsafe headroom and complexity; slopes and area are configurable', async () => {
  const THREE = await import('three');
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8,8));
  floor.rotation.x=-Math.PI/2; root.add(floor);
  const ceiling=floor.clone(); ceiling.position.y=1; ceiling.rotation.x=Math.PI/2; root.add(ceiling);
  const entries=[{root,kind:'model'}];
  expect(analyzeWalk(entries).spawn).toBeNull();
  root.remove(ceiling);
  expect(analyzeWalk(entries).spawn).not.toBeNull();
  floor.rotation.x=-Math.PI/2+Math.PI/6;
  expect(analyzeWalk(entries,{slope:20}).candidates).toHaveLength(0);
  expect(analyzeWalk(entries,{slope:40}).candidates).toHaveLength(2);
  expect(analyzeWalk(entries,{minArea:100}).candidates).toHaveLength(0);
  floor.geometry=new THREE.PlaneGeometry(8,8,225,225);
  expect(()=>analyzeWalk(entries)).toThrow('100,000 triangles');
});

test('landing beside a shared triangle edge does not launch the player sideways', () => {
  const data = analyzeWalk(scanEntries(floorMesh()));
  const player = new WalkPlayer(data);
  // Land one millimetre off the diagonal of a level floor after a two-metre drop.
  player.position.set(0.001, 2, 0);
  for (let i = 0; i < 120; i++) player.step(1 / 120);
  expect(player.grounded).toBe(true);
  expect(player.position.y).toBeCloseTo(0, 2);
  expect(player.position.x).toBeCloseTo(0.001, 2);
  expect(player.position.z).toBeCloseTo(0, 2);
});

test('a stationary player holds position on a walkable incline and can still jump', () => {
  const ramp = floorMesh(20, 20);
  ramp.rotation.x += Math.PI / 6;
  const player = new WalkPlayer(analyzeWalk(scanEntries(ramp)));
  for (let i = 0; i < 120; i++) player.step(1 / 120);
  expect(player.grounded).toBe(true);
  const start = player.position.clone();
  for (let i = 0; i < 1200; i++) player.step(1 / 120);
  expect(player.position.distanceTo(start)).toBeLessThan(0.001);
  player.step(1 / 120, 0, 0, true);
  expect(player.grounded).toBe(false);
  expect(player.position.y).toBeGreaterThan(start.y);
});

test('mirroring a scan horizontally preserves the floor, while flipping it upside down does not', () => {
  const entries = scanEntries(floorMesh());
  for (const axis of ['x', 'z', 'y']) {
    entries[0].root.scale.set(1, 1, 1);
    entries[0].root.scale[axis] = -1;
    const data = analyzeWalk(entries);
    if (axis === 'y') expect(data.spawn).toBeNull();
    else expect(data.validateSpawn(data.spawn).valid).toBe(true);
  }
});

test('walk analysis rejects offsets beyond the precision of its spatial grid', () => {
  const farFloor = floorMesh(8, 8, 0, 2 ** 54);
  expect(() => analyzeWalk(scanEntries(farFloor))).toThrow('Walk coordinates are too large');
});

test('the camera sees the first pickup, pulls inside walls and ceilings and eases back', () => {
  const foot = new Vector3(0, .04, 0), camera = new PerspectiveCamera(42, 1.5, .03, 500);
  const aim = scene => chaseCamera(analyzeWalk(scene));
  const follow = aim(scanEntries(floorMesh(20, 20)));
  expect(follow(camera, foot, 0)).toBe(true);
  camera.updateMatrixWorld();
  const top = new Vector3(0, 1.84, 0).project(camera);
  const star = new Vector3(0, .49, -2.25).project(camera);
  expect(star.y).toBeGreaterThan(top.y);
  const wall = new Mesh(new BoxGeometry(5, 6, .04));
  wall.position.set(0, 3, .65);
  const constrained = aim(scanEntries(floorMesh(20, 20), wall));
  expect(constrained(camera, foot, 0)).toBe(false);
  expect(camera.position.z).toBeLessThan(.6);
  const justOutside = new Vector3(0, .04, 1);
  const previous = camera.position.z;
  constrained(camera, justOutside, .016);
  expect(camera.position.z - justOutside.z).toBeLessThan(previous + .1);
  for (let i = 0; i < 60; i++) constrained(camera, justOutside, .016);
  expect(camera.position.z).toBeCloseTo(5.1);
  const roof = floorMesh(20, 20, 0, 2.3);
  for (const angle of [Math.PI / 2, -Math.PI / 2]) {
    roof.rotation.x = angle;
    const low = aim(scanEntries(floorMesh(20, 20), roof));
    expect(low(camera, foot, 0)).toBe(false);
    expect(camera.position.y).toBeLessThan(2.3);
    expect(camera.position.y).toBeGreaterThan(1.48);
  }
});
