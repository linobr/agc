import { MathUtils } from 'three';
import { GameSession } from './gameplay.js';
import { routeGap, sceneryHitsRoute, sceneryHitsObject } from './scenery-clearance.js';
import { WalkPlayer } from './walk.js';
import { portalRoute } from './portal-guide.js';
import { directions, nextDirection, samePoint } from './route-guidance.js';

export { routeHint } from './route-guidance.js';

const stride = 0.75;
const maxSteps = 20;
const dt = 1 / 120;

function makeObjects(spawn, gems) {
  const collectibles = gems.map((point, i) => ({
    id: MathUtils.generateUUID(), type: 'collectible', enabled: true,
    name: gems.length === 1 ? 'Gold gem' : `Gold gem ${i + 1}`,
    position: [point.x, point.y + 0.7, point.z], size: [0.5, 0.5, 0.5], rules: [],
  }));
  return [...collectibles, {
    id: MathUtils.generateUUID(), type: 'goal', name: 'Return goal', enabled: true,
    position: [spawn.x, spawn.y + 0.9, spawn.z], size: [1.4, 1.8, 1.4],
    requireAll: true, rules: [],
  }];
}

// A portal joins separate floor regions, so testing ordinary walkable floor
// samples cannot prove this mission. Replay the pickup and return with the
// live controller and rules. Reuse the result while the geometry and game
// are unchanged, including during the editor's repeated readiness checks.
const portalChecks = new WeakMap();

export function verifiedPortalGame(walk, definitions) {
  const link = portalRoute(walk);
  if (!link) return false;
  const items = definitions.filter(o => o.type !== 'launchpad');
  const gem = items.find(o => o.type === 'collectible');
  const goal = items.find(o => o.type === 'goal');
  if (items.length !== 2 || !gem?.enabled || !goal?.enabled || !goal.requireAll ||
      definitions.some(o => o.rules?.length) || !samePoint(link.end.toArray(), gem.position, .7) ||
      !samePoint(link.home.toArray(), goal.position, .9)) return false;

  const key = JSON.stringify([walk.spawn, walk.bridgePath, definitions]);
  const previous = portalChecks.get(walk);
  if (previous?.key === key) return previous.won;
  const budget = { contacts: 650000 };
  const player = simulationPlayer(walk, definitions, budget);
  const game = new GameSession(definitions);
  const dx = link.axis === 'x' ? link.sign : 0, dz = link.axis === 'z' ? link.sign : 0;
  let won = false;
  for (let i = 0; i < 2000 && budget.contacts > 0; i++) {
    const sign = game.collected.size ? -1 : 1;
    const uses = player.portalVersion;
    player.step(dt, dx * sign, dz * sign);
    if (player.launchVersion || player.respawnVersion !== 1 || player.portalVersion > 2) break;
    if (uses !== player.portalVersion && player.lastPortal !== (uses ? link.inside : link.outside)) break;
    game.tick(player.position, dt, walk, player.grounded);
    // The goal can trigger mid-step while walking down from the pad.
    // Continue the verification until the player is back on the room floor.
    if (game.won && player.grounded && player.position.distanceTo(link.home) < .25) {
      won = game.collected.has(gem.id) && player.portalVersion === 2;
      break;
    }
  }
  portalChecks.set(walk, { key, won });
  return won;
}

export function createPortalGame(walk, scenery = [], pads = [], {compactGoal=false}={}) {
  const link = portalRoute(walk);
  if (!link) return null;
  const definitions = makeObjects(link.home, [link.end]);
  // In a newly composed room quest, leave space to step down off the
  // raised portal before crossing the finish. Existing quest sizes stay intact.
  if (compactGoal) definitions.find(o=>o.type==='goal').size=[.8,1.8,.8];
  const approach = walk.bridgePath.slice(0, 2), crossing = walk.bridgePath.slice(2);
  if (scenery.some(item => sceneryHitsRoute(item, approach) || sceneryHitsRoute(item, crossing) ||
      definitions.some(o => sceneryHitsObject(item, o)))) return null;
  if (!verifiedPortalGame(walk, [...definitions, ...pads])) return null;
  return { definitions, hint: 'Take the blue portal, cross the bridge for the gem and return to the green goal.' };
}

