import { Box3, BoxGeometry, Mesh, Vector3 } from 'three';
import { scenerySize } from './scenery-clearance.js';
import { analyzeWalk, LIMITS, WalkPlayer } from './walk.js';

export const LARGE_ISLAND_SIZE = 12;

// Cardinal axes keep the deck, its collision surface and the movement hint
// aligned. Distances along each ray are measured from the actual player start.
const directions = {
  back: [0, 1, 'S'], right: [1, 0, 'D'], left: [-1, 0, 'A'], front: [0, -1, 'W'],
};

export function frame(spawn, direction, offset, lead = 0) {
  const [dx, dz, key] = directions[direction];
  const forward = new Vector3(dx, 0, dz), across = new Vector3(dz, 0, dx);
  const point = (along, y, lateral = 0) => spawn.clone().setY(y)
    .addScaledVector(forward, along + lead).addScaledVector(across, offset + lateral);
  const range = (start, end, base, top, halfWidth) => new Box3().setFromPoints([
    point(start, base, -halfWidth), point(end, top, halfWidth),
  ]);
  const side = dx ? (offset > 0 ? 'S' : 'W') : (offset > 0 ? 'D' : 'A');
  const first = lead > 0 ? key : dx ? (dx > 0 ? 'A' : 'D') : (dz > 0 ? 'W' : 'S');
  return { point, range, forward, across, key, side, offset, direction, lead, first, halfWidth: lead ? .59 : 1 };
}

export function reservedVolumes(scenery, definitions) {
  const boxes = scenery.map(item => {
    const { radius, height } = scenerySize(item);
    const center = new Vector3(...item.position);
    center.y += height / 2;
    return new Box3().setFromCenterAndSize(center, new Vector3(radius * 2, height, radius * 2));
  });
  for (const item of definitions) {
    const size = new Vector3(...item.size);
    if (item.behavior === 'patrol') size[item.axis] += 2 * item.radius;
    boxes.push(new Box3().setFromCenterAndSize(new Vector3(...item.position), size));
  }
  return boxes;
}

// Find the first loss of support along an approach. Refine the bank to a
// few millimetres so the deck overlaps it rather than floating off the lip.
function banks(walk, path, seekBank) {
  const { point, offset } = path;
  const sample = (d, y, side = 0) => walk.support(point(d, y, side), .17, .19);
  let y = walk.support(walk.spawn, .1, .3)?.height;
  if (y == null) return;
  // A second turn can reach a shore through a side passage. Try only
  // approaches supported at every sample and clear at both turns. The
  // actual capsule below, rather than these probes, must fit both ways.
  for (let n = .25; n <= Math.abs(path.lead); n += .25) {
    const hit = sample(Math.sign(path.lead) * n - path.lead, y, -offset);
    if (!hit) return;
    y = hit.height;
  }
  if (path.lead && !walk.clear(point(0, y + .04, -offset))) return;
  for (let n = .25; n <= Math.abs(offset); n += .25) {
    const hit = sample(0, y, Math.sign(offset) * n - offset);
    if (!hit) return;
    y = hit.height;
  }
  if (path.lead && !walk.clear(point(0, y + .04))) return;
  let near = 0;
  for (; near < 32; near += .25) {
    const hit = sample(near + .25, y);
    if (!hit) break;
    y = hit.height;
    if (near % .5 === 0 && !walk.clear(point(near + .25, y + .04))) return;
  }
  if (near < .5 || near >= 32) return;
  function lip(d, sign) {
    for (let step = .125; step > .002; step /= 2)
      if (sample(d + step * sign, y)) d += step * sign;
    return d;
  }
  near = lip(near, 1);
  const contact = sample(near - (path.lead ? .16 : .06), y);
  if (!contact) return;
  y = contact.height;
  // Require a usable width at the joint. Reject single-point contacts,
  // highly sloped banks and steps the level deck would cut through.
  const touches = d => [0, -.42, .42].every(side => {
    const hit = sample(d, y, side);
    return hit && Math.abs(hit.height - y) < .012;
  });
  // A chamfered shoreline needs extra overlap under one side of the
  // deck. Never extend that overlap back into the approach to the start.
  const overlap = (path.lead ? [.22, .38, .55, .95] : [.09, .55, .95]).find(n => near - n > .3 && touches(near - n + .03));
  if (!overlap) return;
  if (seekBank) {
    for (let d = near + .25; d <= near + 12; d += .25) {
      if (!sample(d, y)) continue;
      const far = lip(d, -1);
      const farOverlap = [.09, .55, .95].find(n => touches(far + n - .03));
      if (far - near >= 1 && farOverlap && touches(far + farOverlap + .8))
        return { near, y, far, overlap, farOverlap };
      break;
    }
  }
  return { near, y, overlap };
}

