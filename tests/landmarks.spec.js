import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { detectLandmarks } from '../src/landmarks.js';
import { analyzeWalk } from '../src/walk.js';
import { scanFile, openPromptMenu } from './fixture.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function box(width, height, depth, x, y, z, name = '') {
  const mesh = new Mesh(new BoxGeometry(width, height, depth));
  mesh.position.set(x, y, z);
  mesh.name = name;
  return mesh;
}

function detect(entries, spawn = new Vector3(0, .04, 3)) {
  const walk = analyzeWalk(entries);
  walk.spawn = spawn;
  expect(walk.validateSpawn(spawn).valid).toBe(true);
  const before = spawn.clone();
  const found = detectLandmarks(entries, walk);
  for (const { point } of found) expect(walk.validateSpawn(point).valid).toBe(true);
  expect(spawn.equals(before)).toBe(true);
  return found;
}

function doorway({ width = 1.2, height = 2.4, lintel = true } = {}) {
  const frame = new Group();
  for (const sign of [-1, 1])
    frame.add(box(2, 3, .16, sign * (1 + width / 2), 1.5, 0));
  if (lintel) frame.add(box(width, 3 - height, .16, 0, (3 + height) / 2, 0));
  return frame;
}

function labelledBridge(nodeName) {
  const { buffer } = scanFile([-5,0,-5, -5,0,5, 5,0,5, 5,0,-5], [0,1,2,0,2,3]);
  const length = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + length));
  json.nodes[0].name = nodeName;
  json.meshes[0].name = 'North_Footbridge_2';
  const chunk = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([chunk, Buffer.alloc((4 - chunk.length % 4) % 4, 32)]);
  const glb = Buffer.concat([buffer.subarray(0, 20), padded, buffer.subarray(20 + length)]);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(padded.length, 12);
  return { name:'scan.glb', mimeType:'model/gltf-binary', buffer:glb };
}

test('GLB labels survive decoding and a transformed scan yields world-space foot positions', async () => {
  const { buffer: glb } = labelledBridge();
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '');
  scene.position.set(4, 2, 1);
  const found = detect([{ kind: 'model', root: scene }], new Vector3(4, 2.04, 4));
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ name:'North Footbridge 2', kind:'bridge', source:'label' });
  expect(found[0].point.distanceTo(new Vector3(4, 2.04, 1))).toBeLessThan(.001);
});

test('GLB import keeps the mesh label under a different node name and places a local checkpoint', async ({ page }) => {
  const modelRequests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/(game-prompt|openai)/.test(request.url())) modelRequests.push(request.url());
  });
  await page.goto('./');
  // Three.js assigns the node name to the loaded mesh. The original mesh
  // label is the only place in this GLB that identifies the bridge.
  await page.setInputFiles('#fileInput', labelledBridge('Surface_01'));
  await openPromptMenu(page);
  const places = page.locator('#promptMenu #landmarkPlace');
  await page.locator('#landmarkTools summary').click();
  await expect(places).toBeVisible();
  await expect(places.locator('option[value="1"]')).toContainText('North Footbridge 2');
  await places.selectOption('1');
  await expect(page.locator('#landmarkObject')).toHaveValue('checkpoint');
  await page.click('#useLandmark');
  await expect(page.locator('#gamePrompt')).toHaveValue('Add a checkpoint at landmark 1');
  await page.click('#previewPrompt');
  await page.click('#applyPrompt');
  const download = page.waitForEvent('download');
  await page.click('#exportBtn');
  const project = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  const flags = project.gameplay.filter(o => o.type === 'checkpoint');
  expect(flags).toHaveLength(1);
  const [x, y, z] = flags[0].position;
  expect(x).toBeCloseTo(0);
  expect(z).toBeCloseTo(0);
  expect(y).toBeCloseTo(.84);
  expect(modelRequests).toEqual([]);
});

test('named groups, meshes and alternate GLB mesh names produce distinct destinations', () => {
  const group = new Group();
  group.name = 'Haupteingang';
  group.add(doorway());
  const named = detect(scanEntries(floorMesh(10,10), group));
  expect(named).toHaveLength(1);
  expect(named[0]).toMatchObject({ kind: 'entrance', source: 'label' });
  const mesh = box(1, 2.2, .2, 0, 1.1, 0, 'SM_MainDoor_02');
  const entries = scanEntries(floorMesh(), mesh);
  const [door] = detect(entries);
  expect(door).toMatchObject({ kind:'door', name:'Main Door 02', source:'label' });
  expect(door.point.z).toBeGreaterThan(.4);
  mesh.name = 'Object_002';
  mesh.userData.agcMeshName = 'Eingangstür';
  expect(detect(entries)[0].kind).toBe('door');
  delete mesh.userData.agcMeshName;
  mesh.geometry.name = 'Gebäude_1';
  expect(detect(entries)[0].kind).toBe('building');
});

