// GLB coordinates are metres. Size can suggest a useful preset, but cannot
// establish whether an exporter encoded the real-world scale correctly.
export function roomSized(x, height, z) {
  return Math.min(x, z) >= 1 && Math.max(x, z) >= 1.5 && Math.max(x, z) <= 40 &&
    height >= 1.85 && height <= 6;
}

export function scanScale(dimensions) {
  const [x, height, z] = dimensions;
  const length = Math.max(x, z);
  const room = roomSized(x, height, z);
  // Reserve automatic map enlargement for sub-metre miniatures when no
  // player fits. A missing start in a room can be a collision problem.
  const miniature = length > 0 && length < 1 && height < 1;
  const canFit = length > 0 && length < 4 && !room;
  const centimetres = roomSized(x / 100, height / 100, z / 100);
  const millimetres = roomSized(x / 1000, height / 1000, z / 1000);
  // 0.01 is the smallest scale the saved project can represent. Never
  // suggest a 0.001 transform that would prevent reopening the project.
  const suggestedFactor = centimetres ? .01 : null;
  const hint = centimetres ? 'Possible centimetres. Check a known length before rescaling.' :
    millimetres ? 'Possible millimetres. Check the source units and export in metres.' :
    room ? 'Room-sized scan. Check a known length to confirm.' : 'One file unit is treated as one metre.';
  const format = value => String(Number(value.toFixed(value < .1 ? 4 : 2)));
  const message = 'Imported at 1:1 · ' + format(x) + ' × ' + format(z) + ' m, ' + format(height) + ' m high. ' + hint;
  return { room, miniature, canFit, length, suggestedFactor, message };
}

export function scaleForLength(measuredMetres, actualMetres) {
  const valid = value => Number.isFinite(value) && value > 0;
  if (!valid(measuredMetres) || !valid(actualMetres) || !valid(actualMetres / measuredMetres))
    throw new Error('Enter positive lengths in metres.');
  return actualMetres / measuredMetres;
}

// Scale around the existing floor centre, including scans whose origin is
// far from the mesh. Validate a complete pose before touching the scene.
export function scaledPose(root, { size, center, box }, factor) {
  const scale = root.scale.clone().multiplyScalar(factor);
  const anchor = center.clone().setY(box.min.y);
  const position = root.position.clone().sub(anchor).multiplyScalar(factor).add(anchor);
  if (!Number.isFinite(factor) || factor <= 0 ||
      !scale.toArray().every(n => Math.abs(n) >= .01 && Math.abs(n) <= 10000) ||
      !size.toArray().every(n => n * factor <= 10000) ||
      !position.toArray().every(n => Math.abs(n) <= 1e6))
    throw new Error('This map size is outside the supported range. Original scale kept.');
  return { scale, position };
}

// A scan may include an upward-facing roof larger than the visible floor.
// Prefer a broad, flat region beneath it without changing region IDs,
// manual spawn validation or the fallback to other clear surfaces.
export function roomFloorRegions(regions) {
  const upper = regions[0];
  if (regions.length < 2 || upper.area < 2 || upper.maxHeight - upper.minHeight > .4) return regions;
  const floors = regions.slice(1).filter(region => {
    const gap = upper.center.y - region.center.y;
    return gap >= 1.85 && gap <= 6 && region.area >= Math.max(1.5, upper.area * .15) &&
      region.maxHeight - region.minHeight <= .4;
  });
  if (!floors.length) return regions;
  const bounds = region => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const { a, b, c } of region.triangles) {
      minX = Math.min(minX, a.x, b.x, c.x);
      maxX = Math.max(maxX, a.x, b.x, c.x);
      minZ = Math.min(minZ, a.z, b.z, c.z);
      maxZ = Math.max(maxZ, a.z, b.z, c.z);
    }
    return { minX, minZ, maxX, maxZ };
  };
  const roof = bounds(upper);
  const floor = floors.find(region => {
    const b = bounds(region);
    const x = Math.min(roof.maxX, b.maxX) - Math.max(roof.minX, b.minX);
    const z = Math.min(roof.maxZ, b.maxZ) - Math.max(roof.minZ, b.minZ);
    return roomSized(x, upper.center.y - region.center.y, z) && x * z >= region.area * .65;
  });
  return floor ? [floor, ...regions.filter(region => region !== floor)] : regions;
}

// Use an actual triangle near the area-weighted centre of a flat indoor
// floor. A centroid alone can lie over a hole or inside furniture.
export function roomSpawnTriangle(region) {
  if (region.triangles.length < 8 || region.area < 2 || region.maxHeight - region.minHeight > .4) return null;
  const point = region.center.clone();
  let best = null, distance = Infinity;
  for (const triangle of region.triangles) {
    const d = triangle.getMidpoint(point).distanceToSquared(region.center);
    if (d < distance) {
      distance = d;
      best = triangle;
    }
  }
  return best;
}
