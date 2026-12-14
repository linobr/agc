import { test, expect } from '@playwright/test';
import { Box3, LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readLocalGlb } from '../src/glb.js';
import { convertModel, convertedName, MODEL_EXTENSIONS } from '../src/model-import.js';

const triangle = [0, 0, 0, 2, 0, 0, 0, 0, 3];
const obj = 'v 0 0 0\nv 2 0 0\nv 0 0 3\nf 1 2 3';
const stl = 'solid demo\nfacet normal 0 -1 0\nouter loop\nvertex 0 0 0\nvertex 2 0 0\nvertex 0 0 3\nendloop\nendfacet\nendsolid demo';
const off = 'OFF\n# comment\n3 1 0\n0 0 0\n2 0 0\n0 0 3\n3 0 1 2';
const plyHeader = format => ['ply', 'format ' + format + ' 1.0', 'element vertex 3',
  'property float x', 'property float y', 'property float z', 'element face 1',
  'property list uchar int vertex_indices', 'end_header', ''].join('\n');
const ply = plyHeader('ascii') + '0 0 0\n2 0 0\n0 0 3\n3 0 1 2\n';
const data = buffer => 'data:application/octet-stream;base64,' + Buffer.from(buffer).toString('base64');
function gltf() {
  return {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, translation: [1, 0, 2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 3, uri: data([0, 1, 2]) }, { byteLength: 36, uri: data(new Float32Array(triangle).buffer) }],
    bufferViews: [{ buffer: 1, byteLength: 36 }, { buffer: 0, byteLength: 3 }],
    accessors: [
      { bufferView: 0, count: 3, componentType: 5126, type: 'VEC3', min: [0, 0, 0], max: [2, 0, 3] },
      { bufferView: 1, count: 3, componentType: 5121, type: 'SCALAR' },
    ],
  };
}
const file = (ext, body) => new File([body], 'room.' + ext);

