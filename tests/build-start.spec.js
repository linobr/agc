import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three';
import { prepareBuild } from '../src/build-layer.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';
import { scanFile } from './fixture.js';

function corridor(open = false) {
  // The automatic start (-2, .04, 2) fits the player but not a portal.
  // The corridor widens beyond z = -2 on the same two floor triangles.
  const vertices = [-6,0,-6, -6,0,6, 6,0,6, 6,0,-6], indices = [0,1,2,0,2,3];
  function wall(x, z, endX, endZ) {
    const i = vertices.length / 3;
    vertices.push(x,0,z, x,2.4,z, endX,2.4,endZ, endX,0,endZ);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  for (const x of [-2.45,-1.55]) wall(x,6,x,-2);
  for (const x of [-6,6]) wall(x,6,x,-6);
  wall(-6,6,6,6);
  if (!open) wall(-6,-6,6,-6);
  return { vertices, indices };
}

function scene(open = false) {
  const { vertices, indices } = corridor(open);
  const floor = new BufferGeometry();
  floor.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  floor.setIndex(indices);
  const entries = scanEntries(new Mesh(floor));
  const walk = analyzeWalk(entries);
  return { entries, walk, walkSettings:{ spawnMode:'auto', spawn:walk.spawn.toArray(), stepHeight:.2 } };
}

const island = { kind:'island', large:true, direction:'front' };

test('initial search can use open ground when both triangle centres are blocked', () => {
  const floor = scanEntries(floorMesh(12,12));
  const obstacles = [-2, 2].map(x => {
    const root = new Mesh(new BoxGeometry(1, 2, 1));
    root.position.set(x, 1, -x);
    return { root, kind:'primitive', bodyType:'static' };
  });
  const walk = analyzeWalk([...floor, ...obstacles]);
  expect(walk.candidates).toHaveLength(2);
  expect(walk.validateSpawn(walk.spawn).valid).toBe(true);
  expect(walk.spawn.y).toBeCloseTo(.04);
  expect(walk.autoSpawn).toEqual(walk.spawn);
});

test('a blocked start gets a nearby, verified route proposal on its floor', async () => {
  const state = scene(), { walk } = state;
  const original = walk.spawn.clone();
  const { spawnChange, construction } = await prepareBuild(island, state);
  const proposed = new Vector3(...spawnChange.spawn);
  expect(spawnChange.spawnMode).toBe('manual');
  expect(proposed.distanceTo(original)).toBeCloseTo(1.5);
  expect(walk.validateSpawn(proposed)).toMatchObject({ valid:true, regionId:walk.activeRegion.id });
  expect(construction.objects.filter(o => o.portal)).toHaveLength(2);
  expect(construction.waypoints[0]).toEqual(spawnChange.spawn);
  expect(construction.waypoints.at(-1)[2]).toBeLessThan(-6);
  expect(walk.spawn).toEqual(original);
  expect(state.walkSettings).toMatchObject({ spawnMode:'auto', spawn:original.toArray() });
  expect(state.entries).toHaveLength(1);
  expect(walk.bridgePath).toBeUndefined();
  const reserved = { kind:'tree', scale:1, position:spawnChange.spawn };
  const other = await prepareBuild(island, { ...state, scenery:[reserved] });
  expect(new Vector3(...other.spawnChange.spawn).distanceTo(proposed)).toBeGreaterThan(1);
});

test('keep working, manual, routed and guided starts, and respect cancellation', async () => {
  const direct = await prepareBuild(island, scene(true));
  expect(direct.spawnChange).toBeUndefined();
  const state = scene(), point = state.walk.spawn.toArray();
  for (const locked of [
    { walkSettings:{ spawnMode:'manual', spawn:point } },
    { route:[point, [0,0,0]] },
    { walk:{ ...state.walk, bridgePath:[point, [0,0,0]] } },
  ]) {
    await expect(prepareBuild(island, { ...state, ...locked })).rejects.toThrow(/round trip/);
  }
  const controller = new AbortController();
  await expect(prepareBuild(island, state, {
    signal:controller.signal, progress:() => controller.abort(),
  })).rejects.toMatchObject({ name:'AbortError' });
  expect(state.walk.spawn.toArray()).toEqual(point);
  expect(state.entries).toHaveLength(1);
});

async function save(page) {
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  return JSON.parse(await readFile(await (await download).path(), 'utf8'));
}

test('new start and portal apply, undo, redo and reopen as one edit', async ({ page }) => {
  const { vertices, indices } = corridor();
  const file = scanFile(vertices, indices);
  await page.goto('./');
  await page.setInputFiles('#fileInput',file);
  await expect(page.locator('#walkStatus')).toContainText('Spawn found');
  const before = await save(page);
  const preview = async () => {
    await page.fill('#gamePrompt','Add a big island with a bridge in front and a tree');
    await page.click('#previewPrompt');
    await expect(page.locator('#applyPrompt')).toHaveText('Move start and use portal');
    await expect(page.locator('#promptStatus')).toContainText('Move the player start');
  };
  await preview();
  expect((await save(page)).walk).toEqual(before.walk);
  await page.click('#cancelPrompt');
  expect((await save(page)).objects).toEqual(before.objects);
  await preview();
  await page.click('#applyPrompt');
  const built = await save(page);
  expect(built.walk.spawnMode).toBe('manual');
  expect(built.walk.spawn).not.toEqual(before.walk.spawn);
  expect(built.scenery).toHaveLength(1);
  expect(built.editor.bridgePath[0]).toEqual(built.walk.spawn);
  await page.click('#undoPrompt');
  const undone = await save(page);
  expect(undone.walk).toEqual(before.walk);
  expect(undone.objects).toEqual(before.objects);
  expect(undone.scenery).toBeUndefined();
  expect(undone.editor.bridgePath).toBeUndefined();
  await page.click('#redoPrompt');
  const redone = await save(page);
  expect(redone.walk).toEqual(built.walk);
  expect(redone.editor.bridgePath).toEqual(built.editor.bridgePath);
  await page.reload();
  await page.setInputFiles('#projectInput', { name:'bridge.agc', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(redone)) });
  await page.locator('#chooseProjectScan').waitFor();
  await page.setInputFiles('#projectScanInput',file);
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await page.click('#walkBtn');
  await expect(page.locator('#followPath')).toBeEnabled();
  await expect(page.locator('#followPath')).toHaveText('Follow path');
});