// The original mesh may extend past its simplified collision proxy. Keep
// the destination beside the whole scan, even on a map with several floors.
export function mapBounds(entries, walk, scanOnly = false) {
  const bounds = new Box3();
  for (const t of walk.triangles) {
    if (!scanOnly || t.isScan) bounds.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
  }
  for (const entry of entries) if (entry.kind === 'model') bounds.expandByObject(entry.root);
  return bounds;
}

export function design(path, bank, kind, capacity, dressed, large = false) {
  const { near, y, far } = bank;
  const pier = kind === 'pier', island = kind === 'island';
  const world = island && large;
  const gap = far ? far - near : island ? bank.span ?? 7 : 5;
  const end = near + gap;
  const landing = far || pier ? 0 : world ? LARGE_ISLAND_SIZE : island ? 5 : 3;
  const target = far ? end + bank.farOverlap + .8 : pier ? end - .72 : end + landing / 2;
  const parts = [];
  function box(name, color, along, side, height, width, thickness, length) {
    const position = path.point(along, y + height, side).toArray();
    const scale = path.forward.x ? [length, thickness, width] : [width, thickness, length];
    parts.push({ name, color, position, scale });
  }
  // Overlap the banks by at least 9 cm. Recess the top 1 mm to avoid
  // coplanar faces. New landings meet the deck at exactly the same height.
  const start = near - bank.overlap, finish = far ? end + bank.farOverlap : end;
  box(pier ? 'Pier deck' : 'Bridge deck', '#af7540', (start + finish) / 2, 0, -.101, path.halfWidth * 2, .2, finish - start);
  if (landing)
    box(island ? 'Island meadow' : 'Platform', island ? '#87b94d' : '#c99056', target, 0, -.091, landing, .18, landing);
  if (world && parts.length + 3 <= capacity) {
    box('Island soil', '#996038', target, 0, -.41, landing - .16, .46, landing - .16);
    box('Island cliff', '#69757b', target, 0, -.98, landing - .72, .68, landing - .86);
    box('Island stone', '#47575d', target + .22, -.23, -1.61, landing - 2, .58, landing - 2.2);
  } else if (island && parts.length + 2 <= capacity) {
    box('Island soil', '#955f3e', target, 0, -.74, landing - .08, 1.12, landing - .08);
    box('Island stone', '#47575d', target, 0, -1.44, landing - .48, .28, landing - .48);
  }
  // Add detail only in complete sets. A nearly full project can still
  // accommodate the functional deck and landing without decorative trim.
  const spans = Math.ceil(gap / 2.5);
  if (parts.length + 2 * (spans + 3) <= capacity) {
    for (const side of [.08 - path.halfWidth, path.halfWidth - .08]) {
      for (let i = 0; i <= spans; i++)
        box('Post', '#75402c', near + .16 + i * (gap - .32) / spans, side, .39, .14, .88, .14);
      for (const h of [.3, .72])
        box('Rail', '#c58d54', near + gap / 2, side, h, .09, .105, gap - .28);
    }
  }
  if (island && !dressed) {
    // Leave a level central corridor and a clear turnaround. When models
    // were requested, the placement pass needs the full, unobstructed lawn.
    const rise = world && parts.length + 2 <= capacity ? .16 : 0;
    if (rise) {
      box('Grassy rise', '#6fa545', target + 3.8, -3.7, rise / 2 - .001, 3.3, rise, 3.3);
      box('Grassy rise', '#77aa47', target - 1.7, 4.2, rise / 2 - .001, 2.9, rise, 4.2);
    }
    const trees = world ? [
      [-4.15, 4.05, 1.55, rise], [4.5, -2.7, 1.32, rise], [4.2, 3.9, .93],
      [-4.6, -2.4, .82], [-2.95, 2.95, .9, rise], [3.55, -1.55, .73, rise],
    ] : [[-1.68, 1.25, 1.22], [1.7, .23, .91], [-1.71, -1.28, .61]];
    for (const [side, distance, scale, base = 0] of trees) {
      if (parts.length + 4 > capacity) break;
      box('Trunk', '#75402c', target + distance, side, base + .35 * scale, .22 * scale, .7 * scale, .22 * scale);
      for (const [h, w, color] of [[.92, 1.04, '#0f704e'], [1.4, .8, '#168f61'], [1.88, .5, '#39ab73']])
        box('Pine', color, target + distance, side, base + h * scale, w * scale, .54 * scale, w * scale);
    }
    if (world && parts.length + 4 <= capacity) {
      for (const [side, distance] of [[2.95, 3.3], [-3.8, -1.25]]) {
        box('Boulder', '#718188', target + distance, side, .23, 1.03, .47, .78);
        box('Boulder', '#9aaaab', target + distance - .35, side + .52, .13, .64, .28, .52);
      }
    }
  }
  const size = world ? ' (' + landing + ' × ' + landing + ' m)' : '';
  return { parts, target, end, landing, gap, size };
}

