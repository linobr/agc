import { Vector3 } from 'three';
import { GAME_LIMITS, validateGameplay } from './gameplay.js';
import { normalizeRequest } from './prompt-language.js';
import { sceneryName, sceneryReference } from './scenery-reference.js';
import { sceneryHitsObject, scenerySize, scenerySupported } from './scenery.js';
import { padHitsRoute } from './starter-game.js';

const roles = { goal: 'goal', checkpoint: 'checkpoint', launchpad: 'jump pad' };
const roleId = item => 'agc-prop:' + item.id;

// Attach an ordinary gameplay volume, so an existing player can run the
// saved game. Only the ID and a matching base point imply an attachment.
// An unrelated object in a legacy project must never move or disappear.
export function attachedTo(item, object) {
  if (!object || object.id !== roleId(item) || !Object.hasOwn(roles, object.type)) return false;
  const [x, y, z] = item.position;
  return object.position[0] === x && object.position[2] === z &&
    Math.abs(object.position[1] - object.size[1] / 2 - y) < .00001;
}

export function propAction(state, propId) {
  const item = state.scenery.find(prop => prop.id === propId);
  return item && state.definitions.find(o => attachedTo(item, o))?.type || 'none';
}

// A low marker on a walk-through model keeps the shape and texture visible.
// Its footprint follows the prop's current scale. Never launch from spawn
// or from the route used for generated pickup guidance.
function positioned(state, item, object) {
  const { walk, scenery, definitions, route } = state;
  const [x, y, z] = item.position;
  if (!walk?.spawn || !scenerySupported(item, walk))
    throw new Error('Move the object to clear walkable ground before assigning this action.');
  const foot = new Vector3(x, y + .04, z);
  const floor = walk.support(foot, .06, .18);
  if (!floor?.triangle.regionId || Math.abs(y - floor.height) > .13)
    throw new Error('Choose a walkable spot for this object.');
  foot.y = floor.height + .04 + .3 * (1 / floor.triangle.walkNormal.y - 1);
  if (!walk.validateSpawn(foot).valid) throw new Error('Choose a clear spot with room for the player.');
  const height = object.type === 'launchpad' ? .24 : 1.6;
  const width = Math.max(1.2, 2 * scenerySize(item).radius + .16);
  const result = { ...object, position: [x, y + height / 2, z], size: [width, height, width] };
  if (Math.abs(foot.y - walk.spawn.y) < 1.8 &&
      Math.max(Math.abs(x - walk.spawn.x), Math.abs(z - walk.spawn.z)) <= width / 2 + .35)
    throw new Error('Move the object away from the player start first.');
  if (object.type === 'launchpad' && padHitsRoute(result, route))
    throw new Error('Move the object away from the game route before using a jump pad.');
  if (scenery.some(prop => prop.id !== item.id && sceneryHitsObject(prop, result)) ||
      definitions.some(o => o.id !== object.id && o.type !== 'trigger' &&
        o.position.every((v, i) => Math.abs(v - result.position[i]) < (result.size[i] + o.size[i]) / 2 + .06)))
    throw new Error('Move the object away from other objects first.');
  return result;
}

const referenced = (definitions, object) => definitions.some(o => o.rules.some(rule => rule.action.targetId === object.id));

export function checkPropRemoval(definitions, object) {
  if (referenced(definitions, object))
    throw new Error('A gameplay rule targets this action. Change the rule before removing the action or object.');
}

