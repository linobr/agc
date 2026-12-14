import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ASSETS } from '../src/asset-catalog.mjs';
import { MAX_PROJECT_BYTES, parseProject } from '../src/project.js';
import {
  archivePlayableGame, MAX_EMBEDDED_SCAN_BYTES, PLAYABLE_TEMPLATE_MARKER, readPlayableData,
} from '../src/playable-export.js';

const open = '<script type="application/json" id="agcOfflineGame">';
const template = open + PLAYABLE_TEMPLATE_MARKER + '</script>';
const read = file => readFile(new URL('../public/' + file, import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const unpack = data => readPlayableData(JSON.stringify(data), MAX_PROJECT_BYTES);
const [first, other] = ASSETS;

async function example() {
  const scene = JSON.parse(await read('examples/production-game.agc'));
  const scenery = [first, first].map(({ id }, i) => ({
    id: 'prop-' + i, kind: 'asset', assetId: id, color: null, parts: [],
    position: [i * 2, 0, 2], scale: 1, yaw: 0,
  }));
  return {
    project: { ...scene, version: 11, scenery },
    scan: await read('examples/generated-scan.glb'),
    assets: new Map([[first.id, await read(first.file)]]),
  };
}

// index.html is always the first stored member, even when scan.glb is separate.
async function payload(zip) {
  const header = Buffer.from(await zip.slice(0, 30).arrayBuffer());
  const start = 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  const html = await zip.slice(start, start + header.readUInt32LE(18)).text();
  return JSON.parse(html.slice(open.length, -'</script>'.length));
}

test('one offline GLB per library ID for both embedded and separate scans', async () => {
  const { project, scan, assets } = await example();
  project.scenery.push({ ...project.scenery[0], id: 'other', assetId: other.id });
  assets.set(other.id, await read(other.file));
  const original = project.objects.find(o => o.kind === 'model').source;
  for (const bytes of [scan, new Uint8Array(MAX_EMBEDDED_SCAN_BYTES + 1)]) {
    Object.assign(original, { byteLength: bytes.length, sha256: digest(bytes) });
    const zip = await archivePlayableGame(template, JSON.stringify(project), bytes, { assets });
    const data = unpack(await payload(zip));
    expect(data.assets).toBeInstanceOf(Map);
    expect([...data.assets.keys()]).toEqual([first.id, other.id]);
    for (const entry of [first, other]) expect(digest(data.assets.get(entry.id))).toBe(entry.sha256);
    expect(parseProject(new TextDecoder().decode(data.project)).scenery).toEqual(project.scenery);
    if (bytes === scan) expect(digest(data.scan)).toBe(original.sha256);
    else expect(data.externalScan).toBe('scan.glb');
  }
});

test('an export rejects missing, unused, substituted or wrongly sized library data', async () => {
  const { project, scan, assets } = await example();
  const model = assets.get(first.id);
  for (const invalid of [
    undefined, new Map(), new Map([[other.id, model]]), new Map([...assets, [other.id, model]]),
    new Map([[first.id, model.subarray(1)]]), new Map([[first.id, first.file]]),
  ]) {
    await expect(archivePlayableGame(template, JSON.stringify(project), scan, { assets: invalid }))
      .rejects.toThrow(/library asset/);
  }
});

test('the offline reader checks every ID and size before decoding model data', async () => {
  const { project, scan, assets } = await example();
  const zip = await archivePlayableGame(template, JSON.stringify(project), scan, { assets });
  const data = await payload(zip);
  const [[id, encoded]] = data.assets;
  const badPadding = encoded.slice(0, -1) + (encoded.endsWith('=') ? 'A' : '=');
  for (const invalid of [
    undefined, null, [], {}, [[id]], [[first.file, encoded]], [[other.id, encoded]],
    [[id, encoded.slice(4)]], [[id, encoded + 'AAAA']], [[id, badPadding]], [[id, encoded, 'extra']],
  ]) expect(() => unpack({ ...data, assets: invalid })).toThrow(/library asset/);
  // A second occurrence must fail the ID check before atob sees the first bad string.
  project.scenery[1].assetId = other.id;
  const modified = Buffer.from(JSON.stringify(project)).toString('base64');
  expect(() => unpack({ ...data, project: modified, assets: [[id, '!' + encoded.slice(1)], [id, encoded]] }))
    .toThrow(/duplicate embedded library asset/);
  const legacy = (await read('examples/production-game.agc')).toString('base64');
  expect(() => unpack({ ...data, project: legacy })).toThrow(/library asset/);
});
