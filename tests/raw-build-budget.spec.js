import { expect, test } from '@playwright/test';
import { Uint16BufferAttribute } from 'three';
import { analyzeWalk, LIMITS } from '../src/walk.js';
import { planWalkBuild } from '../src/walk-build.js';
import { portalBuild } from '../src/portal-build.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const island = { kind: 'island', large: true };

function denseFloor(inputTriangles, duplicates = false) {
  const floor = floorMesh();
  const original = floor.geometry.index.array;
  const indices = new Uint16Array(inputTriangles * 3);
  indices.set(original);
  // Pad the same two floor faces with duplicates or zero-area triangles.
  if (duplicates) for (let i = original.length; i < indices.length; i++) indices[i] = original[i % original.length];
  floor.geometry.setIndex(new Uint16BufferAttribute(indices, 1));
  const entries = scanEntries(floor);
  const walk = analyzeWalk(entries);
  expect(walk.triangles).toHaveLength(2);
  return { entries, walk };
}

test('a direct crossing budgets for duplicates before choosing optional island parts', () => {
  const state = denseFloor(LIMITS.triangles - 52, true);
  const plan = planWalkBuild(island, state);
  expect(plan.parts).toHaveLength(4);
  expect(plan.checkedWalk.inputTriangles).toBe(LIMITS.triangles - 4);
  expect(portalBuild(island, state)).toBeUndefined();
});

test('the five essential portal parts fit exactly after counting zero-area input faces', () => {
  const state = denseFloor(LIMITS.triangles - 60);
  const plan = portalBuild(island, state);
  expect(plan.parts).toHaveLength(5);
  expect(plan.checkedWalk.inputTriangles).toBe(LIMITS.triangles);
  expect(plan.checkedWalk.portals).toHaveLength(1);
});

test('a single missing triangle prevents a two-part island before any trial build', () => {
  const state = denseFloor(LIMITS.triangles - 23);
  expect(() => planWalkBuild(island, state)).toThrow(/No room for a crossing/);
});
