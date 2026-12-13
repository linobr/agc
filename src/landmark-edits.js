import { sceneryHitsObject } from './scenery-clearance.js';
import { MathUtils, Vector3 } from 'three';
import { challengePreview } from './challenges.js';
import { createEnemy, ENEMY_SIZE, routeGap } from './enemies.js';
import { COLLECTIBLE_SHAPES, GAME_LIMITS, validateGameplay } from './gameplay.js';
import { resolvePickup } from './pickup-rule.js';
import { availableName, nextEnemyName } from './prompt-intent.js';
import { normalizeGameRequest, normalizeRequest } from './prompt-language.js';
import { createStarterGame, matchesRoute } from './starter-game.js';

const numbered = /^landmark #?([1-9]\d*)$/;
const aliases = new Map([
  ['doorway', 'door'], ['entry', 'entrance'], ['gateway', 'gate'], ['house', 'building'],
  ['footbridge', 'bridge'], ['staircase', 'stairs'], ['steps', 'stairs'], ['lighthouse', 'tower'],
]);

// Keep partial input cheap. No geometry work, object creation or model calls.
export function landmarkRequest(text, state) {
  const input = normalizeGameRequest(normalizeRequest(text));
  const match = input.match(/^(?:add|place|create|set) (?:a |an |another |one )?(checkpoint|guard|sentry|gem|gold gem|crystal|coin|star) (at|by|near|on|beside|next to) (.+)$/);
  if (!match) return null;
  const [, item, relation, reference] = match;
  const name = reference.replace(/^(?:the|a|an) /, '');
  if (item === 'checkpoint' && !numbered.test(name)) {
    // Existing collectible commands take priority, including ambiguous names.
    // "Gem 2" can also refer to a generated "Gold gem 2".
    const refs = [reference];
    if (/^gem #?[1-9]\d*$/.test(name)) refs.push('gold ' + name);
    for (const ref of refs) {
      try { resolvePickup(ref, state.definitions); }
      catch (error) { if (!error.message.startsWith('Several matches')) continue; }
      if (relation === 'at' && ref === reference) return null;
      return { pickup: ref };
    }
  }
  return { item, name };
}

function selectLandmark(name, landmarks) {
  const number = name.match(numbered);
  if (number) {
    const place = landmarks[Number(number[1]) - 1];
    if (place) return place;
    throw new Error('No such landmark. Choose a number from the current scan.');
  }
  const literal = name.replace(/^["“](.+)["”]$/, '$1');
  const kind = aliases.get(name) || name;
  const matches = landmarks.flatMap((place, i) =>
    place.kind === kind || place.name.trim().toLowerCase().replace(/\s+/g, ' ') === literal ? [i] : []);
  if (matches.length > 1)
    throw new Error('Several landmarks match. Use a number, like “landmark ' + (matches[0] + 1) + '”, or the full name.');
  if (!matches.length)
    throw new Error('No matching landmark with a safe approach. Choose a detected landmark or place the object in Gameplay.');
  return landmarks[matches[0]];
}

const closeTo = (p, object, margin) =>
  Math.abs(p.x - object.position[0]) < object.size[0] / 2 + margin &&
  Math.abs(p.z - object.position[2]) < object.size[2] / 2 + margin;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// A guard is wider than the player. Check its body against the scan, and
// allow a small sideways step at a doorway to keep a guided path open.
function guardPosition(walk, point, definitions, route, scenery = []) {
  const path = route?.length ? route : [walk.spawn.toArray(),
    ...definitions.filter(o => o.type === 'collectible').map(o => o.position)];
  const budget = { cells: 256, contacts: 12000 };
  for (const [dx, dz] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) {
    const foot = point.clone();
    foot.x += dx;
    foot.z += dz;
    if (distance(foot, walk.spawn) < 2 || routeGap(foot.x, foot.z, path) < .8 ||
        definitions.some(o => closeTo(foot, o, .8))) continue;
    // Offset guards must stay on the same floor, on this side of any wall.
    const hit = walk.support(foot, .12, .2);
    if (!hit || walk.wallBetween(point, foot, budget) || budget.contacts <= 0 || budget.cells <= 0) continue;
    foot.y = hit.height + .35 * (1 / hit.triangle.walkNormal.y - 1) + .005;
    if (!walk.validateSpawn(foot).valid) continue;
    if (scenery.some(item => sceneryHitsObject(item, {
      position: [foot.x, foot.y + .6, foot.z], size: ENEMY_SIZE,
    }))) continue;
    const triangles = walk.nearby(foot), closest = new Vector3();
    if ([.35, .6, .85].every(height => {
      const center = foot.clone();
      center.y += height;
      return triangles.every(t => t.closestPointToPoint(center, closest).distanceToSquared(center) >= .35 ** 2);
    })) return [foot.x, foot.y + .6, foot.z];
  }
  throw new Error('No room for a guard here. Choose another landmark away from the start, route and objects.');
}

export function landmarkPreview(request, state) {
  if (request.pickup) return challengePreview({ checkpoint: true, reference: request.pickup }, state);
  const { item, name } = request;
  const { walk } = state;
  if (!walk?.spawn) throw new Error('Check the walkable floor and start position before placing a landmark object.');
  const place = selectLandmark(name, walk.landmarks || []);
  const { point } = place;
  const flag = item === 'checkpoint', guard = item === 'guard' || item === 'sentry';
  const budget = { cells: 4000, contacts: 60000 };
  if (!point?.isVector3 || !walk.validateSpawn(point).valid || !walk.validateSpawn(walk.spawn).valid ||
      walk.wallBetween(walk.spawn, point, budget) || budget.cells <= 0 || budget.contacts <= 0)
    throw new Error('No safe approach to this landmark. Check the walkable floor and the start position.');
  if (distance(point, walk.spawn) < (guard ? 2 : 1.2))
    throw new Error('This landmark is too close to the start. Choose another landmark or move the start.');
  if (state.definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
  if (guard && state.definitions.filter(o => o.type === 'enemy').length >= GAME_LIMITS.enemies)
    throw new Error('A game supports up to 8 enemies. Remove an enemy first.');

  let definitions = structuredClone(state.definitions), route = state.route;
  const fresh = !definitions.length;
  if (fresh) {
    const game = createStarterGame(walk, 1, null, state.scenery);
    if (!game) throw new Error('No safe round trip. Move the start or choose a larger walkable area.');
    // The requested item is the first objective. Avoid adding a second gem.
    definitions = flag || guard ? game.definitions : game.definitions.filter(o => o.type === 'goal');
    route = game.route;
  }
  let object;
  if (guard) {
    object = createEnemy(guardPosition(walk, point, definitions, route, state.scenery), 'guard');
    object.name = nextEnemyName(definitions);
  } else {
    const type = flag ? 'checkpoint' : 'collectible';
    if (definitions.some(o => (o.type === 'enemy' || o.type === type) && closeTo(point, o, .8)))
      throw new Error('An object is too close to this landmark. Move it in Gameplay or choose another landmark.');
    const number = definitions.filter(o => o.type === type).length + 1;
    const shape = item === 'star' || item === 'coin' ? item : null;
    const label = flag ? 'Checkpoint' : shape ? COLLECTIBLE_SHAPES[shape] : 'Gold gem';
    object = {
      id: MathUtils.generateUUID(), type, name: availableName(definitions, label, number),
      position: [point.x, point.y + (flag ? .8 : .7), point.z],
      size: flag ? [1, 1.6, 1] : [.5, .5, .5], enabled: true, rules: [],
    };
    if (shape) object.shape = shape;
  }
  if (state.scenery?.some(prop => sceneryHitsObject(prop, object)))
    throw new Error('Scenery occupies this landmark. Move the scenery or choose another landmark.');
  definitions.push(object);
  validateGameplay(definitions);
  if (!flag && !guard && !matchesRoute(route, walk.spawn, definitions)) route = null;
  const intro = fresh ? (flag || guard ? 'Create a gem and a return goal. ' : 'Create a return goal. ') : '';
  const action = guard ? 'Place guard “' + object.name + '” by ' : 'Add “' + object.name + '” at ';
  const summary = intro + action + '“' + place.name + '”.' +
    (place.source === 'geometry' ? ' Check this suggested location in Game Test.' : '');
  return { definitions, route, replace: false, summary };
}
