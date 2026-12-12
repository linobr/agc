import { MathUtils, Ray, Vector3 } from 'three';

export const ENEMY_SIZE = Object.freeze([0.7, 1.2, 0.7]);
const halfWidth = ENEMY_SIZE[0] / 2, halfHeight = ENEMY_SIZE[1] / 2;
const interval = 1 / 20;

export function createEnemy(position, behavior = 'patrol', speed = 1.2, radius = 1.5, axis = 'x') {
  return {
    id: MathUtils.generateUUID(), type: 'enemy', name: 'Enemy',
    position: [...position], size: [...ENEMY_SIZE], enabled: true, rules: [],
    behavior, speed, radius, axis,
  };
}

// Runtime motion never changes authored coordinates or the next exported project.
export function enemyState(enemy) {
  const position = new Vector3().fromArray(enemy.position);
  return {
    position, target: position.clone(), direction: 1, remaining: 0,
    heading: enemy.behavior === 'patrol' && enemy.axis === 'x' ? Math.PI / 2 : 0,
    time: 0,
  };
}

// Fit three overlapping spheres to the sentry. Use the editor's collision mesh
// and walkable floors, but do not require headroom for a 1.8 m player.
function onGround(center, walk) {
  const foot = center.clone();
  foot.y -= halfHeight;
  const hit = walk.support(foot, 0.25, 0.4);
  if (!hit?.triangle.regionId) return false;
  foot.y = hit.height + halfWidth * (1 / hit.triangle.walkNormal.y - 1) + 0.005;
  const triangles = walk.nearby(foot), closest = new Vector3();
  for (const height of [halfWidth, halfHeight, ENEMY_SIZE[1] - halfWidth]) {
    center.y = foot.y + height;
    for (const t of triangles) {
      t.closestPointToPoint(center, closest);
      if (closest.distanceToSquared(center) < halfWidth ** 2) return false;
    }
  }
  center.y = foot.y + halfHeight;
  return true;
}

function planStep(enemy, state, player, walk) {
  const { position, target } = state;
  const stride = enemy.speed * interval;
  let turn = false;
  target.copy(position);
  if (enemy.behavior === 'patrol') {
    const { axis, radius } = enemy;
    const home = enemy.position[axis === 'x' ? 0 : 2];
    const limit = home + state.direction * radius;
    const distance = Math.abs(limit - position[axis]);
    turn = distance <= stride + 1e-9;
    target[axis] = turn ? limit : position[axis] + stride * state.direction;
    if (turn) state.remaining = distance / enemy.speed;
  } else {
    const [homeX, , homeZ] = enemy.position;
    const chasing = Math.hypot(player.x - homeX, player.z - homeZ) <= enemy.radius;
    const dx = (chasing ? player.x : homeX) - position.x;
    const dz = (chasing ? player.z : homeZ) - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6) return;
    const scale = Math.min(1, stride / distance);
    target.x += dx * scale;
    target.z += dz * scale;
  }
  state.heading = Math.atan2(target.x - position.x, target.z - position.z);
  if (walk && !onGround(target, walk)) {
    target.copy(position);
    turn = enemy.behavior === 'patrol';
  }
  if (turn) state.direction *= -1;
}

export function advanceEnemy(enemy, state, player, dt, walk) {
  state.time += dt;
  if (enemy.behavior === 'guard') return;
  // Probe the static mesh at 20 Hz, at most 20 cm apart, then interpolate
  // each fixed physics tick. Blocked targets never enter the visible path.
  while (dt > 1e-9) {
    if (state.remaining < 1e-9) {
      state.remaining = interval;
      planStep(enemy, state, player, walk);
    }
    const step = Math.min(dt, state.remaining);
    state.position.lerp(state.target, step / state.remaining);
    state.remaining -= step;
    dt -= step;
  }
}

export function enemyTouches(center, player, walk) {
  if (Math.hypot(center.x - player.x, center.z - player.z) > halfWidth + 0.3 ||
      player.y > center.y + halfHeight || player.y + 1.8 < center.y - halfHeight) return false;
  if (!walk) return true;
  // A thin wall or a ceiling can separate overlapping contact volumes.
  const direction = new Vector3(player.x, player.y + 0.9, player.z).sub(center);
  const distance = direction.lengthSq();
  if (distance < 1e-10) return true;
  const ray = new Ray(center, direction.normalize()), hit = new Vector3();
  const foot = center.clone();
  foot.y -= halfHeight;
  for (const t of walk.nearby(foot)) {
    if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && center.distanceToSquared(hit) < distance) return false;
  }
  return true;
}