test('English and German deck names use the deck surface, not a lower floor', () => {
  const mesh = box(2, .12, 2, 0, .06, 0);
  const entries = scanEntries(floorMesh(), mesh);
  for (const [name, kind] of [['Holzbrücke', 'bridge'], ['Bruecke_1', 'bridge'], ['Staircase', 'stairs'],
    ['Treppe', 'stairs'], ['Rampe', 'ramp'], ['Platform', 'platform']]) {
    mesh.name = name;
    const [item] = detect(entries);
    expect(item?.kind, name).toBe(kind);
    expect(item.point.y).toBeCloseTo(.16);
  }
});

test('a rotated opening with two walls, a lintel and a clear floor is a possible doorway', () => {
  for (const angle of [0, .62, Math.PI / 2]) {
    const frame = doorway();
    frame.rotation.y = angle;
    const from = new Vector3(0, .04, 3).applyAxisAngle(new Vector3(0, 1, 0), angle);
    const findings = detect(scanEntries(floorMesh(10,10), frame), from);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind:'door', source:'geometry', name:'Possible doorway' });
    expect(findings[0].point.length()).toBeLessThan(.15);
  }
});

test('skip open gaps, narrow or low frames, obstructions, unsupported exits and test boxes', () => {
  for (const invalid of [{ lintel:false }, { width:.65 }, { width:3 }, { height:1.8 }])
    expect(detect(scanEntries(floorMesh(), doorway(invalid)))).toEqual([]);
  for (const blocked of [box(1.3, 2.5, .1, 0, 1.25, 0), box(4, 3, .1, 0, 1.5, -.7)])
    expect(detect(scanEntries(floorMesh(), doorway(), blocked))).toEqual([]);
  expect(detect(scanEntries(floorMesh(8, 5, 0, 0, 2), doorway()))).toEqual([]);
  const primitive = doorway();
  primitive.name = 'Main Door';
  expect(detect([...scanEntries(floorMesh()), { kind:'primitive', root:primitive }])).toEqual([]);
});

test('avoid a labelled object behind a wall, across a gap, or suspended above the ground', () => {
  const building = box(2, 3, 1, 0, 1.5, -2, 'Building A');
  expect(detect(scanEntries(floorMesh(), building))).toHaveLength(1);
  expect(detect(scanEntries(floorMesh(), building, box(6, 2.5, .05, 0, 1.25, 1)))).toEqual([]);
  expect(detect(scanEntries(floorMesh(8, 2, 0, 0, 3), floorMesh(8, 5, 0, 0, -1), building))).toEqual([]);
  building.position.y += 4;
  expect(detect(scanEntries(floorMesh(), building))).toEqual([]);
});

test('control labels, avoid substring matches and cap results independently of label count', () => {
  const door = box(1, 2, .1, 0, 1, 0);
  const entries = scanEntries(floorMesh(), door);
  for (const name of ['Outdoor', 'Door_Handle', 'Bridge_Railing', 'Door <invalid>', 'Door sk-' + 'synthetic'.repeat(4)]) {
    door.name = name;
    expect(detect(entries)).toEqual([]);
  }
  const lots = Array.from({ length: 40 }, (_, i) => box(.7, 2, .1, i - 20, 1, 0, 'Door ' + 'a'.repeat(50)));
  const found = detect(scanEntries(floorMesh(44, 10), ...lots));
  expect(found.length).toBeGreaterThan(0);
  expect(found.length).toBeLessThanOrEqual(16);
  expect(found.every(o => o.name.length <= 40)).toBe(true);
  expect(detectLandmarks(entries, null)).toEqual([]);
});

test('the unlabelled Pine Island mesh has a possible bridge between the banks', async () => {
  const file = await readFile('public/examples/pine-island.glb');
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
  const project = JSON.parse(await readFile('public/examples/pine-island.agc', 'utf8'));
  const entries = [{ root: scene, kind: 'model' }];
  const found = detect(entries, new Vector3().fromArray(project.walk.spawn));
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ kind:'bridge', source:'geometry', name:'Possible bridge' });
  expect(found[0].point.distanceTo(new Vector3(0, 2.05, 0))).toBeLessThan(.2);
});

test('a bridge requires a low surface on both sides and a traversable deck joining broad banks', () => {
  const banks = () => [floorMesh(7, 3, 0, 0, -3), floorMesh(7, 3, 0, 0, 3)];
  const crossing = (length, water, ...obstacles) =>
    detect(scanEntries(floorMesh(2, length), ...banks(), water, ...obstacles));
  const water = () => floorMesh(7, 3, 0, -.6);
  expect(crossing(3, water()).map(o => o.kind)).toEqual(['bridge']);
  expect(crossing(3, floorMesh(3, 3, -1.5, -.6))).toEqual([]); // missing side
  expect(crossing(1.8, water())).toEqual([]); // isolated platform
  expect(crossing(3, water(), box(2, 2, .1, 0, 1, -1))).toEqual([]); // blocked far end
  expect(detect(scanEntries(floorMesh(10, 10, 0, 0, 0, 5, 5)))).toEqual([]);
  expect(crossing(3, floorMesh(7, 3), box(.2, 3, 6, -1, 1.5, 0), box(.2, 3, 6, 1, 1.5, 0))).toEqual([]);
});