export function previewPropAction(state, propId, type) {
  const { definitions, scenery } = state;
  const item = scenery.find(o => o.id === propId);
  if (!item) throw new Error('Select a placed object first.');
  if (type !== 'none' && !Object.hasOwn(roles, type)) throw new Error('Choose a supported object action.');
  const id = roleId(item), name = sceneryName(item, scenery.indexOf(item));
  const existing = definitions.find(o => o.id === id);
  if (id.length > 100 || existing && !attachedTo(item, existing))
    throw new Error('This object’s ID cannot be linked. Add a new copy to assign an action.');
  if ((existing?.type || 'none') === type)
    throw new Error(name + (existing ? ' is already a ' + roles[type] + '.' : ' is already decorative.'));
  let next, summary;
  if (type === 'none') {
    checkPropRemoval(definitions, existing);
    next = definitions.filter(o => o !== existing);
    summary = 'Remove the ' + roles[existing.type] + ' from ' + name + '. Keep the model.';
  } else {
    if (!existing && definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
    // Activations/deactivations target the same gameplay ID across role
    // changes. Keep the initial disabled state and any manually chosen name.
    const renamed = existing && existing.name !== name + ' · ' + roles[existing.type];
    const object = positioned(state, item, {
      id, type, name: renamed ? existing.name : name + ' · ' + roles[type],
      enabled: existing?.enabled ?? true, rules: [],
      ...(type === 'launchpad' && { surface: true }),
      ...(type === 'goal' && { requireAll: true }),
    });
    next = existing ? definitions.map(o => o === existing ? object : o) : definitions.concat(object);
    summary = 'Make ' + name + ' a ' + roles[type] + (existing ? ' instead of a ' + roles[existing.type] : '') + '.';
    if (existing && referenced(definitions, existing)) summary += ' Existing rules now control this action.';
    if (!object.enabled) summary += ' This action stays disabled.';
    if (type === 'goal') {
      if (definitions.some(o => o.type === 'goal')) summary += ' Keep existing goals.';
      if (definitions.some(o => o.type === 'collectible')) summary += ' Collect all items first.';
      if (state.route?.length) summary += ' This clears the return route guide.';
    }
    if (type === 'checkpoint' && !definitions.some(o => o.type === 'goal' && o !== existing))
      summary += ' Add a goal to play.';
  }
  validateGameplay(next);
  return { definitions: next, route: type === 'goal' || existing?.type === 'goal' ? null : state.route,
    starter: null, summary, selectedProp: propId, propAction: true };
}

// Apply the same patch to the action and the visible model in one undo step.
// If an action cannot follow, leave both objects untouched.
export function syncPropActions(state, changes) {
  if (!changes.scenery || !state.scenery?.length) return changes;
  const definitions = changes.definitions ?? state.definitions;
  if (!definitions?.length) return changes;
  const scene = { ...state, ...changes };
  let modified = false;
  const next = [];
  for (const object of definitions) {
    const previous = state.scenery.find(prop => attachedTo(prop, object));
    const item = previous && changes.scenery.find(prop => prop.id === previous.id);
    if (!previous || item && item.position === previous.position && item.scale === previous.scale && item.yaw === previous.yaw && item.parts === previous.parts) {
      next.push(object);
      continue;
    }
    if (item) next.push(positioned(scene, item, object));
    else checkPropRemoval(definitions, object);
    modified = true;
  }
  if (!modified) return changes;
  validateGameplay(next);
  return { ...changes, definitions: next, route: scene.route, starter: null };
}

const actions = new Map([
  ['jump pad', 'launchpad'], ['jumppad', 'launchpad'], ['launchpad', 'launchpad'], ['launch pad', 'launchpad'],
  ['sprungfeld', 'launchpad'], ['sprungbrett', 'launchpad'], ['sprungpad', 'launchpad'],
  ['checkpoint', 'checkpoint'], ['kontrollpunkt', 'checkpoint'], ['speicherpunkt', 'checkpoint'],
  ['goal', 'goal'], ['finish', 'goal'], ['finish line', 'goal'], ['ziel', 'goal'],
  ['decorative', 'none'], ['decoration', 'none'], ['deko', 'none'], ['dekoration', 'none'],
]);

const roleWords = '(' + [...actions.keys()].join('|') + ')';
const patterns = [
  new RegExp('^(?:make|turn|set|use) (.+?) (?:into |as |to )?(?:a |the )?' + roleWords + '$'),
  new RegExp('^(?:mach(?:e)?|setz(?:e)?|nutz(?:e)?) (.+?) (?:zum |zur |als )(?:ein(?:en?|er|em)? )?' + roleWords + '$'),
  new RegExp('^(.+?) (?:soll|wird) (?:ein(?:e)? |zum |zur )?' + roleWords + '(?: sein| werden)?$'),
];

// Parse only complete changes to an existing prop. A launch *from a scan*
// still goes through the surface picker and never attaches to a decoration.
export function propCommand(text) {
  const words = normalizeRequest(text);
  const match = patterns.map(pattern => words.match(pattern)).find(Boolean);
  if (!match) return null;
  const type = actions.get(match[2]);
  const name = match[1].replace(/^(?:the|my|den|die|das|der|meine?) /, '');
  if (/^(?:it|this|that|ihn|sie|es|das|last object)$/.test(name)) return { type, name: null };
  return sceneryReference(name) ? { type, name } : null;
}
