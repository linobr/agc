import { MathUtils } from 'three';
import { GameSession } from './gameplay.js';
import { WalkPlayer } from './walk.js';

const directions = [
  [0, -1, 'W', 'S'], [1, 0, 'D', 'A'], [-1, 0, 'A', 'D'], [0, 1, 'S', 'W'],
];
const distance = 2.25;
const dt = 1 / 120;

function makeObjects(spawn, target) {
  return [
    {
      id: MathUtils.generateUUID(), type: 'collectible', name: 'Gold gem', enabled: true,
      position: [target.x, target.y + 0.7, target.z], size: [0.5, 0.5, 0.5],
      rules: [],
    },
    {
      id: MathUtils.generateUUID(), type: 'goal', name: 'Return goal', enabled: true,
      position: [spawn.x, spawn.y + 0.9, spawn.z], size: [1.4, 1.8, 1.4],
      requireAll: true, rules: [],
    },
  ];
}

// Check the return trip too. A supported landing alone does not rule out a
// one-way drop, a wall, or a gap the controller could coast across.
function canPlay(walk, regionId, definitions, x, z) {
  const player = new WalkPlayer(walk);
  const game = new GameSession(definitions);
  for (let i = 0; i < 60 && !player.grounded; i++) player.step(dt);
  if (!player.grounded) return false;
  let returning = false;
  for (let i = 0; i < 240; i++) {
    const sign = returning ? -1 : 1;
    player.step(dt, sign * x, sign * z);
    const p = player.position;
    if (walk.support(p)?.triangle.regionId !== regionId) return false;
    game.tick(p);
    if (game.won) return returning;
    const travelled = (p.x - walk.spawn.x) * x + (p.z - walk.spawn.z) * z;
    if (!returning && travelled >= distance - 0.01) {
      if (!game.collected.size) return false;
      returning = true;
    }
  }
  return false;
}

// Follow the local floor height so a ceiling above a valid route cannot
// hide the floor. Skip obviously blocked routes before running the player.
function findTarget(walk, regionId, x, z) {
  const point = walk.spawn.clone();
  for (let d = 0.25; d <= distance; d += 0.25) {
    point.x = walk.spawn.x + x * d;
    point.z = walk.spawn.z + z * d;
    const hit = walk.support(point, 0.35, 0.55);
    if (hit?.triangle.regionId !== regionId) return null;
    point.y = hit.height + 0.3 * (1 / hit.triangle.walkNormal.y - 1) + 0.04;
    if (!walk.clear(point)) return null;
  }
  return walk.validateSpawn(point).valid ? point : null;
}

export function createStarterGame(walk) {
  if (!walk?.spawn?.isVector3 || !walk.validateSpawn || !walk.support || !walk.nearby || !walk.clear) return null;
  const { valid, regionId } = walk.validateSpawn(walk.spawn);
  if (!valid) return null;

  for (const [x, z, forward, back] of directions) {
    const target = findTarget(walk, regionId, x, z);
    if (!target) continue;
    const definitions = makeObjects(walk.spawn, target);
    if (definitions.some(o => o.position.some(n => Math.abs(n) > 1e6))) continue;
    if (canPlay(walk, regionId, definitions, x, z)) {
      return { definitions, hint: `Press ${forward} to collect the gold gem, then ${back} to return to the green goal.` };
    }
  }
  return null;
}
