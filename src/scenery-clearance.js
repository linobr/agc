import { itemSize } from './item-model.js';
import { assetById } from './asset-catalog.mjs';

// Conservative horizontal radius and height. Reserve the whole crown of a
// tree and room for the player to pass props on the generated route.
const dimensions = {
  tree:[.69,2.68], rock:[.64,.75], bush:[.57,.78], flower:[.21,.84], bench:[.74,1.02],
  table:[.8,.79], chair:[.39,1.02], lamp:[.32,2.47], crate:[.58,.8], barrel:[.4,.99],
  fence:[.9,1.13], sign:[.54,1.38], tent:[1.36,1.56], house:[1.82,3.26], car:[1.49,1.28], mushroom:[.37,.65],
};
// Model files and their clearance boxes use the same centered, grounded
// coordinates. The catalog already accounts for the GLB's native scale.
export function placementParts(item) {
  if (item.kind==='item') return [itemSize(item.glb).part];
  if (item.kind === 'custom') return item.parts;
  if (item.kind === 'asset') {
    const entry = assetById(item.assetId);
    if (!entry) throw new Error('This model is not in the AGC library.');
    return entry.parts;
  }
}
export function scenerySize(item) {
  const { kind, scale } = item, parts = placementParts(item);
  const [radius,height] = parts ? [
    Math.max(...parts.map(p => Math.hypot(Math.abs(p.x)+p.width/2,Math.abs(p.z)+p.depth/2))),
    Math.max(...parts.map(p => p.y+p.height/2)),
  ] : dimensions[kind];
  return { radius: radius*scale, height: height*scale };
}

// Automatic placement leaves a gap. Manual edits only need a warning when
// the reserved volumes intersect, not when props are on separate floors.
export function sceneryHitsScenery(a, b, margin = 0) {
  const [ax,ay,az] = a.position, [bx,by,bz] = b.position;
  const first = scenerySize(a), second = scenerySize(b);
  return ay < by+second.height && by < ay+first.height &&
    Math.hypot(ax-bx,az-bz) < first.radius+second.radius+margin;
}

// Use the same checks whether the designer adds gameplay or scenery first.
// Height matters on stacked floors. A patrol also needs its travel corridor.
export function sceneryHitsObject(item, object, margin = .12) {
  const [x,y,z] = item.position, [ox,oy,oz] = object.position;
  const [w,h,d] = object.size;
  const { radius, height } = scenerySize(item);
  if (oy-h/2 >= y+height+margin || oy+h/2 <= y-margin) return false;
  const patrol = object.behavior === 'patrol' ? object.radius : 0;
  const dx = Math.abs(ox-x) - w/2 - (object.axis === 'x' ? patrol : 0);
  const dz = Math.abs(oz-z) - d/2 - (object.axis === 'z' ? patrol : 0);
  return Math.hypot(Math.max(dx,0), Math.max(dz,0)) < radius+margin;
}

// Project onto each segment, accounting for changes of elevation when a
// prop is supplied. Enemy placement only needs the horizontal distance.
export function routeGap(x, z, route, base = -Infinity, top = Infinity) {
  let gap = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [ax, ay, az] = route[i - 1];
    const dx = route[i][0] - ax, dz = route[i][2] - az;
    let t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const dy = route[i][1]-ay, y = ay + t*dy;
    // The nearest point on a ramp may be clear while the next part of
    // the same segment passes through the prop. Clip to player height.
    if (y > top+.1 || y+1.8 < base) {
      if (!dy) continue;
      t = ((y > top+.1 ? top+.1 : base-1.8) - ay) / dy;
      if (t < 0 || t > 1) continue;
    }
    gap = Math.min(gap, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return gap;
}

export function sceneryHitsRoute(item, route, margin = .42) {
  if (!route?.length) return false;
  const [x,y,z] = item.position;
  const { radius, height } = scenerySize(item);
  return routeGap(x,z,route,y,y+height) < radius+margin;
}