function roundTrip(path, gems) {
  const outward = path.filter((point, i) => {
    if (!i || gems.includes(point)) return true;
    const prev = path[i - 1], next = path[i + 1];
    return prev.x !== next.x && prev.z !== next.z;
  }).map(point => point.toArray());
  return [...outward, ...outward.slice(0, -1).reverse().map(point => [...point])];
}

// A generated level trail can use the same guidance and trigger volumes
// as a scan, with no floor search. The editor still replays the whole trip.
export function straightReturn(spawn, count) {
  const spacing = stride * Math.min(6, Math.floor(maxSteps / count));
  const gems = Array.from({length:count}, (_,i) => {
    const point = spawn.clone();
    point.z -= (i+1) * spacing;
    return point;
  });
  return {definitions:makeObjects(spawn,gems),route:roundTrip([spawn,...gems],gems)};
}

function simulationPlayer(walk, pads, budget) {
  return new WalkPlayer({
    ...walk,
    nearby: p => {
      const triangles = walk.nearby(p);
      budget.contacts -= triangles.length;
      return triangles;
    },
  }, pads);
}

// Check both directions with the actual controller. Standing positions alone
// do not rule out a one-way drop or a narrow gap between two samples.
function canPlay(walk, regionId, definitions, route, budget, turning, pads) {
  const player = simulationPlayer(walk, pads, budget);
  const game = new GameSession(definitions);
  for (let i = 0; i < 60 && !player.grounded && budget.contacts > 0; i++) player.step(dt);
  if (!player.grounded || player.launchVersion) return false;
  for (let i = 0; i < 1500 && budget.contacts > 0; i++) {
    const direction = nextDirection(route, game, player.position);
    if (!direction) return false;
    player.step(dt, direction.x, direction.z);
    if (player.launchVersion || walk.support(player.position)?.triangle.regionId !== regionId) return false;
    // Leave lateral room for turning instead of hugging an unsupported edge.
    if (turning) for (const side of [-0.3, 0.3]) {
      const probe = player.position.clone();
      probe.x += side * direction.z;
      probe.z += side * direction.x;
      if (walk.support(probe, 0.35, 0.55)?.triangle.regionId !== regionId) return false;
    }
    game.tick(player.position);
    if (game.won) return true;
  }
  return false;
}

function advance(walk, regionId, start, { x, z }) {
  const point = start.clone();
  for (let d = 0.25; d <= stride; d += 0.25) {
    point.x = start.x + x * d;
    point.z = start.z + z * d;
    const hit = walk.support(point, 0.35, 0.55);
    if (hit?.triangle.regionId !== regionId) return null;
    point.y = hit.height + 0.3 * (1 / hit.triangle.walkNormal.y - 1) + 0.04;
    if (!walk.clear(point)) return null;
  }
  // Give the player a little run-out space before a bend or final pickup.
  const ahead = point.clone();
  ahead.x += 0.3 * x;
  ahead.z += 0.3 * z;
  return walk.support(ahead, 0.35, 0.55)?.triangle.regionId === regionId ? point : null;
}

function initialHint(route, count) {
  const dx = Math.sign(route[1][0] - route[0][0]), dz = Math.sign(route[1][2] - route[0][2]);
  const forward = directions.find(d => d.x === dx && d.z === dz);
  if (route.length === 3) {
    const back = directions.find(d => d.x === -dx && d.z === -dz);
    return `Press ${forward.key} to collect the gold gem, then ${back.key} to return to the green goal.`;
  }
  const target = count === 1 ? 'the gem' : `all ${count} gems`;
  return `Start with ${forward.key} ${forward.arrow}. Follow the route to collect ${target} and return to the green goal.`;
}

const separation = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));

// Keep non-adjacent stretches apart so that guidance stays unambiguous.
function canExtend(path, point) {
  if (path.length > 1 && separation(path.at(-2), point) < 0.01) return false;
  return !path.some((p, i) => i < path.length - 2 && separation(p, point) < 1.5 - 1e-4);
}

