import { test, expect } from '@playwright/test';
import { coastalFlora } from '../src/coastal-flora.js';

test('coastal ground cover leaves a clear bridge approach, goal and room for placed models', () => {
  for (const size of [5, 12]) {
    const props = [{ x: -1.85, z: size / 2 - .8, radius: .57 }, { x: .2, z: -2, radius: .8 }];
    for (const mobile of [false, true]) {
      const group = coastalFlora({ size, props, mobile });
      expect(group.children).toHaveLength(1);
      const { geometry } = group.children[0];
      const { position, normal, color } = geometry.attributes;
      expect(normal.count).toBe(position.count);
      expect(color.count).toBe(position.count);
      expect(normal.array.every(Number.isFinite)).toBe(true);
      expect(geometry.index.array.every(i => i < position.count)).toBe(true);
      let clearance = Infinity;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i);
        clearance = Math.min(clearance, size / 2 - Math.max(Math.abs(x), Math.abs(z)),
          Math.hypot(x, z) - 1.4, Math.hypot(x, Math.min(0, z)) - 1.1);
        for (const p of props) clearance = Math.min(clearance, Math.hypot(x - p.x, z - p.z) - p.radius);
      }
      expect(clearance).toBeGreaterThanOrEqual(0);
    }
  }
  expect(coastalFlora({ size: 5, props: [{ x: 0, z: 0, radius: 5 }] }).children).toHaveLength(0);
});

test('coastal mesh is repeatable and the mobile version keeps a smaller geometry budget', () => {
  const generate = mobile => coastalFlora({ size: 12, mobile }).children[0].geometry;
  const desktop = generate(false), mobile = generate(true);
  expect(mobile.index.count).toBeLessThan(desktop.index.count * .65);
  expect(desktop.index.count / 3).toBeLessThan(50000);
  const replay = generate(false);
  expect(replay.attributes.position.array.every((v, i) => v === desktop.attributes.position.array[i])).toBe(true);
});
