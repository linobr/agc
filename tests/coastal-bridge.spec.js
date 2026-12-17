import { test, expect } from '@playwright/test';
import { Box3, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three';
import { coastalBridge } from '../src/coastal-bridge.js';
import { design, frame } from '../src/walk-build.js';

function bridge(span, narrow = false, capacity = 100) {
  const path = frame(new Vector3(0, 0, 6 + span + .1), 'front', 0);
  if (narrow) path.halfWidth = .59;
  const plan = design(path, { near:.1, overlap:.1, y:.001, span }, 'island', capacity, true, true);
  return plan.parts.filter(p => ['Bridge deck', 'Post', 'Rail'].includes(p.name));
}

function verify(pieces, mobile) {
  const original = structuredClone(pieces);
  const group = coastalBridge({ pieces, mobile });
  expect(pieces).toEqual(original);
  const boxes = pieces.map(p => new Box3().setFromCenterAndSize(
    new Vector3(...p.position), new Vector3(...p.scale)).expandByScalar(.00001));
  let triangles = 0;
  const point = new Vector3();
  for (const mesh of group.children) {
    const { attributes, index } = mesh.geometry;
    triangles += (index?.count ?? attributes.position.count) / 3;
    for (const attr of Object.values(attributes)) expect(attr.array.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < attributes.position.count; i++) {
      point.fromBufferAttribute(attributes.position, i);
      if (!boxes.some(box => box.containsPoint(point))) throw Error(mesh.name + ' exceeds original collider');
    }
  }
  expect(group.children.length).toBeLessThanOrEqual(3);
  return { group, triangles };
}

test('bridge trim stays within its physical parts and uses fewer triangles on touch screens', () => {
  for (const pieces of [bridge(7), bridge(12, true)]) {
    const desktop = verify(pieces, false), touch = verify(pieces, true);
    expect(desktop.group.children).toHaveLength(3);
    expect(touch.triangles).toBeLessThan(desktop.triangles);
    expect(touch.triangles).toBeLessThan(25000);
    expect(desktop.group.children[0].material.map.isDataTexture).toBe(true);
    let bytes = 0;
    for (const { material } of touch.group.children) {
      if (material.map) bytes += material.map.image.data.byteLength;
      for (const name of ['bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
        expect(material[name]).toBeNull();
      }
    }
    expect(bytes).toBeLessThanOrEqual(4 * (256 * 128 + 64 * 32));
  }
});

test('a deck saved without posts keeps its open sides and deterministic board layout', () => {
  const pieces = bridge(7, false, 2);
  expect(pieces).toHaveLength(1);
  const { group } = verify(pieces, false);
  const reopened = coastalBridge({ pieces });
  expect(group.children).toHaveLength(2);
  const wood = group.children[0], same = reopened.children[0];
  expect(wood.material.map).not.toBe(same.material.map);
  for (const key of ['map', 'normalMap', 'roughnessMap']) {
    const data = wood.material[key].image.data, other = same.material[key].image.data;
    expect(data.every((value, i) => value === other[i])).toBe(true);
  }
  for (const name of ['position', 'uv', 'color']) {
    const data = wood.geometry.attributes[name].array, other = same.geometry.attributes[name].array;
    expect(data.every((value, i) => value === other[i])).toBe(true);
  }
});

// A seam should look like a typical neighbouring texel, not a sharp step.
function checkTile(texture, channel) {
  expect([texture.wrapS, texture.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
  const { data, width, height } = texture.image;
  let edgeX = 0, edgeY = 0, insideX = 0, insideY = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = 4 * (x + y * width) + channel;
    if (x) insideX += Math.abs(data[p] - data[p - 4]);
    else edgeX += Math.abs(data[p] - data[p + 4 * (width - 1)]);
    if (y) insideY += Math.abs(data[p] - data[p - 4 * width]);
    else edgeY += Math.abs(data[p] - data[p + 4 * width * (height - 1)]);
  }
  expect(edgeX * (width - 1)).toBeLessThan(insideX * 2);
  expect(edgeY * (height - 1)).toBeLessThan(insideY * 2);
}

test('desktop finishes tile across UV seams and use linear unit normals and roughness', () => {
  const group = coastalBridge({ pieces: bridge(7) });
  for (const { material } of group.children) {
    const { map, normalMap, roughnessMap } = material;
    expect(map.colorSpace).toBe(SRGBColorSpace);
    expect(normalMap.colorSpace).toBe(NoColorSpace);
    expect(roughnessMap.colorSpace).toBe(NoColorSpace);
    checkTile(map, 0);
    checkTile(normalMap, 1);
    checkTile(roughnessMap, 1);
    const { data } = normalMap.image;
    let error = 0;
    for (let i = 0; i < data.length; i += 4) {
      const length = Math.hypot(data[i] - 127.5, data[i+1] - 127.5, data[i+2] - 127.5) / 127.5;
      error = Math.max(error, Math.abs(1 - length));
    }
    expect(error).toBeLessThan(.007);
  }
  const iron = group.getObjectByName('Iron fittings').material;
  expect(iron.metalnessMap).toBe(iron.roughnessMap);
  checkTile(iron.metalnessMap, 2);
});
