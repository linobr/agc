import { test, expect } from '@playwright/test';
import { ShaderLib } from 'three';
import { coastalFlora } from '../src/coastal-flora.js';

test('coastal ground cover clears the bridge approach, goal and placed models even at peak wind', () => {
  for (const size of [5, 12]) {
    const props = [{ x: -1.85, z: size / 2 - .8, radius: .57 }, { x: .2, z: -2, radius: .8 }];
    for (const tier of [{}, { mobile: true }, { software: true }]) {
      const group = coastalFlora({ size, props, ...tier });
      expect(group.children).toHaveLength(1);
      const { geometry } = group.children[0];
      const { position, normal, color, floraBend } = geometry.attributes;
      expect(normal.count).toBe(position.count);
      expect(color.count).toBe(position.count);
      expect(floraBend.count).toBe(position.count);
      expect(normal.array.every(Number.isFinite)).toBe(true);
      expect(geometry.index.array.every(i => i < position.count)).toBe(true);
      let clearance = Infinity, rootMotion = 0, peak = 0, fixed = 0;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i);
        // Each wave's direction has length <= 1. Reserve the maximum
        // combined amplitude, independent of the sampled animation time.
        const sway = Math.hypot(floraBend.getX(i), floraBend.getY(i)) +
          Math.hypot(floraBend.getZ(i), floraBend.getW(i));
        if (position.getY(i) <= 0) rootMotion = Math.max(rootMotion, sway);
        if (position.getY(i) > .02 && !sway) fixed++;
        peak = Math.max(peak, sway);
        clearance = Math.min(clearance, size / 2 - Math.max(Math.abs(x), Math.abs(z)) - sway,
          Math.hypot(x, z) - 1.4 - sway, Math.hypot(x, Math.min(0, z)) - 1.1 - sway);
        for (const p of props) clearance = Math.min(clearance, Math.hypot(x - p.x, z - p.z) - p.radius - sway);
      }
      expect(clearance).toBeGreaterThanOrEqual(0);
      expect(rootMotion).toBe(0);
      expect(peak).toBeGreaterThan(.02);
      expect(peak).toBeLessThan(.06);
      expect(fixed).toBeGreaterThan(0);
    }
  }
  expect(coastalFlora({ size: 5, props: [{ x: 0, z: 0, radius: 5 }] }).children).toHaveLength(0);
});

test('coastal mesh is repeatable and the mobile version keeps a smaller geometry budget', () => {
  const generate = mobile => coastalFlora({ size: 12, mobile }).children[0].geometry;
  const desktop = generate(false), mobile = generate(true);
  const software = coastalFlora({ size: 12, software: true }).children[0].geometry;
  expect(software.index.count).toBeLessThan(mobile.index.count * .8);
  expect(software.index.count / 3).toBeLessThan(15000);
  expect(mobile.index.count).toBeLessThan(desktop.index.count * .65);
  expect(desktop.index.count / 3).toBeLessThan(50000);
  const replay = generate(false);
  expect(replay.attributes.position.array.every((v, i) => v === desktop.attributes.position.array[i])).toBe(true);
  expect(replay.attributes.floraBend.array.every((v, i) => v === desktop.attributes.floraBend.array[i])).toBe(true);
});

test('wind moves one shader uniform and resets exactly on reduced motion or zero strength', () => {
  const group = coastalFlora({ size: 5 });
  const { material, geometry } = group.children[0];
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader };
  material.onBeforeCompile(shader);
  expect(shader.vertexShader).toContain('transformed.xz += sway');
  const gust = shader.uniforms.floraGust.value;
  expect(gust.length()).toBe(0);
  group.userData.update(2, 1);
  const full = gust.clone();
  expect(full.length()).toBeCloseTo(Math.SQRT2);
  group.userData.update(3, 1);
  expect(gust.equals(full)).toBe(false);
  group.userData.update(2, .5);
  expect(gust.equals(full.multiplyScalar(.5))).toBe(true);
  group.userData.update(0, 1);
  expect(gust.length()).toBe(0);
  group.userData.update(2, 0);
  expect(gust.length()).toBe(0);
  expect(geometry.attributes.position.version).toBe(0);
  expect(geometry.attributes.floraBend.version).toBe(0);
});