function canPlaceGem(spawn, gems, point) {
  return Math.hypot(point.x - spawn.x, point.z - spawn.z) >= 2.25 - 1e-4 &&
    gems.every(g => separation(g, point) >= 1.5 - 1e-4);
}

// Use saved guidance only while the layout still matches the generator.
// Extra enemies, triggers and name changes do not move the route.
export function matchesRoute(route, spawn, definitions) {
  if (!Array.isArray(route) || route.length < 3 || route.length > 2 * maxSteps + 1 || route.length % 2 !== 1 ||
      !Array.isArray(definitions) || !samePoint(route[0], spawn?.isVector3 ? [spawn.x, spawn.y, spawn.z] : spawn)) return false;
  const goals = definitions.filter(o => o?.type === 'goal');
  const gems = definitions.filter(o => o?.type === 'collectible');
  const goal = goals[0];
  if (goals.length !== 1 || !goal.enabled || !goal.requireAll || !samePoint(goal.size, [1.4, 1.8, 1.4]) ||
      !samePoint(route[0], goal.position, 0.9)) return false;
  if (!gems.length || gems.length > 5 || gems.some(g => !g.enabled || !samePoint(g.size, [0.5, 0.5, 0.5]))) return false;

  const end = (route.length - 1) / 2;
  const path = [{ x: route[0][0], z: route[0][2] }], pickups = [];
  for (let i = 0; i <= end; i++) {
    const point = route[i];
    if (!samePoint(point, route.at(-1 - i))) return false;
    if (!i) continue;
    const dx = point[0] - route[i - 1][0], dz = point[2] - route[i - 1][2];
    const length = Math.hypot(dx, dz);
    const cells = Math.round(length / stride);
    if (!cells || path.length + cells > maxSteps + 1 || Math.min(Math.abs(dx), Math.abs(dz)) > 1e-4 ||
        Math.abs(length - cells * stride) > 1e-4) return false;
    const start = path.at(-1);
    for (let cell = 1; cell <= cells; cell++) {
      const p = { x: start.x + dx * cell / cells, z: start.z + dz * cell / cells };
      if (!canExtend(path, p)) return false;
      path.push(p);
    }
    if (samePoint(point, gems[pickups.length]?.position, 0.7)) {
      if (!canPlaceGem(path[0], pickups, path.at(-1))) return false;
      pickups.push(path.at(-1));
    } else {
      // A waypoint without a pickup must be an actual corner.
      if (i === end) return false;
      const next = route[i + 1];
      if (!Array.isArray(next) || Math.abs(dx * (next[0] - point[0]) + dz * (next[2] - point[2])) > 1e-4) return false;
    }
  }
  return pickups.length === gems.length;
}

// Reserve the pad's widest radius and the same walking margin as scenery.
// A pad is centered vertically, and can launch feet .25 m above its base.
export function padHitsRoute({ position: [x, y, z], size: [w, h, d] }, route) {
  if (!route?.length) return false;
  const base = y - h / 2;
  return routeGap(x, z, route, base, base + Math.max(h, .25)) < Math.max(w, d) / 2 + .42;
}

