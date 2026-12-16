import { expect, test } from '@playwright/test';
import { Mesh, PlaneGeometry, Triangle, Vector3 } from 'three';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

test('a detailed floor avoids distant contact checks without changing jumps or wall stops', () => {
  const wall = new Mesh(new PlaneGeometry(6, 3, 36, 18));
  wall.position.set(0, 1.5, 2);
  const data = analyzeWalk(scanEntries(floorMesh(6, 6, 0, 0, 0, 36, 36), wall));
  data.spawn = new Vector3(.02, 0, -1);

  // Compare against the same geometry without the optional face bounds.
  // Count exact distance checks rather than relying on the speed of a CI host.
  const calls = [0, 0];
  const path = [];
  for (const pass of [0, 1]) {
    for (const face of data.triangles) {
      if (pass) delete face.walkBounds;
      face.closestPointToPoint = function (point, target) {
        calls[pass]++;
        return Triangle.prototype.closestPointToPoint.call(this, point, target);
      };
    }
    const player = new WalkPlayer(data);
    const frames = [];
    for (let i = 0; i < 240; i++) {
      player.step(1 / 120, 0, 1, i === 70);
      frames.push([...player.position.toArray(), player.grounded]);
    }
    expect(player.grounded).toBe(true);
    expect(player.position.z).toBeCloseTo(1.7, 2);
    expect(frames.some(([, y]) => y > .8)).toBe(true);
    path.push(frames);
  }
  expect(path[0]).toEqual(path[1]);
  expect(calls[0]).toBeLessThan(calls[1] / 5);
});

test('camera clearance includes a thin wall just beyond the arm across a cell boundary', () => {
  const wall = new Mesh(new PlaneGeometry(6, 3, 36, 18));
  wall.position.set(0, 1.5, 2.04);
  const data = analyzeWalk(scanEntries(floorMesh(), wall));
  const origin = new Vector3(0, 1.5, 0);
  const forward = new Vector3(0, 0, 1);
  expect(data.cameraClearance(origin, forward, 1.96)).toBeCloseTo(1.88);
  expect(data.cameraClearance(origin, forward, 1.5)).toBe(1.5);
  expect(data.cameraClearance(origin, forward.negate(), 3)).toBe(3);
});
