// A river is a short decorative strip on existing ground. It uses the
// ordinary bounded custom parts so projects and offline games stay portable.
export function riverCount(noun) {
  if (/^(?:river|stream|brook|fluss|bach)$/.test(noun)) return 1;
  if (/^(?:rivers|streams|brooks|fluesse|flusse|baeche|bache)$/.test(noun)) return 3;
  return 0;
}

export function riverParts(color, budget) {
  const parts = [];
  // Keep enough room for every separately colored or sized group in
  // the 32-part request limit. Even eight distinct rivers get four bends.
  const segments = Math.min(8, budget);
  for (let i = 0; i < segments; i++) {
    const t = i / (segments - 1);
    const x = .21 * Math.sin(2 * Math.PI * t), z = 1.9 * (t - .5);
    // The shallow overlapping ellipses have slightly different heights
    // to avoid depth flicker. Every bend gets ground support checks.
    const height = .084 - i * .004;
    parts.push({ shape: 'cylinder', color: color || '#239ed1', x, y: height / 2, z,
      width: .65, height, depth: .3 + 1.9 / (segments - 1) });
  }
  const ripple = (x, y, z, depth) => ({
    shape: 'sphere', color: '#a9f3ff', x, y, z, width: .06, height: .015, depth,
  });
  const stone = (x, z, width, height) => ({
    shape: 'sphere', color: '#929f94', x, y: height / 2, z, width, height, depth: width * 1.16,
  });
  if (budget > segments) parts.push(...[
    ripple(.23, .083, -.65, .24), ripple(-.21, .066, .58, .28), ripple(.02, .075, -.03, .19),
    stone(-.13, -.57, .21, .16), stone(.16, .63, .19, .14), stone(-.16, -.38, .13, .11),
    ripple(.34, .080, -.54, .14), ripple(-.33, .066, .52, .13),
  ].slice(0, budget - segments));
  return parts;
}

// Recognize the local pattern after tinting or reopening a saved project.
// No new schema field and no assumption that every blue custom shape is water.
export function isRiverDesign(parts) {
  if (!Array.isArray(parts)) return false;
  const count = Math.min(8, parts.length);
  return count >= 4 && parts.slice(0, count).every(({ shape, width, z }, i) =>
    shape === 'cylinder' && width === .65 && z === 1.9 * (i / (count - 1) - .5));
}
