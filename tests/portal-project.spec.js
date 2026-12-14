import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ASSETS } from '../src/asset-catalog.mjs';
import { MAX_PROJECT_BYTES, parseProject, projectVersion } from '../src/project.js';
import { archivePlayableGame, PLAYABLE_TEMPLATE_MARKER, readPlayableData } from '../src/playable-export.js';

const read = file => readFile(new URL('../public/' + file, import.meta.url));
const parse = project => parseProject(JSON.stringify(project));
const versionOf = p => projectVersion(p.gameplay, p.route, p.presentation, p.timeLimit, p.scenery, p.objects);

function pair(x = 0) {
  const portal = randomUUID();
  return [0, 10].map(z => {
    const pose = { position: [x, 0, z], quaternion: [0, 0, 0, 1], scale: [1.4, .04, 1.4] };
    return {
      id: randomUUID(), name: 'Portal pad', portal, kind: 'primitive', bodyType: 'static',
      collider: 'box', color: '#009999', transform: pose, initial: structuredClone(pose),
    };
  });
}

async function example() {
  const base = parseProject((await read('examples/production-game.agc')).toString());
  return { ...base, version: 12, objects: base.objects.concat(pair()) };
}

test('portal pairs survive edits and reordering, and removing the last pair restores the earlier format', async () => {
  const scene = await example();
  expect(versionOf(scene)).toBe(12);
  expect(parse(scene)).toEqual(scene);
  const [model, first, second] = scene.objects;
  const [third, fourth] = pair(5);
  first.bodyType = 'dynamic';
  first.transform.position[1] = 2;
  first.transform.scale = [2, .6, 4];
  second.name = 'Changed name';
  second.transform.quaternion = [0, 1, 0, 0];
  scene.objects = [first, fourth, model, second, third];
  expect(parse(scene)).toEqual(scene);
  scene.objects = [model];
  expect(versionOf(scene)).toBe(5);
  expect(() => parse(scene)).toThrow('version 12 requires a portal pair');
  expect(parse({ ...scene, version: 5 }).objects).toEqual([model]);
});

test('only primitives in v12 may carry one matching portal ID at each end', async () => {
  const scene = await example();
  const [model, first, second] = scene.objects;
  for (let version = 1; version <= 11; version++)
    expect(() => parse({ ...scene, version })).toThrow('portals require version 12');
  expect(() => parse({ ...scene, objects: [{ ...model, portal: first.portal }, second] })).toThrow(/only primitives/);
  for (const ends of [[first], [first, pair()[1]], [first, second, { ...first, id: randomUUID() }]])
    expect(() => parse({ ...scene, objects: [model, ...ends] })).toThrow(/exactly two pads/);
  for (const portal of [null, false, 1, {}, [], '', '__proto__', 'x'.repeat(101),
    '00000000-0000-0000-0000-000000000000', first.portal + ' ', '00000000-0000-1000-8000-000000000000']) {
    const objects = [model, { ...first, portal }, { ...second, portal }];
    expect(() => parse({ ...scene, objects })).toThrow(/portal ID/);
  }
});

test('the offline player reads portal pairs with and without library assets', async () => {
  const scene = await example();
  const scan = await read('examples/generated-scan.glb');
  const [model] = ASSETS;
  const marker = '<script id="agcOfflineGame">';
  for (const withAsset of [false, true]) {
    const assets = new Map();
    if (withAsset) {
      scene.scenery = [{ id: 'prop', kind: 'asset', assetId: model.id, color: null,
        position: [1, 0, 2], scale: .5, yaw: 0, parts: [] }];
      assets.set(model.id, await read(model.file));
    }
    expect(versionOf(scene)).toBe(12);
    const zip = await archivePlayableGame(marker + PLAYABLE_TEMPLATE_MARKER + '</script>', JSON.stringify(scene), scan, { assets });
    const header = Buffer.from(await zip.slice(0, 30).arrayBuffer());
    const start = 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    const html = await zip.slice(start, start + header.readUInt32LE(18)).text();
    const data = html.slice(marker.length, -'</script>'.length);
    const result = readPlayableData(data, MAX_PROJECT_BYTES);
    expect(parseProject(new TextDecoder().decode(result.project))).toEqual(scene);
    expect(result.assets?.size ?? 0).toBe(assets.size);
    if (withAsset) {
      expect(assets.get(model.id).equals(result.assets.get(model.id))).toBe(true);
      expect(versionOf({ ...scene, objects: scene.objects.slice(0, 1) })).toBe(11);
      expect(() => readPlayableData(JSON.stringify({ ...JSON.parse(data), assets: [] }), MAX_PROJECT_BYTES))
        .toThrow(/library assets/);
    }
  }
});
