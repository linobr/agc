import { placeScenery } from './scenery.js';

// A mixed request has no complete plan until the custom geometry arrives.
// Check known footprints together before spending credits. Discard the trial
// positions so the full proposal still uses the original group order.
export function preflightScenery(expected, state, relative) {
  const presets = expected.filter(group => group.kind !== 'custom').map(group => ({
    scale: 1, color: null, placement: 'auto', ...group, parts: [],
  }));
  if (presets.length) placeScenery(presets, state, relative);
}
