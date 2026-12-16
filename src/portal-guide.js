import { Vector3 } from 'three';

// Ordinary paths may also contain four points. Only allow a portal crossing
// when the two inner points match the active pads of a single live pair.
export function portalRoute(walk) {
  const path = walk?.bridgePath;
  if (path?.length !== 4 || !walk.spawn || !walk.portals?.length) return null;
  const [home, room, landing, end] = path.map(p => new Vector3(...p));
  if (home.distanceTo(walk.spawn) > .01) return null;
  const axis = Math.abs(end.x - home.x) > Math.abs(end.z - home.z) ? 'x' : 'z';
  const side = axis === 'x' ? 'z' : 'x';
  const sign = Math.sign(end[axis] - home[axis]);
  const along = point => (point[axis] - landing[axis]) * sign;
  if (![room, landing, end].every(p => Math.abs(p[side] - home[side]) < .001) ||
      along(home) >= along(room) || along(room) >= -2 || along(end) <= 0) return null;
  for (const pair of walk.portals) {
    const index = pair.findIndex(pad => room.distanceTo(pad) < .001);
    if (index < 0 || landing.distanceTo(pair[1 - index]) >= .001) continue;
    // The landing extends 1.6 m inward. The scan ends 3 m before its centre.
    return { home, inside: pair[index], outside: pair[1 - index], end, axis, sign,
      isOutside: point => along(point) > -2 };
  }
  return null;
}

export function walkDestination(route, player) {
  const { position: p } = player;
  if (!route.isOutside(p)) {
    if (route.outdoors || player.lastPortal === route.inside) route.returning = true;
    route.outdoors = false;
    if (route.home.distanceTo(p) < .3) route.returning = false;
    return route.returning ? [route.home, 'Room start'] : [route.inside, 'Blue portal'];
  }
  route.outdoors = true;
  if (route.end.distanceTo(p) < .65) route.returning = true;
  return route.returning ? [route.outside, 'Return portal'] : [route.end, 'Cross bridge'];
}
