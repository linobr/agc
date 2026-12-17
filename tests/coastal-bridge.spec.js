import { test, expect } from '@playwright/test';
import { Box3, Vector3 } from 'three';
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
    expect(touch.group.children[0].material.bumpMap).toBeNull();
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
  for (const name of ['position', 'uv', 'color']) {
    const data = wood.geometry.attributes[name].array, other = same.geometry.attributes[name].array;
    expect(data.every((value, i) => value === other[i])).toBe(true);
  }
});
