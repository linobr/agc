import { Box3, Vector3 } from 'three';
import { spawnPoint } from './walk.js';
import { mapBounds, reservedVolumes } from './walk-build.js';

const reach = 6, spacing = .5;

// Sample the current surface rather than an unrelated room or storey. One
// representative per cell keeps dense scans from crowding out open ground.
function nearby(walk, region) {
  const cells = new Map(), origin = walk.spawn, p = new Vector3();
  for (const t of region.triangles) {
    spawnPoint(t, t.getMidpoint(p));
    const d2 = p.distanceToSquared(origin);
    if (d2 > reach ** 2 || d2 < .01) continue;
    const key = Math.round(p.x / spacing) + ',' + Math.round(p.z / spacing);
    if (!cells.has(key) || cells.get(key).d2 > d2) cells.set(key, { point:p.clone(), d2 });
  }
  // A simple floor may have just two large faces, neither centred near an exit.
  // Project the missing grid positions lazily as the search expands.
  for (let x = Math.ceil((origin.x - reach) / spacing); x <= (origin.x + reach) / spacing; x++) {
    for (let z = Math.ceil((origin.z - reach) / spacing); z <= (origin.z + reach) / spacing; z++) {
      const key = x + ',' + z;
      if (cells.has(key)) continue;
      const point = new Vector3(x * spacing, origin.y, z * spacing);
      const d2 = point.distanceToSquared(origin);
      if (d2 >= .01 && d2 <= reach ** 2) cells.set(key, { point, d2, project:true });
    }
  }
  return [...cells.values()].sort((a,b) => a.d2 - b.d2);
}

// A relocated start is part of the proposed construction. Never change the
// live walk data, an authored spawn or an existing route during the search.
export async function findBuildStart(intent, state, tryPlan, { signal, progress } = {}) {
  const { walk, walkSettings, entries, scenery = [], definitions = [] } = state;
  if (walkSettings?.spawnMode !== 'auto' || state.route?.length || walk.bridgePath?.length) return;
  const region = walk.activeRegion;
  if (!region || !walk.spawn?.equals(walk.autoSpawn)) return;
  signal?.throwIfAborted();
  progress?.('Checking nearby player starts and testing the return trip…');
  const budget = {
    contacts: 650000, analyses: 150000, analysisCost: Math.max(15000, walk.inputTriangles),
    reserved: reservedVolumes(scenery, definitions),
    bounds: mapBounds(entries, walk),
    scanBounds: intent.kind === 'island' && intent.large && mapBounds(entries, walk, true),
  };
  const eye = walk.spawn.clone();
  eye.y += 1.25;
  const volume = new Box3(), clearance = new Vector3(.42, 0, .42);
  let attempts = 0, pauseAt = performance.now();
  for (const {point, project} of nearby(walk, region)) {
    if (attempts >= 160 || budget.analyses <= 0 || budget.contacts < 0) break;
    if (performance.now() >= pauseAt) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      pauseAt = performance.now() + 12;
    }
    if (project) {
      const hit = walk.support(point, .5, .5);
      if (hit?.triangle.regionId !== region.id) continue;
      spawnPoint(hit.triangle, point.setY(hit.height));
    }
    const direction = point.clone().sub(walk.spawn), distance = direction.length();
    if (distance > reach || Math.abs(direction.y) > 2 || walk.validateSpawn(point).regionId !== region.id) continue;
    volume.min.copy(point).sub(clearance);
    volume.max.copy(point).add(clearance);
    volume.max.y += 2.15;
    if (budget.reserved.some(box => box.intersectsBox(volume))) continue;
    if (walk.cameraClearance(eye, direction.normalize(), distance) < distance) continue;
    attempts++;
    const settings = { ...walkSettings, spawnMode:'manual', spawn:point.toArray() };
    const plan = tryPlan(intent, { ...state, walk:{ ...walk, spawn:point }, walkSettings:settings }, budget);
    if (plan) return { ...plan, spawnChange:{ spawnMode:'manual', spawn:settings.spawn },
      summary:'Move the player start ' + distance.toFixed(1) + ' m to the blue marker. ' + plan.summary };
  }
}
