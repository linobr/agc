// A versioned terrain recipe is shared by generation, replay, reopen and
// offline play. Route coordinates never come from the language provider.
export function crossing(side='left') {
  const sign = side === 'right' ? 1 : -1;
  return {
    side, entry: -7, exit: -15, split: -3, merge: -18, finish: -31,
    branches: [
      { kind: 'bridge', x: sign * 3.6, jumps: [] },
      { kind: 'stones', x: -sign * 1.8, jumps: [-8.25, -11.3] },
    ],
    bonusX: -sign * 4.25,
  };
}

export function crossingFrom(name) {
  const match = /^agc-v3-(?:forest|island|desert|mountain)-(left|right)\.glb$/.exec(name);
  return match && crossing(match[1]);
}

// One itinerary per choice. A turn is a pair of axis-aligned walks, so
// both paths work on the single-arrow touch controls too.
export function itineraries(layout) {
  const { split, merge, finish, branches } = layout;
  return branches.map(({ kind, x, jumps }) => ({
    kind, jumps,
    points: [[0,split],[x,split],[x,merge],[0,merge],[0,finish]],
  }));
}
