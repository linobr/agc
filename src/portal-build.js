import { Box3, MathUtils } from 'three';
import { frame, design, reservedVolumes, trialWalk } from './walk-build.js';
import { LIMITS, WalkPlayer } from './walk.js';
import { routeGap } from './scenery-clearance.js';

// A portal is an explicit alternative, never a hole in the scanned wall.
// Walk to the indoor pad, cross the actual outdoor deck and return via the
// same pair. An unrelated pad, fall or launch invalidates the whole plan.
function roundTrip(check, definitions, path, target) {
  const player = new WalkPlayer(check, definitions);
  const along = () => path.forward.dot(player.position.clone().sub(check.spawn));
  const step = 1 / 120;
  for (let i = 0; i < 60 && !player.grounded; i++) player.step(step);
  if (!player.grounded) return false;
  for (const sign of [1, -1]) {
    const reached = () => sign === 1 ? along() >= target : along() <= .02;
    for (let i = 0; i < 760 && !reached(); i++) {
      player.step(step, sign * path.forward.x, sign * path.forward.z);
      if (player.launchVersion || player.respawnVersion > 1 || player.portalVersion > 2) return false;
    }
    for (let i = 0; i < 8 && !player.grounded; i++) player.step(step);
    if (!reached() || !player.grounded || player.portalVersion !== (sign === 1 ? 1 : 2)) return false;
  }
  return player.position.distanceTo(check.spawn) < .25;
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

export function portalBuild({ kind, direction = 'auto' }, state) {
  const { walk, entries, walkSettings, definitions = [], scenery = [], route, groups = [] } = state;
  const capacity = Math.min(500 - entries.length, Math.floor((LIMITS.triangles - walk.triangles.length) / 12));
  if (capacity < 5) return;
  const bounds = new Box3();
  for (const t of walk.triangles) bounds.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
  const reserved = reservedVolumes(scenery, definitions);
  const directions = direction === 'auto' ? ['front', 'right', 'left', 'back'] : [direction];
  let remaining = 4;
  for (const distance of [1.65, 1.2, 2.25]) for (const dir of directions) {
    const path = frame(walk.spawn, dir, 0);
    const floor = indoorSite(walk, path, distance, route, reserved);
    if (floor == null) continue;
    const axis = path.forward.x ? 'x' : 'z';
    const sign = path.forward[axis];
    const outside = (bounds[sign > 0 ? 'max' : 'min'][axis] - walk.spawn[axis]) * sign + 3;
    if (outside > 50) continue;
    const y = floor + .001, bank = { near: outside + 1.6, y, overlap: .1 };
    const plan = design(path, bank, kind, capacity - 3, !!groups.length);
    const box = path.range(outside - 1.6, plan.end + plan.landing + .1, y - 2, y + 4, 2.6);
    if (reserved.some(b => b.intersectsBox(box))) continue;
    const portal = MathUtils.generateUUID();
    const pad = (name, d) => ({ name, color: '#118bff', portal,
      position: path.point(d, floor + .012).toArray(), scale: [1.06, .04, 1.06] });
    plan.parts.push({ name: 'Outside landing', color: '#55768c',
      position: path.point(outside, floor - .1).toArray(), scale: [3.2, .2, 3.2] },
      pad('Portal · Room', distance), pad('Portal · Outside', outside));
    if (plan.parts.some(p => p.position.some(n => Math.abs(n) > 1e6))) continue;
    if (remaining === 0) return;
    remaining--;
    const check = trialWalk(entries, walk, plan.parts, walkSettings);
    if (!check || !roundTrip(check, definitions, path, plan.target)) continue;
    const hint = path.key + ' onto the blue portal and across the bridge';
    return { parts: plan.parts, portal: true, checkedWalk: check, forward: path.forward, hint,
      summary: 'No direct exit found. Two blue portals lead to an outside landing and a ' +
        plan.gap + ' m bridge to a new ' + kind + '. Tested both ways. Hold ' + hint + '.' };
  }
}
