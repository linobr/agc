import { MathUtils } from 'three';
import { buildCapacity, frame, design, mapBounds, reservedVolumes, trialWalk } from './walk-build.js';
import { WalkPlayer } from './walk.js';
import { routeGap } from './scenery-clearance.js';

// A portal is an explicit alternative, never a hole in the scanned wall.
// Walk to the indoor pad, cross the actual outdoor deck and return via the
// same pair. An unrelated pad, fall or launch invalidates the whole plan.
function roundTrip(check, definitions, path, target, distance, outside, floor, padTop) {
  const player = new WalkPlayer(check, definitions);
  const indoor = path.point(distance, padTop), outdoor = path.point(outside, padTop);
  const intended = check.portals.find(([a, b]) => a.distanceTo(indoor) < .001 && b.distanceTo(outdoor) < .001);
  if (!intended) return false;
  // Only the indoor approach and the stretch beyond the landing are on foot.
  // Use the true size of the island and the same speed allowance as the deck planner.
  const maxSteps = Math.ceil((distance + target - outside) / .025) + 80;
  const step = 1 / 120;
  for (let i = 0; i < 60 && !player.grounded; i++) player.step(step);
  if (!player.grounded || player.launchVersion) return false;
  for (const sign of [1, -1]) {
    const end = sign === 1 ? path.point(target, floor) : check.spawn;
    const uses = sign === 1 ? 1 : 2;
    const reached = () => player.portalVersion === uses &&
      Math.hypot(player.position.x - end.x, player.position.z - end.z) < .15 &&
      Math.abs(player.position.y - end.y) < .2;
    for (let i = 0; i < maxSteps && !reached(); i++) {
      const oldVersion = player.portalVersion;
      player.step(step, sign * path.forward.x, sign * path.forward.z);
      if (player.launchVersion || player.respawnVersion > 1 || player.portalVersion > uses) return false;
      if (oldVersion !== player.portalVersion && player.lastPortal !== intended[sign === 1 ? 1 : 0]) return false;
    }
    for (let i = 0; i < 8 && !player.grounded; i++) player.step(step);
    if (!reached() || !player.grounded || player.launchVersion || player.respawnVersion > 1) return false;
  }
  return player.position.distanceTo(check.spawn) < .25 && intended;
}

// A level, unobstructed square, away from gameplay objects and the existing route.
function indoorSite(walk, path, d, route, reserved) {
  const p = path.point(d, walk.spawn.y);
  const hit = walk.support(p, .15, .22);
  if (!hit?.triangle.regionId || routeGap(p.x, p.z, route || []) < 1) return;
  const y = hit.height;
  for (const along of [-.46, 0, .46]) for (const side of [-.46, 0, .46]) {
    const probe = walk.support(path.point(d + along, y, side), .055, .055);
    if (!probe?.triangle.regionId || Math.abs(probe.height - y) > .024) return;
  }
  const box = path.range(d - .58, d + .58, y + .03, y + 2, .58);
  if (reserved.some(b => b.intersectsBox(box)) || walk.trianglesIn(box, true).some(t => box.intersectsTriangle(t))) return;
  return y;
}

// A narrow strip of level floor often falls between the preferred distances.
// The whole pad must fit, and remain at least a capsule radius from the start.
const distances = new Set([1.65, 1.2, 2.25]);
for (let cm = 100; cm <= 350; cm += 10) distances.add(cm / 100);

export function portalBuild({ kind, direction = 'auto', large = false, portal:requested = false }, state, retry) {
  const { walk, entries, walkSettings, definitions = [], scenery = [], route, groups = [] } = state;
  if (!walk?.spawn || !['island', 'platform'].includes(kind)) return;
  const capacity = buildCapacity(entries, walk);
  if (capacity < 5) return;
  const bounds = retry?.bounds ?? mapBounds(entries, walk);
  const reserved = retry?.reserved ?? reservedVolumes(scenery, definitions);
  const sides = ['front', 'right', 'left', 'back'];
  if (direction !== 'auto' && !sides.includes(direction)) return;
  const directions = direction === 'auto' ? sides : [direction];
  // When the normal raised pad would act as a wall, recess it. Leave
  // 1 mm above the supporting floor so it is still a distinct surface.
  const padRise = (walkSettings?.stepHeight ?? walk.stepHeight) < .032 ? .001 : .032;
  let remaining = 4;
  for (const distance of distances) for (const dir of directions) {
    const path = frame(walk.spawn, dir, 0);
    const floor = indoorSite(walk, path, distance, route, reserved);
    if (floor == null) continue;
    const axis = path.forward.x ? 'x' : 'z';
    const sign = path.forward[axis];
    const outside = (bounds[sign > 0 ? 'max' : 'min'][axis] - walk.spawn[axis]) * sign + 3;
    if (outside > 50) continue;
    const y = floor + .001, bank = { near: outside + 1.6, y, overlap: .1 };
    const plan = design(path, bank, kind, capacity - 3, !!groups.length, large);
    const deck = path.range(outside - 1.7, plan.end + .1, y - 2, y + 4, 1.7);
    const destination = path.range(plan.end - .1, plan.end + plan.landing + .1, y - 2, y + 4, plan.landing / 2 + .1);
    if (reserved.some(b => b.intersectsBox(deck) || b.intersectsBox(destination))) continue;
    const portal = MathUtils.generateUUID(), padTop = floor + padRise;
    const pad = (name, d) => ({ name, color: '#118bff', portal,
      position: path.point(d, padTop - .02).toArray(), scale: [1.06, .04, 1.06] });
    plan.parts.push({ name: 'Outside landing', color: '#55768c',
      position: path.point(outside, floor - .1).toArray(), scale: [3.2, .2, 3.2] },
      pad('Portal · Room', distance), pad('Portal · Outside', outside));
    if (plan.parts.some(p => p.position.some(n => Math.abs(n) > 1e6))) continue;
    if (remaining === 0 || retry?.analyses <= 0) return;
    if (retry) retry.analyses -= retry.analysisCost;
    remaining--;
    const check = trialWalk(entries, walk, plan.parts, walkSettings);
    const pair = check && roundTrip(check, definitions, path, plan.target, distance, outside, floor, padTop);
    if (!pair) continue;
    // Save pad centres from the verified collision geometry. The guide only
    // enables a crossing if both pads still form the same working pair.
    const waypoints = [check.spawn, ...pair, path.point(plan.target, floor)].map(p => p.toArray());
    const hint = path.key + ' onto the blue portal and across the bridge';
    return { parts: plan.parts, portal: true, waypoints, checkedWalk: check, forward: path.forward, hint,
      summary: (requested ? '' : 'No direct exit found. ') + 'Two blue portals lead to an outside landing and a ' +
        plan.gap + ' m bridge to a new ' + kind + plan.size + '. Tested both ways. Hold ' + hint + '.' };
  }
}