async function load(ext, body) {
  const glb = await convertModel(file(ext, body));
  expect(glb.name).toBe('room.' + ext + '.glb');
  expect(glb.type).toBe('model/gltf-binary');
  const bytes = await glb.arrayBuffer();
  const json = readLocalGlb(bytes);
  expect(json.buffers).toEqual([{ byteLength: expect.any(Number) }]);
  const copy = await convertModel(file(ext, body));
  expect(Buffer.from(await copy.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
  const manager = new LoadingManager().setURLModifier(() => { throw new Error('Unexpected resource request'); });
  const { scene } = await new GLTFLoader(manager).parseAsync(bytes, '');
  const bounds = new Box3().setFromObject(scene);
  expect(bounds.max.clone().sub(bounds.min).toArray()).toEqual([2, 0, 3]);
  return { json, bounds, geometry: scene.children[0].geometry };
}

test('GLB passes through unchanged and converted names preserve the original extension', async () => {
  const original = file('GLB', 'validated by the usual GLB import path');
  expect(await convertModel(original)).toBe(original);
  expect(convertedName('my.room.GLB')).toBe('my.room.GLB');
  expect(convertedName('my.room.ObJ')).toBe('my.room.ObJ.glb');
  expect(MODEL_EXTENSIONS).toEqual(['glb', 'gltf', 'obj', 'stl', 'ply', 'off']);
  await expect(convertModel(file('fbx', obj))).rejects.toThrow(/Choose/);
  await expect(convertModel({ name: 'large.obj', size: 32 * 1024 * 1024 + 1 })).rejects.toThrow(/32 MiB/);
});

test('embedded glTF preserves node transforms, aligns multiple buffers and packs image bytes', async () => {
  const source = gltf();
  const { json, bounds } = await load('GLTF', JSON.stringify(source));
  expect(bounds.min.toArray()).toEqual([1, 0, 2]);
  expect(json.bufferViews[0]).toMatchObject({ buffer: 0, byteOffset: 4 });
  source.images = [{ uri: 'data:image/png;base64,iVBORw0KGgo=' }];
  const result = readLocalGlb(await (await convertModel(file('gltf', JSON.stringify(source)))).arrayBuffer());
  expect(result.images).toEqual([{ bufferView: 2, mimeType: 'image/png' }]);
  expect(result.bufferViews[2]).toEqual({ buffer: 0, byteOffset: 40, byteLength: 8 });
});

test('glTF rejects external files, untrusted URI fields, malformed resources and excessive accessor budgets', async () => {
  const invalid = [
    { buffers: [{ byteLength: 36, uri: 'scan.bin' }] },
    { images: [{ uri: 'https://example.invalid/albedo.jpg' }] },
    { images: [{ uri: 'data:image/svg+xml;base64,AAAA' }] },
    { extensions: { unknown: { uri: 'file:///local' } } },
    { buffers: [{ byteLength: 3, uri: data([1]) }, gltf().buffers[1]] },
    { buffers: [{ byteLength: 3, uri: 'data:application/octet-stream;base64,////*' }, gltf().buffers[1]] },
    { accessors: [{ count: 100_000_000, componentType: 5126, type: 'VEC3' }] },
    { bufferViews: [{ buffer: 0, byteLength: 4 }] },
    { nodes: [{ children: [0] }] }, { asset: { version: '1.0' } }, { meshes: [] },
  ];
  for (const extra of invalid)
    await expect(convertModel(file('gltf', JSON.stringify({ ...gltf(), ...extra })))).rejects.toThrow();
});

test('OBJ supports relative face indices, polygon triangulation, vertex colors, normals and UVs', async () => {
  const text = ['mtllib local.mtl', 'o Room', 'v 0 0 0 1 0 0', 'v 2 0 0 0 1 0',
    'v 2 0 3 0 0 1', 'v 0 0 3 0 1 0', 'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'vn 0 -1 0',
    'f -4/1/1 -3/2/1 -2/3/1 -1/4/1 # floor'].join('\n');
  const { geometry } = await load('ObJ', text);
  expect(geometry.attributes.position.count).toBe(6);
  expect(geometry.attributes.color.getX(0)).toBe(1);
  expect(geometry.attributes.uv.getX(1)).toBe(1);
  expect(geometry.attributes.normal.getY(0)).toBe(-1);
});

test('ASCII OFF and COFF, OBJ, STL and PLY meshes can be reopened with stable bytes', async () => {
  for (const [ext, body] of Object.entries({ off, obj, stl, ply })) await load(ext, body);
  const colored = 'COFF 3 1 0\n0 0 0 255 0 0 255\n2 0 0 0 255 0 255\n0 0 3 0 0 255 255\n3 0 1 2';
  expect((await load('off', colored)).geometry.attributes.color.getZ(2)).toBe(1);
  const header = plyHeader('ascii').replace('element face', 'property uchar red\nproperty uchar green\nproperty uchar blue\nelement face');
  const rgb = '0 0 0 255 0 0\n2 0 0 0 255 0\n0 0 3 0 0 255\n3 0 1 2\n';
  expect((await load('ply', header + rgb)).geometry.attributes.color.getY(1)).toBe(1);
});

test('binary PLY in either byte order and binary STL with a solid header are supported', async () => {
  const binary = Buffer.alloc(134);
  binary.write('solid binary');
  binary.writeUInt32LE(1, 80);
  triangle.forEach((v, i) => binary.writeFloatLE(v, 96 + i * 4));
  expect((await load('stl', binary)).geometry.attributes.normal.getY(0)).toBe(-1);
  for (const endian of ['little', 'big']) {
    const body = Buffer.alloc(49), view = new DataView(body.buffer, body.byteOffset);
    triangle.forEach((v, i) => view.setFloat32(i * 4, v, endian === 'little'));
    body[36] = 3;
    [0, 1, 2].forEach((v, i) => view.setInt32(37 + 4 * i, v, endian === 'little'));
    const header = plyHeader('binary_' + endian + '_endian').replaceAll('\n', '\r\n');
    await load('ply', Buffer.concat([Buffer.from(header), body]));
  }
});

test('unsafe references, point clouds, invalid indices and oversized declarations fail before import', async () => {
  const bomb = Buffer.alloc(84);
  bomb.writeUInt32LE(0xffffffff, 80);
  for (const [ext, body] of [
    ['obj', 'mtllib https://example.invalid/remote.mtl\n' + obj], ['obj', obj.replace('2 0 0', 'NaN 0 0')],
    ['obj', obj.replace('f 1 2 3', 'f 1 2 9')], ['obj', obj.split('f')[0]], ['off', off.replace('0 1 2', '0 1 -2')],
    ['off', 'OFF 700000000 1 0'], ['stl', bomb], ['stl', stl.replace('vertex 0 0 3', '')],
    ['ply', ply.replace('vertex 3', 'vertex 900000000')], ['ply', ply.replace('face 1', 'face 0')],
    ['ply', ply.replace('3 0 1 2', '4294967295 0 1 2')], ['ply', ply.replace('3 0 1 2', '3 0 1 3')],
    ['ply', plyHeader('binary_little_endian')], ['ply', ply.replace('end_header', 'unterminated')],
  ]) await expect(convertModel(file(ext, body)), ext).rejects.toThrow();
});
