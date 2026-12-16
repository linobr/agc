import { MathUtils, Ray, Vector3 } from 'three';
import { routeGap, sceneryHitsObject } from './scenery-clearance.js';
import { advanceDetour, detourTarget, startDetour } from './enemy-navigation.js';
import { portalRoute } from './portal-guide.js';
export { routeGap };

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
    time: 0, detour: null,
  };
}

// Fit three overlapping spheres to the sentry. Use the editor's collision mesh
// and walkable floors, but do not require headroom for a 1.8 m player.
function onGround(center, walk) {
  const foot = center.clone();
  foot.y -= halfHeight;
  const hit = walk.support(foot, 0.25, 0.4);
  if (!hit?.triangle.regionId && !hit?.triangle.staticSurface) return false;
  foot.y = hit.height + halfWidth * (1 / hit.triangle.walkNormal.y - 1) + 0.005;
  const triangles = walk.nearby(foot), closest = new Vector3();
  // The bottom sphere clears the 32 mm lip of an AGC portal pad. Its
  // horizontal radius and the headroom check stay unchanged.
  for (const height of [halfWidth + .03, halfHeight, ENEMY_SIZE[1] - halfWidth]) {
    center.y = foot.y + height;
    for (const t of triangles) {
      if (t.walkBounds?.distanceToPoint(center) >= halfWidth) continue;
      t.closestPointToPoint(center, closest);
      if (closest.distanceToSquared(center) < halfWidth ** 2) return false;
    }
  }
  center.y = foot.y + halfHeight;
  return true;
}

// Only a verified pair on the active bridge route links the two worlds.
// Reach the pad on foot, then snap to the exit without interpolating
// across the gap, which could otherwise catch a player through a wall.
function chaseGoal(state, goal, walk) {
  const route = walk?.portals?.length && portalRoute(walk);
  if (!route) return goal;
  const { position } = state;
  const outside = route.isOutside(position);
  if (outside === route.isOutside(goal)) return goal;
  const from = outside ? route.outside : route.inside;
  if (Math.hypot(position.x - from.x, position.z - from.z) > .01 ||
      Math.abs(position.y - halfHeight - from.y) >= .12) return from;
  const to = outside ? route.inside : route.outside;
  const exit = to.clone().setY(to.y + halfHeight);
  if (!onGround(exit, walk) || Math.abs(exit.y - halfHeight - to.y) >= .12) return null;
  state.detour = null;
  position.copy(exit);
  state.target.copy(exit);
  return null;
}

function planStep(enemy, state, player, walk) {
  const { position, target } = state;
  const stride = enemy.speed * interval;
  let turn = false, goal, chasing;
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
    chasing = Math.hypot(player.x - homeX, player.z - homeZ) <= enemy.radius;
    goal = chaseGoal(state, chasing ? player : new Vector3(...enemy.position), walk);
    if (!goal) return;
    const waypoint = detourTarget(state, goal, chasing, walk);
    if (!waypoint) return;
    const dx = waypoint.x - position.x;
    const dz = waypoint.z - position.z;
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
    if (!turn) state.detour = startDetour(position, goal, chasing, walk, enemy, onGround);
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
    if (state.detour?.search) advanceDetour(state.detour, step);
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

export function findEnemyPosition(walk, definitions = [], route = null, scenery = [], behavior = 'patrol') {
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
        if (scenery.length) {
          const candidate = { position: center.toArray(), size: ENEMY_SIZE, behavior, radius: 1.5, axis: 'x' };
          if (scenery.some(item => sceneryHitsObject(item, candidate))) break;
        }
        if (region === start.regionId) return center.toArray();
        fallback ??= center.toArray();
      }
    }
  }
  return fallback;
}