function clearSite(walk, path, bank, design, reserved) {
  const { near, y } = bank;
  const { end, landing } = design;
  // Check the complete span, not just a few probe points. A wall, another
  // player's platform or a low ceiling can sit between any two samples.
  const empty = box => !walk.trianglesIn(box, true).some(t => box.intersectsTriangle(t));
  const from = near - bank.overlap, to = end + (bank.farOverlap || 0);
  if (!empty(path.range(near + .04, end - .04, y + .02, y + 2, path.halfWidth))) return false;
  // Allow the angled shore to run under a corner of the deck, but
  // nothing else may occupy its underside between the two joints.
  const gapStart = near + (bank.overlap > .1 ? 1.05 : .04);
  const gapEnd = end - (bank.farOverlap > .1 ? 1.05 : .04);
  if (gapStart < gapEnd && !empty(path.range(gapStart, gapEnd, y - .21, y + .02, path.halfWidth))) return false;
  const depth = landing === LARGE_ISLAND_SIZE ? 2 : landing === 5 ? 1.6 : .2;
  const height = landing === LARGE_ISLAND_SIZE ? 4 : landing === 5 ? 2.8 : 2;
  if (landing && !empty(path.range(end, end + landing, y - depth, y + height, landing / 2))) return false;
  const deck = path.range(from - .03, to + .03, y - .25, y + 2, path.halfWidth + .1);
  const shore = landing && path.range(end - .12, end + landing + .12, y - depth - .05, y + height + .05, landing / 2 + .1);
  return !reserved.some(box => deck.intersectsBox(box) || (shore && shore.intersectsBox(box)));
}

// Each unit box adds 12 faces to the limit checked by analyzeWalk before
// duplicate and zero-area faces are filtered from the collision mesh.
export function buildCapacity(entries, walk) {
  return Math.min(500 - entries.length, Math.floor((LIMITS.triangles - walk.inputTriangles) / 12));
}