export function createStarterGame(walk, count = 1, previous = null, scenery = previous?.scenery ?? [],
  pads = previous?.definitions?.filter(o => o.type === 'launchpad') ?? []) {
  if (!Number.isInteger(count) || count < 1 || count > 5) return null;
  if (!walk?.spawn?.isVector3 || !walk.validateSpawn || !walk.support || !walk.nearby || !walk.clear) return null;
  const { valid, regionId } = walk.validateSpawn(walk.spawn);
  if (!valid) return null;
  const activePads = pads.filter(o => o.type === 'launchpad' && o.enabled);
  const hitsRoute = route => scenery.some(item => sceneryHitsRoute(item, route)) ||
    activePads.some(pad => padHitsRoute(pad, route));
  const hitsObject = object => scenery.some(item => sceneryHitsObject(item, object)) ||
    activePads.some(pad => pad.position.every((v, i) =>
      Math.abs(v - object.position[i]) < (pad.size[i] + object.size[i]) / 2 + .06));
  if ((scenery.length || activePads.length) && hitsObject(makeObjects(walk.spawn, [])[0])) return null;

  // Bound search, physics and candidate density separately. Never return an
  // unverified partial game when the requested number of gems does not fit.
  const density = Math.max(1, walk.nearby(walk.spawn).length);
  const edges = Math.max(48, Math.min(240, Math.floor(90000 / density)));
  const budget = { edges, attempts: 6, contacts: 650000 };
  const path = [walk.spawn], gems = [];

  // Follow every cell of an existing verified route before exploring new
  // branches. Recheck geometry and run the full round trip after extending it.
  const prefix = [], savedPickups = new Set();
  const guards = previous?.definitions.filter(o => o.enabled && o.type === 'enemy' && o.behavior === 'guard') ?? [];
  if (previous) {
    const { route, definitions } = previous;
    if (!matchesRoute(route, walk.spawn, definitions)) return null;
    for (let i = 1; i <= (route.length - 1) / 2; i++) {
      const dx = route[i][0] - route[i - 1][0], dz = route[i][2] - route[i - 1][2];
      const length = Math.hypot(dx, dz);
      const step = directions.find(d => d.x === Math.round(dx / length) && d.z === Math.round(dz / length));
      if (!step) return null;
      const cells = Math.round(length / stride);
      for (let cell = 0; cell < cells; cell++) prefix.push(step);
      if (definitions.some(o => o.type === 'collectible' && samePoint(route[i], o.position, 0.7)))
        savedPickups.add(prefix.length);
    }
  }

  function search(direction, allowTurns) {
    if (path.length > maxSteps) return null;
    const last = path.at(-1);
    const required = prefix[path.length - 1];
    const options = required ? [required] : allowTurns ? [direction, ...directions.filter(d => d !== direction)] : [direction];
    for (const step of options) {
      const dest = { x: last.x + step.x * stride, z: last.z + step.z * stride };
      if (!canExtend(path, dest)) continue;
      if (--budget.edges < 0 || budget.attempts <= 0 || budget.contacts <= 0) return null;
      const point = advance(walk, regionId, last, step);
      if (!point) continue;
      if ((scenery.length || activePads.length) && hitsRoute([last.toArray(), point.toArray()])) continue;
      // A clear pickup beyond an immovable guard need not have a clear path.
      if (!required && guards.some(({ position: [x, y, z] }) =>
        y >= point.y - 0.6 && y <= point.y + 2.4 && routeGap(x, z, [last.toArray(), point.toArray()]) < 0.8)) continue;
      const blocked = previous && !required && previous.definitions.some(o => o.type !== 'launchpad' &&
        Math.abs(o.position[0] - point.x) < o.size[0] / 2 + 0.25 &&
        Math.abs(o.position[2] - point.z) < o.size[2] / 2 + 0.25);
      const addGem = required ? savedPickups.has(path.length)
        : !blocked && canPlaceGem(walk.spawn, gems, point) && walk.validateSpawn(point).valid;
      path.push(point);
      if (addGem) gems.push(point);
      if (gems.length === count) {
        budget.attempts--;
        const definitions = makeObjects(walk.spawn, gems);
        const route = roundTrip(path, gems);
        if (definitions.every(o => o.position.every(n => Math.abs(n) <= 1e6)) &&
            !hitsRoute(route) && !definitions.some(hitsObject) &&
            canPlay(walk, regionId, definitions, route, budget, allowTurns, activePads)) {
          return { definitions, hint: initialHint(route, count), route };
        }
      } else {
        const game = search(step, allowTurns);
        if (game) return game;
      }
      if (addGem) gems.pop();
      path.pop();
    }
    return null;
  }

  if (prefix.length) return search(prefix[0], true);

  // Preserve the short straight route when possible, then explore corners.
  for (const direction of directions) {
    const game = search(direction, false);
    if (game) return game;
  }
  return search(directions[0], true);
}