// Clearance from the path in the XZ plane, including bends between gems.
export function routeGap(x, z, route) {
  let gap = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [ax, , az] = route[i - 1];
    const dx = route[i][0] - ax, dz = route[i][2] - az;
    const t = MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    gap = Math.min(gap, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return gap;
}

export function findEnemyPosition(walk, definitions = [], route = null) {
  if (!walk?.spawn || !walk.validateSpawn || !walk.support || !walk.clear || !walk.nearby) return null;
  const { spawn } = walk;
  const start = walk.validateSpawn(spawn);
  if (!start.valid) return null;
  const path = route?.length ? route : [spawn.toArray(), ...definitions.filter(o => o.type === 'collectible').map(o => o.position)];
  // Leave space beyond the last pickup so an extra collectible can fit on
  // a narrow bridge. Keep the old candidates available for cramped maps.
  let continuation = null;
  if (route?.length >= 3 && definitions.filter(o => o.type === 'collectible').length < 5) {
    const end = Math.floor(route.length / 2), point = route[end];
    const dx = point[0] - route[end - 1][0], dz = point[2] - route[end - 1][2];
    const scale = 1.5 / (Math.hypot(dx, dz) || 1);
    continuation = [point, [point[0] + dx * scale, point[1], point[2] + dz * scale]];
  }
  const candidates = [];
  // Prefer visible flanks. A 2.25 m offset leaves room for the default 1.5 m patrol.
  // Sample both axes equally: a corridor may run sideways or behind the start.
  const offsets = [0, 0.9, 1.25, 2.25, 3.5, 4.5, 5.5, 6, 6.75, 7.5].flatMap(n => n ? [n, -n] : [0]);
  for (const dx of offsets) {
    for (const dz of offsets) {
      const x = spawn.x + dx, z = spawn.z + dz;
      const distance = Math.hypot(dx, dz);
      if (distance < 2 || Math.abs(x) > 1e6 || Math.abs(z) > 1e6) continue;
      if (definitions.some(o => Math.abs(x - o.position[0]) < o.size[0] / 2 + 0.8 &&
          Math.abs(z - o.position[2]) < o.size[2] / 2 + 0.8)) continue;
      const gap = path.length > 1 ? routeGap(x, z, path) : Math.abs(dx);
      if (gap < 0.8) continue;
      const blocksExtension = continuation && routeGap(x, z, continuation) < 0.8;
      const score = Math.abs(gap - 2.25) * 3 + Math.abs(dz + 2) + (dz > 0 ? 3 : 0) + (blocksExtension ? 4 : 0);
      candidates.push({ dx, dz, distance, score });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  // Follow the local floor from the spawn. Two points on the same nominal
  // surface can still have a wall between them or lie on different levels.
  let probes = 1200, fallback = null;
  for (const { dx, dz, distance } of candidates) {
    const foot = spawn.clone(), steps = Math.ceil(distance / 0.3);
    let region = start.regionId;
    for (let i = 1; i <= steps; i++) {
      if (--probes < 0) return fallback;
      foot.x = spawn.x + dx * i / steps;
      foot.z = spawn.z + dz * i / steps;
      const hit = walk.support(foot, 0.35, 0.55);
      if (!hit?.triangle.regionId) break;
      // Separate meshes may overlap (e.g. a path laid over grass). Allow
      // nearly flush seams as a fallback but reject jumps between levels.
      if (hit.triangle.regionId !== region && Math.abs(hit.height + 0.04 - foot.y) > 0.05) break;
      region = hit.triangle.regionId;
      foot.y = hit.height + 0.3 * (1 / hit.triangle.walkNormal.y - 1) + 0.04;
      if (!walk.clear(foot)) break;
      if (i === steps && walk.validateSpawn(foot).valid) {
        const center = foot.clone();
        center.y += halfHeight;
        if (!onGround(center, walk) || Math.abs(center.y) > 1e6) break;
        if (region === start.regionId) return center.toArray();
        fallback ??= center.toArray();
      }
    }
  }
  return fallback;
}