export function trialWalk(entries, walk, parts, walkSettings) {
  // Build temporary collision geometry with the same local unit boxes and
  // transforms as the editor. The live scene, spawn and settings stay intact.
  const geometry = new BoxGeometry(1, 1, 1);
  const extra = parts.map(part => {
    const root = new Mesh(geometry, null);
    root.position.fromArray(part.position);
    root.scale.fromArray(part.scale);
    return { root, kind: 'primitive', bodyType: 'static', portal: part.portal };
  });
  let check;
  try {
    check = analyzeWalk(entries.concat(extra), walkSettings || {
      slope: Math.acos(walk.slopeCos) * 180 / Math.PI, stepHeight: walk.stepHeight,
    });
  } finally {
    geometry.dispose();
  }
  if (!check.validateSpawn(walk.spawn).valid ||
      (walkSettings?.spawnMode === 'auto' && !check.autoSpawn?.equals(walk.spawn))) return false;
  check.spawn = walk.spawn.clone();
  return check;
}

function verify(entries, walk, path, design, definitions, budget, walkSettings) {
  const check = trialWalk(entries, walk, design.parts, walkSettings);
  if (!check) return false;
  const nearby = check.nearby;
  check.nearby = p => {
    const contacts = nearby(p);
    budget.contacts -= contacts.length;
    return contacts;
  };
  const player = new WalkPlayer(check, definitions);
  const step = 1 / 120;
  for (let i = 0; i < 60 && !player.grounded; i++) player.step(step);
  if (!player.grounded) return false;
  const waypoints = [player.position.toArray()];
  const grounded = () => player.grounded && !player.launchVersion && !player.portalVersion && player.respawnVersion === 1;
  function leg(axis, target) {
    const distance = () => axis.dot(player.position.clone().sub(walk.spawn));
    const length = target - distance(), sign = Math.sign(length);
    const limit = Math.ceil(Math.abs(length) / (3 * step)) + 80;
    for (let i = 0; i < limit; i++) {
      if (budget.contacts < 0 || player.launchVersion || player.portalVersion || player.respawnVersion > 1) return false;
      if ((target - distance()) * sign < .0125) {
        // Crossing a mesh diagonal can leave a foot sub-millimetres above
        // its new face. Allow it to settle, as it does on key release.
        for (let n = 0; n < 8 && !player.grounded; n++) player.step(step);
        return grounded();
      }
      player.step(step, axis.x * sign, axis.z * sign);
    }
    return false;
  }
  function outbound(axis, distance) {
    if (!leg(axis, distance)) return false;
    waypoints.push(player.position.toArray());
    return true;
  }
  const valid = (!path.lead || outbound(path.forward, path.lead)) &&
    (!path.offset || outbound(path.across, path.offset)) && outbound(path.forward, path.lead + design.target) &&
    leg(path.forward, path.lead) && leg(path.across, 0) && (!path.lead || leg(path.forward, 0)) &&
    Math.abs(player.position.y - walk.spawn.y) < .3 &&
    Math.hypot(player.position.x - walk.spawn.x, player.position.z - walk.spawn.z) < .2;
  check.nearby = nearby;
  design.waypoints = waypoints;
  return valid && check;
}

