import { Box3, BoxGeometry, Mesh, Vector3 } from 'three';
import { scenerySize } from './scenery-clearance.js';
import { analyzeWalk, LIMITS, WalkPlayer } from './walk.js';

// Cardinal axes keep the deck, its collision surface and the movement hint
// aligned. Distances along each ray are measured from the actual player start.
const directions = {
  back: [0, 1, 'S'], right: [1, 0, 'D'], left: [-1, 0, 'A'], front: [0, -1, 'W'],
};

function frame(spawn, direction, offset) {
  const [dx, dz, key] = directions[direction];
  const forward = new Vector3(dx, 0, dz), across = new Vector3(dz, 0, dx);
  const point = (along, y, lateral = 0) => spawn.clone().setY(y)
    .addScaledVector(forward, along).addScaledVector(across, offset + lateral);
  const range = (start, end, base, top, halfWidth) => new Box3().setFromPoints([
    point(start, base, -halfWidth), point(end, top, halfWidth),
  ]);
  const side = dx ? (offset > 0 ? 'S' : 'W') : (offset > 0 ? 'D' : 'A');
  return { point, range, forward, across, key, side, offset, direction };
}

function reservedVolumes(scenery, definitions) {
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
  for (let n = .25; n <= Math.abs(offset); n += .25) {
    const hit = sample(0, y, Math.sign(offset) * n - offset);
    if (!hit) return;
    y = hit.height;
  }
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
  const contact = sample(near - .06, y);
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
  const overlap = [.09, .55, .95].find(n => near - n > .3 && touches(near - n + .03));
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

function design(path, bank, kind, capacity) {
  const { near, y, far } = bank;
  const pier = kind === 'pier', island = kind === 'island';
  const gap = far ? far - near : island ? 7 : 5;
  const end = near + gap;
  const landing = far || pier ? 0 : island ? 5 : 3;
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
  box(pier ? 'Pier deck' : 'Bridge deck', '#af7540', (start + finish) / 2, 0, -.101, 2, .2, finish - start);
  if (landing)
    box(island ? 'Island meadow' : 'Platform', island ? '#87b94d' : '#c99056', target, 0, -.091, landing, .18, landing);
  if (island && parts.length + 2 <= capacity) {
    box('Island soil', '#955f3e', target, 0, -.74, 4.92, 1.12, 4.92);
    box('Island stone', '#47575d', target, 0, -1.44, 4.52, .28, 4.52);
  }
  // Add detail only in complete sets. A nearly full project can still
  // accommodate the functional deck and landing without decorative trim.
  const spans = Math.ceil(gap / 2.5);
  if (parts.length + 2 * (spans + 3) <= capacity) {
    for (const side of [-.92, .92]) {
      for (let i = 0; i <= spans; i++)
        box('Post', '#75402c', near + .16 + i * (gap - .32) / spans, side, .39, .14, .88, .14);
      for (const h of [.3, .72])
        box('Rail', '#c58d54', near + gap / 2, side, h, .09, .105, gap - .28);
    }
  }
  if (island) {
    for (const [side, distance, scale] of [[-1.68, 1.25, 1.22], [1.7, .23, .91], [-1.71, -1.28, .61]]) {
      if (parts.length + 4 > capacity) break;
      box('Trunk', '#75402c', target + distance, side, .35 * scale, .22 * scale, .7 * scale, .22 * scale);
      for (const [h, w, color] of [[.92, 1.04, '#0f704e'], [1.4, .8, '#168f61'], [1.88, .5, '#39ab73']])
        box('Pine', color, target + distance, side, h * scale, w * scale, .54 * scale, w * scale);
    }
  }
  return { parts, target, end, landing, gap };
}

function clearSite(walk, path, bank, design, reserved) {
  const { near, y } = bank;
  const { end, landing } = design;
  // Check the complete span, not just a few probe points. A wall, another
  // player's platform or a low ceiling can sit between any two samples.
  const empty = box => !walk.trianglesIn(box, true).some(t => box.intersectsTriangle(t));
  const from = near - bank.overlap, to = end + (bank.farOverlap || 0);
  if (!empty(path.range(near + .04, end - .04, y + .02, y + 2, 1))) return false;
  // Allow the angled shore to run under a corner of the deck, but
  // nothing else may occupy its underside between the two joints.
  const gapStart = near + (bank.overlap > .1 ? 1.05 : .04);
  const gapEnd = end - (bank.farOverlap > .1 ? 1.05 : .04);
  if (gapStart < gapEnd && !empty(path.range(gapStart, gapEnd, y - .21, y + .02, 1))) return false;
  if (landing && !empty(path.range(end, end + landing, y - (landing === 5 ? 1.6 : .2),
    y + (landing === 5 ? 2.8 : 2), landing / 2))) return false;
  const deck = path.range(from - .03, to + .03, y - .25, y + 2, 1.1);
  const shore = landing && path.range(end - .12, end + landing + .12,
    y - (landing === 5 ? 1.65 : .25), y + (landing === 5 ? 2.85 : 2), landing / 2 + .1);
  return !reserved.some(box => deck.intersectsBox(box) || (shore && shore.intersectsBox(box)));
}

function verify(entries, walk, path, design, definitions, budget, walkSettings) {
  // Build temporary collision geometry with the same local unit boxes and
  // transforms as the editor. The live scene, spawn and settings stay intact.
  const geometry = new BoxGeometry(1, 1, 1);
  const extra = design.parts.map(part => {
    const root = new Mesh(geometry, null);
    root.position.fromArray(part.position);
    root.scale.fromArray(part.scale);
    return { root, kind: 'primitive' };
  });
  let check;
  try {
    check = analyzeWalk(entries.concat(extra), walkSettings || {
      slope: Math.acos(walk.slopeCos) * 180 / Math.PI, stepHeight: walk.stepHeight,
    });
  } finally {
    geometry.dispose();
  }
  if (!check.validateSpawn(walk.spawn).valid) return false;
  check.spawn = walk.spawn.clone();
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
  function leg(axis, target) {
    const distance = () => axis.dot(player.position.clone().sub(walk.spawn));
    const length = target - distance(), sign = Math.sign(length);
    const limit = Math.ceil(Math.abs(length) / (3 * step)) + 80;
    for (let i = 0; i < limit; i++) {
      if (budget.contacts < 0 || player.launchVersion || player.respawnVersion > 1) return false;
      if ((target - distance()) * sign < .0125) {
        // Crossing a mesh diagonal can leave a foot sub-millimetres above
        // its new face. Allow it to settle, as it does on key release.
        for (let n = 0; n < 8 && !player.grounded; n++) player.step(step);
        return player.grounded && !player.launchVersion && player.respawnVersion === 1;
      }
      player.step(step, axis.x * sign, axis.z * sign);
    }
    return false;
  }
  return leg(path.across, path.offset) && leg(path.forward, design.target) &&
    leg(path.forward, 0) && leg(path.across, 0) &&
    Math.abs(player.position.y - walk.spawn.y) < .3 &&
    Math.hypot(player.position.x - walk.spawn.x, player.position.z - walk.spawn.z) < .2;
}

export function planWalkBuild({ kind, direction = 'auto', existing = false }, { walk, entries, scenery = [], definitions = [], walkSettings }) {
  if (!walk?.spawn) throw new Error('Choose a valid player start in Walk before building a crossing.');
  if (!['bridge', 'island', 'pier', 'platform'].includes(kind) || (existing && kind !== 'bridge') ||
      (direction !== 'auto' && !Object.hasOwn(directions, direction)))
    throw new Error('Choose a walkable bridge, island, platform or pier and a map direction.');
  const capacity = Math.min(500 - entries.length, Math.floor((LIMITS.triangles - walk.triangles.length) / 12));
  if (capacity < (kind === 'island' || kind === 'platform' ? 2 : 1)) throw new Error('No room for a crossing. Remove a box or simplify the collision mesh first.');
  const reserved = reservedVolumes(scenery, definitions);
  const choices = direction === 'auto' ? Object.keys(directions) : [direction];
  const budget = { contacts: 400000, analyses: 150000 };
  const candidates = [];
  for (const offset of [0, -1.25, 1.25, -2.5, 2.5]) for (const dir of choices) {
    const path = frame(walk.spawn, dir, offset);
    const bank = banks(walk, path, kind === 'bridge');
    if (!bank || (existing && !bank.far)) continue;
    candidates.push({ path, bank });
  }
  // Prefer a real opposing bank over inventing a landing for a generic bridge.
  // On a dense map an unnecessarily long approach can exhaust the budget
  // before a closer edge is tested. Retain straight paths for near ties.
  const distanceBand = ({ bank, path }) => Math.floor((bank.near + Math.abs(path.offset)) / 12);
  candidates.sort((a, b) => Number(!!b.bank.far) - Number(!!a.bank.far) || distanceBand(a) - distanceBand(b));
  for (const { path, bank } of candidates) {
    const plan = design(path, bank, kind, capacity);
    if (plan.parts.length > capacity || plan.parts.some(p => p.position.some(v => Math.abs(v) > 1e6))) continue;
    if (!clearSite(walk, path, bank, plan, reserved)) continue;
    if (budget.contacts < 0 || budget.analyses <= 0) break;
    budget.analyses -= walk.triangles.length;
    if (!verify(entries, walk, path, plan, definitions, budget, walkSettings)) continue;
    const startKey = path.offset ? path.side : path.key;
    const name = kind === 'pier' ? 'pier' : bank.far ? 'bridge between existing banks' :
      'bridge to a new ' + (kind === 'island' ? 'island' : 'platform');
    const hint = path.offset ? path.side + ' for ' + Math.abs(path.offset) + ' m, then ' + path.key : path.key;
    return {
      parts: plan.parts, direction: path.direction, startKey, hint,
      summary: 'Build a ' + plan.gap.toFixed(1) + ' m ' + name + '. Walked both ways in simulation. Try ' + hint + ' in Walk Test.',
    };
  }
  throw new Error(existing
    ? 'No clear crossing between level banks found. Move the start near the gap, or ask for a bridge to a new platform.'
    : 'No open, reachable edge found. Move the player start near a clear, level edge or try another direction.');
}
