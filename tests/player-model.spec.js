import { expect, test } from '@playwright/test';
import { Box3, Vector3 } from 'three';
import { makePlayer } from '../src/player-model.js';

function bounds(object) {
  object.updateWorldMatrix(true, true);
  return new Box3().setFromObject(object, true);
}

test('explorer fits the resting capsule and batches outfit details per joint', () => {
  const player = makePlayer();
  expect(player.name).toBe('player');
  const box = bounds(player);
  expect(box.min.y).toBeCloseTo(-.9, 5);
  expect(box.max.y).toBeLessThan(.9);
  for (const axis of ['x','z']) {
    expect(Math.max(-box.min[axis], box.max[axis])).toBeLessThanOrEqual(.34);
  }
  const materials = new Set();
  let triangles = 0, draws = 0;
  player.traverse(node => {
    if (!node.isMesh) return;
    materials.add(node.material);
    draws++;
    triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
    expect(node.geometry.attributes.color.count).toBe(node.geometry.attributes.position.count);
  });
  expect(materials.size).toBe(1);
  expect(draws).toBeLessThanOrEqual(12);
  expect(triangles).toBeLessThan(7500);
});

test('walking, jumping and landing leave the controller origin and heading intact', () => {
  const player = makePlayer();
  const origin = new Vector3(4, .9, -3);
  player.position.copy(origin);
  const move = player.userData.move;
  const sample = (frames, x, z, grounded, sprint) => {
    let maxY = 0, floorError = 0, minY = Infinity;
    for (let i = 0; i < frames; i++) {
      move(1/60,x,z,grounded,sprint);
      const box = bounds(player);
      minY = Math.min(minY,box.min.y);
      maxY = Math.max(maxY,box.max.y);
      floorError = Math.max(floorError,Math.abs(box.min.y));
    }
    expect(minY).toBeGreaterThan(-.00001);
    expect(maxY).toBeLessThan(1.8);
    if (grounded) expect(floorError).toBeLessThan(.00001);
    expect(player.position.toArray()).toEqual(origin.toArray());
  };
  sample(48,0,-1,true);
  sample(48,1,0,true,true);
  expect(player.rotation.y).toBeCloseTo(-Math.PI/2);
  sample(24,0,0,false);
  // The trailing toe tips down during a jump, but must still clear the floor.
  expect(bounds(player).min.y).toBeGreaterThan(.05);
  expect(player.rotation.y).toBeCloseTo(-Math.PI/2);
  sample(48,0,0,true);
  expect(player.getObjectByName('Field jacket').rotation.x).toBeCloseTo(0,3);
});

test('legacy motion retains a walking gait and sprint lengthens the alternating steps', () => {
  function gait(sprint) {
    const player = makePlayer();
    const left = player.getObjectByName('L boot'), right = player.getObjectByName('R boot');
    const a = new Vector3(), b = new Vector3();
    let separation = 0, leftUp = 0, rightUp = 0;
    for (let i = 0; i < 100; i++) {
      if (sprint) player.userData.move(1/60,0,-1,true,true);
      else player.userData.move(1/60,0,-1,true);
      left.getWorldPosition(a);
      right.getWorldPosition(b);
      separation = Math.max(separation, Math.abs(a.z-b.z));
      leftUp = Math.max(leftUp,a.y-b.y);
      rightUp = Math.max(rightUp,b.y-a.y);
    }
    expect(Math.min(leftUp,rightUp)).toBeGreaterThan(.09);
    return separation;
  }
  expect(gait(true)).toBeGreaterThan(gait(false) + .06);
});
