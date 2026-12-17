import { MathUtils, Vector3 } from 'three';
import { sceneryHitsRoute, sceneryHitsScenery, scenerySize, scenerySupported } from './scenery.js';
import { validSceneryPlan } from './prompt-plan.mjs';

// Reserve the centre line through the deck and enough room to turn back.
// Place the widest models first, retaining the user's list order in the UI.
export function placeOnLanding(groups, { parts, checkedWalk, forward }) {
  const landing = parts.find(p => p.name === 'Island meadow' || p.name === 'Platform');
  if (!landing || !validSceneryPlan({ groups }) || groups.some(g => g.placement !== 'auto'))
    throw new Error('Choose a new island or platform for these models.');
  const center = new Vector3(...landing.position);
  center.y += landing.scale[1] / 2;
  const half = landing.scale[0] / 2;
  const side = new Vector3(forward.z, 0, -forward.x);
  const approach = [center.clone().addScaledVector(forward, -half).toArray(), center.toArray()];
  const requests = groups.flatMap(({ count, placement, ...model }) => Array(count).fill(model))
    .map((model, index) => ({ model, index, radius: scenerySize(model).radius }))
    .sort((a, b) => b.radius - a.radius);
  const placed = [];
  for (const { model, index, radius } of requests) {
    const room = half - radius - .06;
    const spots = [];
    if (room > 0) for (const lateral of [1, -1, .5, -.5, 0]) for (const depth of [.64, -.64, 1, -1, 0]) {
      const loc = center.clone().addScaledVector(side, room * lateral).addScaledVector(forward, room * depth);
      const item = { ...model, position: loc.toArray(), yaw: Math.atan2(center.x - loc.x, center.z - loc.z) };
      if (sceneryHitsRoute(item, approach, .48) || placed.some(o => sceneryHitsScenery(item, o, .14))) continue;
      spots.push(item);
    }
    const item = spots.find(o => scenerySupported(o, checkedWalk));
    if (!item) {
      const error = new Error('These models do not all fit on the new landing with a clear path. Try smaller or fewer models. Nothing was added.');
      error.code = 'LANDING_FULL';
      throw error;
    }
    placed[index] = { ...item, id: MathUtils.generateUUID() };
  }
  return placed;
}
