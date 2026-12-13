import { Box3, Ray, Vector3 } from 'three';
import { containsKey } from './prompt-plan.mjs';

// Recognize complete words, including GLB labels like SM_MainDoor_02. A door
// handle, an outdoor prop or an arbitrary filename is not a useful destination.
const names = {
  door: 'door doorway frontdoor backdoor sidedoor doubledoor tuer haustuer eingangstuer hintertuer doppeltuer durchgang',
  entrance: 'entrance entry entryway exit eingang haupteingang nebeneingang ausgang zugang',
  gate: 'gate gateway portal tor eingangstor',
  bridge: 'bridge footbridge drawbridge walkway bruecke fussbruecke holzbruecke steg',
  building: 'building house home barn cabin shed castle church gebaeude haus haupthaus scheune huette schloss kirche',
  stairs: 'stairs stair steps staircase stairway stairwell treppe treppen treppenhaus stufen wendeltreppe',
  ramp: 'ramp rampe',
  tower: 'tower lighthouse turret turm leuchtturm aussichtsturm',
  platform: 'platform deck plattform podest',
  window: 'window fenster',
};
const kinds = new Map(Object.entries(names).flatMap(([kind, words]) => words.split(' ').map(word => [word, kind])));
function label(value) {
  if (typeof value !== 'string' || !value || value.length > 128 || containsKey(value) ||
      /[^\p{L}\d ._-]/u.test(value)) return;
  const words = value.replace(/([a-zäöüß])([A-ZÄÖÜ])/g, '$1 $2').replace(/(\D)(\d)/g, '$1 $2')
    .split(/[ ._-]+/).filter(word => word && !/^(sm|mesh|node|group|geo|obj)$/i.test(word));
  const tokens = words.map(word => word.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue').replace(/ß/g, 'ss'));
  if (tokens.some(t => /^(handle|knob|hinge|lock|bell|sign|railing|rail|griff|klinke|schild|gelaender)$/.test(t))) return;
  const kind = kinds.get(tokens.findLast(token => kinds.has(token)));
  const name = words.join(' ').slice(0, 40).trim();
  if (kind && name) return { kind, name };
}

// One pass through the visual tree retains node labels even when the active
// collision proxy has welded several meshes into one. Verify on the proxy below.
function namedBounds(entries) {
  const labels = [];
  function visit(node) {
    const box = new Box3();
    if (node.isMesh && node.geometry?.attributes.position?.count) {
      const g = node.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      box.copy(g.boundingBox).applyMatrix4(node.matrixWorld);
    }
    for (const child of node.children) box.union(visit(child));
    if (labels.length < 64 && !box.isEmpty()) {
      const info = label(node.name) || label(node.userData?.name) || label(node.userData?.agcMeshName) || label(node.geometry?.name);
      if (info) labels.push({ ...info, box });
    }
    return box;
  }
  for (const { root, kind } of entries) if (kind === 'model') {
    root.updateMatrixWorld(true);
    visit(root);
  }
  return labels;
}

function floor(walk, target, up, down) {
  const hit = walk.support(target, up, down);
  if (!hit?.triangle.regionId) return;
  const p = target.clone();
  p.y = hit.height + 0.3 * (1 / hit.triangle.walkNormal.y - 1) + 0.04;
  return p;
}

// A connected floor can extend under a wall. Require a clear, supported
// approach from the start, deliberately declining routes that need a detour.
function reachable(walk, point, budget) {
  if (!point || --budget.attempts < 0) return false;
  const from = walk.spawn, distance = Math.hypot(point.x - from.x, point.z - from.z);
  if (distance > 24 || !walk.validateSpawn(point).valid || walk.wallBetween(from, point, budget)) return false;
  if (budget.contacts <= 0 || budget.cells <= 0) return false;
  const steps = Math.max(1, Math.ceil(distance / .25));
  let previous = from;
  for (let i = 1; i <= steps; i++) {
    if (--budget.steps < 0) return false;
    const p = from.clone().lerp(point, i / steps);
    p.y = previous.y;
    const next = floor(walk, p, Math.max(walk.stepHeight, .2) + .02, .35);
    if (!next || (budget.contacts -= walk.nearby(next).length) <= 0 || !walk.clear(next)) return false;
    const change = Math.abs(next.y - previous.y);
    if (change > walk.stepHeight + .02 && next.y > previous.y &&
        walk.support(next)?.triangle.walkNormal.y > .99) return false;
    previous = next;
  }
  return Math.abs(previous.y - point.y) < .08;
}

function labelledPoint({ kind, box }, walk, budget) {
  const center = box.getCenter(new Vector3()), height = box.max.y - box.min.y;
  if (!center.toArray().every(Number.isFinite)) return;
  // Decks and ramps are destinations on the surface, never the floor below it.
  if (['bridge', 'platform', 'stairs', 'ramp'].includes(kind)) {
    if (height > 10) return;
    const onTop = floor(walk, center, height / 2 + .05, height / 2 + .05);
    if (reachable(walk, onTop, budget)) return onTop;
    if (kind !== 'stairs') return;
  }
  center.y = box.min.y;
  if (['door', 'gate', 'entrance'].includes(kind)) {
    const opening = floor(walk, center, .35, .35);
    if (reachable(walk, opening, budget)) return opening;
  }
  // Stand outside solid doors, buildings and other vertical surfaces.
  const front = box.clampPoint(walk.spawn, new Vector3());
  const direction = walk.spawn.clone().sub(front).setY(0);
  if (direction.lengthSq() < .01) return;
  front.addScaledVector(direction.normalize(), .55);
  const near = floor(walk, front, .35, kind === 'window' ? 1.8 : .6);
  if (reachable(walk, near, budget)) return near;
}

// Only infer an opening from aligned vertical edges of scan walls. Bound both
// the edge set and the pairing work independently of the walk triangle limit.
function* openings(triangles) {
  const edges = [];
  let comparisons = 0;
  for (const t of triangles) {
    if (!t.isScan || Math.abs(t.walkNormal.y) > .05) continue;
    for (const [p, q] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
      if (Math.abs(p.y - q.y) < 1.9 || Math.hypot(p.x - q.x, p.z - q.z) > .035) continue;
      const a = p.y < q.y ? p : q;
      for (const { b, normal } of edges) {
        if (++comparisons > 32000) return;
        if (Math.abs(a.y - b.y) > .1 || Math.abs(normal.dot(t.walkNormal)) < .99) continue;
        const across = b.clone().sub(a).setY(0), width = across.length();
        if (width < .85 || width > 1.8 || Math.abs(across.dot(normal)) > .05) continue;
        const center = a.clone().lerp(b, .5);
        yield { center, across: across.normalize(), width };
      }
      edges.push({ b: a, normal: t.walkNormal });
    }
  }
}

function passage({ center, across, width }, walk, budget) {
  const normal = new Vector3(-across.z, 0, across.x);
  const foot = floor(walk, center, .15, .15);
  if (!foot || !walk.validateSpawn(foot).valid) return;
  // Confirm a wall on both sides and a lintel directly above the opening.
  // A pair of free-standing posts or a gap under a high ceiling is insufficient.
  function wallAt(x, heights) {
    const p = center.clone().addScaledVector(across, x);
    p.y += heights[0];
    const nearby = walk.nearby(p);
    if ((budget.contacts -= nearby.length * heights.length) <= 0) return false;
    const ray = new Ray(p.clone().addScaledVector(normal, -.12), normal), hit = new Vector3();
    return heights.some(height => {
      ray.origin.y = center.y + height;
      return nearby.some(t => t.isScan && Math.abs(t.walkNormal.dot(normal)) > .97 &&
        ray.intersectTriangle(t.a, t.b, t.c, false, hit) && ray.origin.distanceToSquared(hit) < .24 ** 2);
    });
  }
  for (const x of [-1, 1].map(sign => sign * (width / 2 + .22))) {
    if (!wallAt(x, [.4]) || !wallAt(x, [1.75])) return;
  }
  if (!wallAt(0, [2.2, 2.3, 2.4, 2.5, 2.6, 2.7])) return;
  for (const d of [-.85, -.42, .42, .85]) {
    const side = floor(walk, foot.clone().addScaledVector(normal, d), .12, .16);
    if (!side || !walk.validateSpawn(side).valid) return;
  }
  if (reachable(walk, foot, budget)) return foot;
}

// Rectangular deck panels give us a potential centreline and width. Reject
// ambiguous terrain before doing the more expensive approach and body checks.
function* decks(walk) {
  let tries = 0;
  for (const t of walk.candidates.slice(0, 4096)) {
    if (t.walkNormal.y < .999) continue;
    for (const [a, b, c] of [[t.a,t.b,t.c], [t.b,t.c,t.a], [t.c,t.a,t.b]]) {
      const ab = b.clone().sub(a).setY(0), ac = c.clone().sub(a).setY(0);
      if (Math.abs(ab.dot(ac)) > .01 * ab.length() * ac.length()) continue;
      const center = b.clone().lerp(c, .5);
      if (center.distanceToSquared(walk.spawn) > 24 ** 2) continue;
      for (const axis of [ab, ac]) {
        const width = axis.length();
        if (width < 1 || width > 3.2) continue;
        if (++tries > 48) return;
        yield { center, across: axis.normalize(), width };
      }
    }
  }
}

// Both flanks must drop to a lower surface, then widen back into walkable
// banks at BOTH ends. Empty space alone could be a hole in an incomplete scan.
function bridge({ center, across, width }, walk, budget) {
  const along = new Vector3(-across.z, 0, across.x);
  function sample(d, offset) {
    if (--budget.probes < 0) return;
    const p = center.clone().addScaledVector(along, d).addScaledVector(across, offset);
    return floor(walk, p, .12, .12);
  }
  const level = p => p && Math.abs(p.y - center.y - .04) < .09;
  const flank = width / 2 + .52;
  function section(d) {
    // The lower surface can be water or fragments outside a walk region.
    // Only the banks and the centreline must support the player.
    if ((budget.probes -= 2) < 0) return;
    const [a, b] = [-flank, flank].map(x =>
      walk.support(center.clone().addScaledVector(along, d).addScaledVector(across, x), .12, 2.5));
    if (!a?.triangle.isScan || !b?.triangle.isScan || Math.abs(a.height - b.height) > .14) return;
    if ([a, b].every(hit => hit.triangle.regionId && Math.abs(hit.height - center.y) < .09)) return 'bank';
    if (Math.max(a.height, b.height) < center.y - .3) return 'span';
  }
  if (section(0) !== 'span') return;
  function bank(sign) {
    for (let i = 1; i <= 16; i++) {
      const d = sign * i * .3, middle = sample(d, 0);
      if (!level(middle) || !walk.clear(middle)) return;
      const state = section(d);
      if (!state) return;
      if (state === 'span') continue;
      // Verify the connection beyond the edge, including room to step aside.
      const edge = sample(d + sign * .3, 0), landing = sample(d + sign * .6, 0);
      if (!level(edge) || !walk.clear(edge) || !level(landing) || !walk.validateSpawn(landing).valid) return;
      for (const x of [-flank, flank]) {
        const side = sample(d + sign * .6, x);
        if (!level(side) || !walk.validateSpawn(side).valid || walk.wallBetween(landing, side, budget)) return;
      }
      return d;
    }
  }
  const start = bank(-1), end = start && bank(1);
  if (!end || end - start < 1.8) return;
  const point = sample((start + end) / 2, 0);
  if (level(point) && reachable(walk, point, budget)) return point;
}

export function detectLandmarks(entries, walk) {
  if (!walk?.spawn || !walk.validateSpawn(walk.spawn).valid) return [];
  const results = [], budget = { steps: 640, attempts: 64, cells: 4000, contacts: 60000, probes: 320 };
  for (const item of namedBounds(entries)) {
    const point = labelledPoint(item, walk, budget);
    if (point && !results.some(o => o.kind === item.kind && point.distanceToSquared(o.point) < .8 ** 2))
      results.push({ name: item.name, kind: item.kind, point, source: 'label' });
    if (results.length >= 16 || budget.steps <= 0 || budget.contacts <= 0) return results;
  }
  let tries = 0;
  for (const opening of openings(walk.triangles)) {
    if (++tries > 24 || budget.steps <= 0 || budget.contacts <= 0) break;
    if (results.some(o => ['door', 'entrance', 'gate'].includes(o.kind) && o.point.distanceToSquared(opening.center) < 1.2 ** 2)) continue;
    const point = passage(opening, walk, budget);
    if (point) results.push({ name: 'Possible doorway', kind: 'door', point, source: 'geometry' });
    if (results.length >= 16) break;
  }
  if (results.length < 16 && !results.some(o => o.kind === 'bridge')) {
    for (const deck of decks(walk)) {
      if (budget.steps <= 0 || budget.contacts <= 0 || budget.probes <= 0) break;
      const point = bridge(deck, walk, budget);
      if (point) {
        results.push({ name: 'Possible bridge', kind: 'bridge', point, source: 'geometry' });
        break;
      }
    }
  }
  return results;
}
