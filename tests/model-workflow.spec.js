import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { advanced } from './fixture.js';
import { readLocalGlb } from '../src/glb.js';

const vertices = [-4,0,-3, -4,0,3, 4,0,3, 4,0,-3];
const indices = [0,1,2, 0,2,3];
const rows = Array.from({ length: 4 }, (_, i) => vertices.slice(i * 3, i * 3 + 3).join(' '));
const mesh = (name, text) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
const source = mesh('Floor.OBJ', rows.map(v => 'v ' + v).join('\n') + '\nf 1 2 3 4\n');
const scale = page => page.evaluate(() => window.agcDebug.objects[0].root.scale.toArray());
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function download(page, selector) {
  const event = page.waitForEvent('download');
  await page.click(selector);
  const file = await event;
  return { name: file.suggestedFilename(), buffer: await readFile(await file.path()) };
}
async function setup(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https:/, r => { errors.push('External request'); return r.abort(); });
  await page.goto('./');
  return errors;
}

test('the editor imports local mesh formats, offers a portable copy and leaves unsupported files out of the scene', async ({ page }) => {
  const errors = await setup(page);
  const data = Buffer.concat([Buffer.from(new Float32Array(vertices).buffer), Buffer.from(indices)]);
  const gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: data.length, uri: 'data:application/octet-stream;base64,' + data.toString('base64') }],
    bufferViews: [{ buffer: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 6 }],
    accessors: [
      { bufferView: 0, componentType: 5126, type: 'VEC3', min: [-4,0,-3], max: [4,0,3], count: 4 },
      { bufferView: 1, componentType: 5121, type: 'SCALAR', count: 6 },
    ],
  };
  const ply = 'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n';
  const facets = [indices.slice(0,3), indices.slice(3)].map(parts =>
    'facet normal 0 1 0\nouter loop\n' + parts.map(i => 'vertex ' + rows[i]).join('\n') + '\nendloop\nendfacet').join('\n');
  for (const file of [
    mesh('room.gltf', JSON.stringify(gltf)), mesh('room.stl', 'solid floor\n' + facets + '\nendsolid floor\n'),
    mesh('room.ply', ply + rows.join('\n') + '\n4 0 1 2 3\n'),
    mesh('room.off', 'OFF\n4 1 0\n' + rows.join('\n') + '\n4 0 1 2 3\n'), source,
  ]) {
    await page.reload();
    await expect(page.locator('#fileInput')).toHaveAttribute('accept', /\.obj,\.stl,\.ply,\.off/);
    await page.setInputFiles('#fileInput', file);
    await expect(page.locator('#projectStatus')).toContainText('Converted locally');
    await expect(page.locator('#playState')).toHaveText('Walk ready');
    await expect(page.locator('#downloadScan')).toHaveText('Download GLB copy');
    const copy = await download(page, '#downloadScan');
    expect(copy.name).toBe(file.name + '.glb');
    expect(readLocalGlb(Uint8Array.from(copy.buffer).buffer).meshes.length).toBeGreaterThan(0);
    expect(await scale(page)).toEqual([1,1,1]);
  }
  gltf.buffers[0].uri = 'https://example.org/external.bin';
  await page.setInputFiles('#fileInput', mesh('external.gltf', JSON.stringify(gltf)));
  await expect(page.locator('#projectStatus')).toContainText('Model import failed');
  await expect(page.locator('#selectionLabel')).toHaveText(source.name);
  expect(errors).toEqual([]);
});

test('correct size before placement, undo and reopen with the input mesh or its checked GLB copy', async ({ page }) => {
  const errors = await setup(page);
  await page.setInputFiles('#fileInput', source);
  await expect(page.locator('#playState')).toHaveText('Walk ready');
  await advanced(page, 'walkPanel');
  await page.click('#scanSize summary');
  await expect(page.locator('#measuredSize')).toContainText('8 × 6 m');
  await page.fill('#actualLength', '-1');
  await page.click('#applySize');
  await expect(page.locator('#scaleNotice')).toContainText('Enter a length');
  expect(await scale(page)).toEqual([1,1,1]);
  for (const undo of [true, false]) {
    await page.fill('#actualLength', '4');
    await page.click('#applySize');
    await expect(page.locator('#measuredSize')).toContainText('4 × 3 m');
    expect(await scale(page)).toEqual([.5,.5,.5]);
    if (undo) {
      await page.click('#undoSize');
      expect(await scale(page)).toEqual([1,1,1]);
    }
  }
  const copy = await download(page, '#downloadScan');
  const project = await download(page, '#exportBtn');
  expect(JSON.parse(project.buffer.toString()).objects[0].source.sha256).toBe(sha(copy.buffer));
  for (const file of [source, copy]) {
    await page.reload();
    await page.setInputFiles('#projectInput', { ...project, mimeType: 'application/json' });
    await expect(page.locator('#chooseProjectScan')).toContainText('model or GLB copy');
    await page.setInputFiles('#projectScanInput', { ...file, mimeType: 'application/octet-stream' });
    await expect(page.locator('#projectStatus')).toContainText('Project opened');
    expect(await scale(page)).toEqual([.5,.5,.5]);
  }
  expect(errors).toEqual([]);
});
