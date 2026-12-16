import { expect, test } from '@playwright/test';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { portalBuild } from '../src/portal-build.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

test('the island portal works both ways without increasing the player’s step height', () => {
  const floor = 1.35;
  const wall = (x, z, width, depth) => {
    const mesh = new Mesh(new BoxGeometry(width, 2.76, depth));
    mesh.position.set(x, floor + 1.38, z);
    return mesh;
  };
  const entries = scanEntries(floorMesh(3.3, 3.3, 0, floor), floorMesh(3.3, 3.3, 0, floor + 2.76),
    wall(0, 1.65, 3.3, .08), wall(0, -1.65, 3.3, .08), wall(1.65, 0, .08, 3.3), wall(-1.65, 0, .08, 3.3));
  for (const [stepHeight, direction] of [[0, 'back'], [.01, 'front'], [.03, 'right'], [.2, 'left']]) {
    const walkSettings = { stepHeight, spawnMode: 'manual' };
    const walk = analyzeWalk(entries, walkSettings);
    walk.spawn = new Vector3(0, floor + .04, 0);
    const plan = portalBuild({ kind: 'island', large: true, direction }, { walk, entries, walkSettings });
    expect(plan?.portal).toBe(true);
    const { checkedWalk, forward } = plan;
    expect(checkedWalk.stepHeight).toBe(stepHeight);
    for (const pad of checkedWalk.portals[0])
      expect(pad.y - floor).toBeCloseTo(stepHeight === .2 ? .032 : .001, 6);

    const player = new WalkPlayer(checkedWalk);
    const island = new Vector3(...plan.parts.find(p => p.name === 'Island meadow').position).setY(floor);
    for (const [end, sign, crossings] of [[island, 1, 1], [walk.spawn, -1, 2]]) {
      for (let i = 0; i < 1000 && player.position.distanceTo(end) > .1; i++)
        player.step(1 / 120, sign * forward.x, sign * forward.z);
      expect(player.position.distanceTo(end)).toBeLessThan(.1);
      expect(player.grounded).toBe(true);
      expect(player.portalVersion).toBe(crossings);
      expect(player.respawnVersion).toBe(1);
    }
  }
});