export function planWalkBuild({ kind, direction = 'auto', existing = false, large = false }, { walk, entries, scenery = [], definitions = [], walkSettings, groups = [] }, retry) {
  if (!walk?.spawn) throw new Error('Choose a valid player start in Walk before building a crossing.');
  if (!['bridge', 'island', 'pier', 'platform'].includes(kind) || (existing && kind !== 'bridge') ||
      (direction !== 'auto' && !Object.hasOwn(directions, direction)))
    throw new Error('Choose a walkable bridge, island, platform or pier and a map direction.');
  const capacity = buildCapacity(entries, walk);
  if (capacity < (kind === 'island' || kind === 'platform' ? 2 : 1)) throw new Error('No room for a crossing. Remove a box or simplify the collision mesh first.');
  const reserved = retry?.reserved ?? reservedVolumes(scenery, definitions);
  const choices = direction === 'auto' ? Object.keys(directions) : [direction];
  const bounds = kind === 'island' && large && (retry?.scanBounds ?? mapBounds(entries, walk, true));
  const budget = retry ?? { contacts: 650000, analyses: 150000 };
  function* search() {
    // Only spend the extra probes on side passages after all straight and
    // one-turn routes failed. Keep densely sampled scans on a fixed budget.
    // The original start gets all the turns. Nearby starts already vary
    // both axes, so only try the straight approaches on each retry.
    for (const leads of retry ? [[0]] : [[0], [-1, 1, -2, 2, -3, 3]]) {
      const offsets = retry ? [0] : leads[0] ? [-1.25, 1.25, -2.5, 2.5, -3.75, 3.75, -5, 5] : [0, -1.25, 1.25, -2.5, 2.5];
      const candidates = [];
      for (const lead of leads) for (const offset of offsets) for (const dir of choices) {
        const path = frame(walk.spawn, dir, offset, lead);
        const bank = banks(walk, path, kind === 'bridge');
        if (!bank || (existing && !bank.far)) continue;
        if (bounds) {
          // A break in the floor can be inside the scan. Span that gap
          // only within the same 12 m reach used to seek an opposite bank.
          const axis = path.forward.x ? 'x' : 'z';
          const sign = path.forward[axis];
          const edge = bounds[sign > 0 ? 'max' : 'min'][axis];
          const required = sign * (edge - path.point(bank.near, bank.y)[axis]);
          bank.span = Math.max(7, Math.ceil((required + .1) * 10) / 10);
          if (bank.span > 12) continue;
        }
        candidates.push({ path, bank });
      }
      // Prefer a real opposing bank over inventing a landing for a generic bridge.
      // On a dense map an unnecessarily long approach can exhaust the budget
      // before a closer edge is tested. Retain straight paths for near ties.
      const distanceBand = ({ bank, path }) => Math.floor((bank.near + Math.abs(path.offset)) / 12);
      candidates.sort((a, b) => Number(!!b.bank.far) - Number(!!a.bank.far) || distanceBand(a) - distanceBand(b));
      yield* candidates;
    }
  }
  for (const { path, bank } of search()) {
    const plan = design(path, bank, kind, capacity, !!groups.length, large);
    if (plan.parts.length > capacity || plan.parts.some(p => p.position.some(v => Math.abs(v) > 1e6))) continue;
    if (!clearSite(walk, path, bank, plan, reserved)) continue;
    if (budget.contacts < 0 || budget.analyses <= 0) break;
    budget.analyses -= retry ? retry.analysisCost : walk.triangles.length;
    const check = verify(entries, walk, path, plan, definitions, budget, walkSettings);
    if (!check) continue;
    const startKey = path.lead ? path.first : path.offset ? path.side : path.key;
    const name = kind === 'pier' ? 'pier' : bank.far ? 'bridge between existing banks' :
      'bridge to a new ' + (kind === 'island' ? 'island' : 'platform');
    const hint = (path.lead ? path.first + ' for ' + Math.abs(path.lead) + ' m, then ' : '') +
      (path.offset ? path.side + ' for ' + Math.abs(path.offset) + ' m, then ' : '') + path.key;
    return {
      checkedWalk: check, forward: path.forward, waypoints: plan.waypoints,
      parts: plan.parts, direction: path.direction, startKey, hint,
      summary: 'Build a ' + plan.gap.toFixed(1) + ' m ' + name + plan.size + '. Walked both ways in simulation. Try ' + hint + ' in Walk Test.',
    };
  }
  const error = new Error(existing
    ? 'No clear crossing between level banks found. Move the start near the gap, or ask for a bridge to a new platform.'
    : 'No open, reachable edge found. Move the player start near a clear, level edge or try another direction.');
  error.code = 'NO_OPEN_EDGE';
  throw error;
}
