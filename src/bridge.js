// A decorative wooden footbridge uses the same portable custom geometry
// as other props. It does not change the scan or add a walkable surface.
export function bridgeCount(noun) {
  if (/^(?:footbridge|bridge|(?:holz|fussgaenger)?brue?cke)$/.test(noun)) return 1;
  if (/^(?:footbridges|bridges|(?:holz|fussgaenger)?brue?cken)$/.test(noun)) return 3;
  return 0;
}

export function bridgeParts(color, budget) {
  const box = (x, y, z, width, height, depth, color) =>
    ({ shape: 'box', x, y, z, width, height, depth, color });
  const wood = color || '#c68950', beam = '#79462e';
  const parts = [box(0, .23, 0, 1.1, .14, 2.56, wood)];
  for (const z of [-1, 1]) parts.push(box(0, .08, z, 1, .16, .28, beam));
  // Keep both sides symmetrical even when the 32-part budget is shared
  // with other designs. Low-budget bridges use raised kerbs as rails.
  if (budget >= 5) {
    const tall = budget >= 9;
    for (const x of [-.5, .5]) {
      parts.push(box(x, tall ? .88 : .36, 0, .1, .12, 2.42, wood));
      if (tall) for (const z of [-1.1, 1.1]) parts.push(box(x, .56, z, .09, .52, .1, beam));
    }
  }
  const seams = Math.min(7, budget - parts.length);
  for (let i = 1; i <= seams; i++)
    parts.push(box(0, .302, 2.56 * (i / (seams + 1) - .5), .9, .008, .024, beam));
  return parts;
}

// Recognition survives a tint change and export without new project fields.
export function isBridgeDesign(parts) {
  return Array.isArray(parts) && parts.length >= 3 && parts[0]?.shape === 'box' &&
    parts[0].width === 1.1 && parts[0].depth === 2.56 && parts[0].y === .23 &&
    [-1, 1].every((z, i) => parts[i+1]?.z === z && parts[i+1].depth === .28);
}
