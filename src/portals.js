import { Vector3 } from 'three';

export const PORTAL_RADIUS = .53;

// Pair only explicit project metadata. A tilted, obstructed or
// incomplete pad must never teleport the player into empty space or a wall.
export function portalPairs(entries, support, clear) {
  const pairs = new Map();
  for (const { portal, root, kind, bodyType } of entries) {
    if (!portal || kind !== 'primitive' || bodyType !== 'static') continue;
    const { x, y, z } = root.scale;
    if (x < .9 || z < .9 || y <= 0 || y > .1 || x > 2 || z > 2 ||
        new Vector3(0, 1, 0).applyQuaternion(root.quaternion).y < .9999) continue;
    const top = root.position.clone();
    top.y += y / 2;
    const floor = support(top, .1, .08);
    if (!floor || !floor.triangle.staticSurface || Math.abs(floor.height - top.y) > .003 ||
        !clear(top.clone().setY(top.y + .01))) continue;
    if (!pairs.has(portal)) pairs.set(portal, []);
    pairs.get(portal).push(top);
  }
  return [...pairs.values()].filter(pair => pair.length === 2 && pair[0].distanceTo(pair[1]) > 2);
}

export function crossPortal(player) {
  const { position: p } = player;
  const inside = (pad, radius) => Math.abs(p.y - pad.y) < .12 && Math.hypot(p.x - pad.x, p.z - pad.z) < radius;
  if (player.lastPortal && Math.hypot(p.x - player.lastPortal.x, p.z - player.lastPortal.z) < .62) return false;
  player.lastPortal = null;
  for (const pair of player.data.portals) {
    const index = pair.findIndex(pad => inside(pad, PORTAL_RADIUS));
    if (index < 0) continue;
    player.lastPortal = pair[1 - index];
    p.copy(player.lastPortal);
    player.velocity.set(0, 0, 0);
    player.climb = null;
    player.latchedPads.clear();
    player.portalVersion++;
    return true;
  }
  return false;
}
