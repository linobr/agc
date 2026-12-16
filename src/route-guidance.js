import { pickupHint, simpleGameHint } from './gameplay.js';
import { rotateGround } from './look-controls.js';

// A tenth of a millimetre accommodates cross-platform spawn calculations.
export function samePoint(a, b, height = 0) {
  return Array.isArray(a) && Array.isArray(b) && a.length === 3 && b.length === 3 &&
    a.every(Number.isFinite) && b.every(Number.isFinite) &&
    Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] + height - b[1]) < 1e-4 &&
    Math.abs(a[2] - b[2]) < 1e-4;
}

// Generated paths double back over the same bends. Project onto the outward
// half so collecting a gem can reverse the direction without skipping a turn.
function project(route, player) {
  let best = null;
  for (let i = 0; i < (route.length - 1) / 2; i++) {
    const [x, , z] = route[i];
    const dx = route[i + 1][0] - x, dz = route[i + 1][2] - z;
    const lengthSquared = dx * dx + dz * dz;
    if (!lengthSquared) continue;
    const t = Math.max(0, Math.min(1, ((player.x - x) * dx + (player.z - z) * dz) / lengthSquared));
    const px = x + t * dx, pz = z + t * dz;
    const gap = Math.hypot(player.x - px, player.z - pz);
    if (!best || gap < best.gap) best = { x: px, z: pz, gap, index: i + t };
  }
  return best;
}

export const directions = [
  { x: 0, z: -1, key: 'W', arrow: '↑' },
  { x: 1, z: 0, key: 'D', arrow: '→' },
  { x: -1, z: 0, key: 'A', arrow: '←' },
  { x: 0, z: 1, key: 'S', arrow: '↓' },
];

export function towards(dx, dz, yaw) {
  const { x, z } = rotateGround(dx, dz, -yaw);
  if (Math.abs(x) > Math.abs(z)) return directions[x > 0 ? 1 : 2];
  return directions[z > 0 ? 3 : 0];
}

// The verifier follows these same inputs, including the turn back as soon as
// the player touches the last gem. No cursor to reset or save on respawn.
export function nextDirection(route, session, player, yaw = 0) {
  const gem = session.definitions.find(o => o.type === 'collectible' && !session.collected.has(o.id));
  const destination = gem
    ? route.findIndex(point => samePoint(point, gem.position, 0.7))
    : 0;
  const foot = project(route, player);
  if (!foot || destination < 0) return null;
  if (foot.gap > 0.75) {
    // A held key or a thumb can carry the player past the last pickup.
    // Allow one second of run-out along that leg on the same floor, never
    // a shortcut across a corner or a jump to a different level.
    const end = (route.length - 1) / 2;
    if (gem || foot.index !== end || foot.gap > 3 || !Number.isFinite(player.y)) return null;
    const [x, y, z] = route[end], prev = route[end - 1];
    const dx = x - prev[0], dz = z - prev[2];
    const lateral = Math.abs((player.x - x) * dz - (player.z - z) * dx) / Math.hypot(dx, dz);
    if (lateral > 0.31 || Math.abs(player.y - y) > 0.55) return null;
  }
  if (foot.gap > 0.31) return towards(foot.x - player.x, foot.z - player.z, yaw);
  const step = Math.sign(destination - foot.index);
  if (!step) return null;
  let next = step > 0 ? Math.floor(foot.index) + 1 : Math.ceil(foot.index) - 1;
  // Turn using the distance along the leg. Steering directly at the point
  // can flip the hint back and forth after a slight overshoot.
  if (next !== destination && Math.hypot(route[next][0] - foot.x, route[next][2] - foot.z) < 0.12) next += step;
  return towards(route[next][0] - route[next - step][0], route[next][2] - route[next - step][2], yaw);
}

// The HUD and the off-screen cue must point the same way, including at bends.
export function gameGuidance(route, session, player, yaw = 0, portal = null, lastPortal = null) {
  if (!session || !player || session.won || session.grace || session.mustReenter) return null;
  const simple = !route?.length;
  if (simple && !simpleGameHint(session, player)) return null;
  const objective = session.definitions.find(o => o.type === 'collectible' && !session.collected.has(o.id))
    || session.definitions.find(o => o.type === 'goal');
  if (!objective || !session.enabled.get(objective.id)) return null;
  if (portal) {
    const outside = portal.isOutside(player);
    const targetOutside = portal.isOutside({ x: objective.position[0], z: objective.position[2] });
    if (outside !== targetOutside) {
      const pad = outside ? portal.outside : portal.inside;
      const dx = pad.x - player.x, dz = pad.z - player.z;
      const distance = Math.hypot(dx, dz);
      if (lastPortal === pad && distance < .62) return { text: 'Step off the blue pad, then walk back onto it.' };
      const { arrow, key } = towards(dx, dz, yaw);
      return { text: `Press ${key} ${arrow} to reach the ${outside ? 'return' : 'blue'} portal.`,
        arrow, distance, position: pad.toArray() };
    }
  }
  const dx = objective.position[0] - player.x, dz = objective.position[2] - player.z;
  const direction = simple ? towards(dx, dz, yaw) : nextDirection(route, session, player, yaw);
  if (!direction) return { text: 'Off route. Restart to return to the start.' };
  const count = session.collected.size;
  const target = count === session.total ? 'return to the green goal' : pickupHint(objective, count, session.total);
  return {
    text: `Press ${direction.key} ${direction.arrow} to ${target}.`,
    position: objective.position, arrow: direction.arrow, distance: Math.hypot(dx, dz),
  };
}

export function routeHint(route, session, player) {
  return route?.length ? gameGuidance(route, session, player)?.text || '' : '';
}
