import { expect, test } from '@playwright/test';
import { Vector3 } from 'three';
import { coastalHorizon } from '../src/coastal-horizon.js';

test('the distant headlands frame the open channel at both detail levels', () => {
  for (const mobile of [false, true]) {
    const group = coastalHorizon({ mobile });
    expect(group.children).toHaveLength(1);
    const { geometry } = group.children[0];
    const { position, normal } = geometry.attributes;
    expect(geometry.index.count / 3).toBeLessThan(mobile ? 12800 : 33600);
    expect(geometry.index.array.every(i => i < position.count)).toBe(true);
    for (const attr of Object.values(geometry.attributes)) {
      expect(attr.count).toBe(position.count);
      expect(attr.array.every(Number.isFinite)).toBe(true);
    }

    const v = new Vector3();
    let channelClear = true, nearest = Infinity, highest = 0, minNormal = 1;
    for (let i = 0; i < position.count; i++) {
      const { x, y, z } = v.fromBufferAttribute(position, i);
      nearest = Math.min(nearest, Math.hypot(x,z));
      minNormal = Math.min(minNormal, v.fromBufferAttribute(normal, i).length());
      // Seen from the bridge, keep open water behind the two landmarks,
      // with a taller backdrop on the right of the frame.
      if (z >= 0) continue;
      const bearing = x / (16-z);
      if (bearing > -.31 && bearing < .11) channelClear = false;
      if (bearing > .11 && bearing < .6) highest = Math.max(highest,y);
    }
    expect(channelClear).toBe(true);
    expect(highest).toBeGreaterThan(25);
    expect(nearest).toBeGreaterThan(52);
    expect(minNormal).toBeCloseTo(1);
    const replay = coastalHorizon({ mobile }).children[0].geometry;
    expect(replay.attributes.position.array.every((v,i) => v === position.array[i])).toBe(true);
  }
});
