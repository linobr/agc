import { sceneryHitsObject } from './scenery-clearance.js';
import { createStarterGame, matchesRoute } from './starter-game.js';
import { COLLECTIBLE_SHAPES, GAME_LIMITS, validateGameplay } from './gameplay.js';
import { createEnemy, findEnemyPosition } from './enemies.js';
import { speeds, behaviors, checkPlan } from './prompt-plan.mjs';
import { availableName, interpret, matchesEnemyNumber, nextEnemyName, verifyIntent } from './prompt-intent.js';
export { checkPlan };

export function commandPlan(text) {
  const intent = interpret(text);
  if (intent.brief) throw new Error('For a local command, specify the items, like “Create a game with 3 gems and a patrol”.');
  return intent.plan;
}

// Local follow-ups never transmit object names or details to a provider.
// Parsing before dispatch also keeps invalid or ambiguous requests local.
export function localEditPlan(text, state) {
  const intent = interpret(text);
  if (intent.brief) return null;
  if (intent.target || intent.pickups.some(item => item.shape) ||
      intent.pickups.length > 1 || intent.opponents.length > 1 ||
      intent.adds && intent.plan.gems && state.definitions.length) return intent.plan;
  return null;
}

// Extend only a compatible generated round trip. Retain every previous object,
// including IDs, rules, custom names, and the old pickup positions.
function extendRoute(state, definitions, count) {
  const first = definitions.filter(o => o.type === 'collectible').length;
  const help = 'Cannot extend this route safely. Add a collectible in Gameplay or create a new game with up to five gems.';
  const game = createStarterGame(state.walk, first + count, state);
  if (!game) throw new Error(help);
  const added = game.definitions.filter(o => o.type === 'collectible').slice(first);
  if (!matchesRoute(game.route, state.walk.spawn, [...definitions, ...added])) throw new Error(help);
  for (const pickup of added) {
    pickup.name = availableName(definitions, 'Gold gem', definitions.filter(o => o.type === 'collectible').length + 1);
    definitions.push(pickup);
  }
  return game.route;
}

// Use the usual presets where they move in the requested direction. Beyond
// a preset, continue in the same direction within the editor's speed limits.
function newSpeed(current, pace, relative) {
  const preset = speeds[pace];
  if (!relative || (pace === 'fast' ? current < preset : current > preset)) return preset;
  const scaled = Math.round(current * (pace === 'fast' ? 1.25 : .75) * 100) / 100;
  return Math.max(.1, Math.min(4, scaled));
}

function editEnemies(plan, definitions, { role, index, number, all, relative }, scenery = []) {
  const existing = definitions.filter(o => o.type === 'enemy');
  const candidates = existing.filter(o => !role || o.behavior === role);
  // “Enemy 2” is a visible label. “The second enemy” is a list position.
  // Deleting or renaming a neighbor must not retarget the numbered label.
  const targets = number ? candidates.filter(o => matchesEnemyNumber(o, number))
    : index ? candidates.slice(index - 1, index) : candidates;
  if (!existing.length) throw new Error('This game has no enemies yet. Try “Add a patrolling enemy”.');
  if (!targets.length) throw new Error('No matching enemy. Check the list in Gameplay.');
  if (!all && targets.length !== 1) throw new Error('Several matches. To change every enemy, say “all enemies”. To change one, select it in Gameplay.');
  const label = targets.length === 1 ? targets[0].name : 'all matching enemies (' + targets.length + ')';
  if (plan.action === 'remove') {
    if (definitions.some(o => o.rules.some(rule => targets.some(e => e.id === rule.action.targetId))))
      throw new Error('A rule targets an enemy. Edit that rule in Gameplay before removing enemies.');
    return { definitions: definitions.filter(o => !targets.includes(o)), summary: 'Remove ' + label + '. Keep the rest of the game.' };
  }
  const { behavior, pace } = plan;
  const initial = targets.map(o => [o.behavior, o.speed]);
  for (const target of targets) {
    if (behavior !== 'keep' && target.behavior !== behavior) {
      Object.assign(target, { behavior, radius: behavior === 'chase' ? 5 : 1.5 });
      if (behavior === 'patrol' && scenery.some(item => sceneryHitsObject(item, target)))
        throw new Error('Scenery is in the patrol path. Move the scenery or the enemy before changing its behavior.');
    }
    if (pace !== 'keep' && target.behavior !== 'guard') target.speed = newSpeed(target.speed, pace, relative);
  }
  if (behavior === 'keep' && targets.every(o => o.behavior === 'guard'))
    throw new Error('Guards stay still. Change their behavior to patrol or chase first.');
  if (relative && targets.every((o, i) => o.behavior === initial[i][0] && o.speed === initial[i][1]))
    throw new Error('Already at the ' + (pace === 'fast' ? 'maximum speed of 4' : 'minimum speed of 0.1') + ' m/s.');
  const edits = [];
  if (behavior !== 'keep') edits.push(behaviors[behavior]);
  if (pace !== 'keep' && behavior !== 'guard') {
    const values = targets.filter(o => o.behavior !== 'guard').map(o => o.speed);
    const range = Math.min(...values) === Math.max(...values) ? values[0] : Math.min(...values) + '–' + Math.max(...values);
    edits.push('move at ' + range + ' m/s');
  }
  const note = pace !== 'keep' && targets.some(o => o.behavior === 'guard') ? ' Guards stay still.' : '';
  return { definitions, summary: 'Set ' + label + ' to ' + edits.join(' and ') + '.' + note };
}

// No generated code, coordinates, IDs or rules are accepted from the model.
// Build and validate a separate proposal before mutating any editor state.
export function proposeGame(plan, state, prompt = '') {
  checkPlan(plan);
  const intent = interpret(prompt);
  verifyIntent(plan, intent);
  // Even the first “+ Patrol” on a fresh scan should produce a winnable objective.
  const padsOnly = state.definitions.every(o => o.type === 'launchpad');
  const { action, gems, enemies } = plan.action === 'add' && padsOnly
    ? { ...plan, action: 'create', gems: 1 } : plan;
  if (!state.walk?.spawn) throw new Error('Recalculate the floor and check the start position first.');
  let definitions = structuredClone(state.definitions), route = state.route;
  const extend = action === 'create' && !padsOnly && intent.adds;
  const replace = action === 'create' && !padsOnly && !extend;
  const items = intent.pickups?.length ? intent.pickups : [{ count: gems }];
  const targetCount = items.map(({ shape, count }) => {
    const pickup = shape ? COLLECTIBLE_SHAPES[shape].toLowerCase() : 'gem';
    return count + ' ' + pickup + (count === 1 ? '' : 's');
  }).join(', ');
  let summary;
  if (extend) {
    route = extendRoute(state, definitions, gems);
    summary = 'Add ' + targetCount + ' and extend the route. Keep existing objects and rules. ';
  } else if (action === 'create') {
    const retained = padsOnly ? definitions : [];
    const game = createStarterGame(state.walk, gems, null, state.scenery, retained);
    if (!game) throw new Error('No verified round trip for that many gems. Try fewer gems or move the start.');
    ({ definitions, route } = game);
    definitions.push(...retained);
    summary = (replace ? 'Replace all ' + state.definitions.length + ' gameplay objects and their rules with ' : 'Create ') +
      targetCount + ' and a return goal. ';
  } else if (action === 'add') {
    summary = '';
  } else {
    ({ definitions, summary } = editEnemies(intent.plan, definitions, intent.target, state.scenery));
  }
  if (action === 'create') {
    // Apply shapes only to new pickups, retaining prior names and rule targets.
    const pickups = definitions.filter(o => o.type === 'collectible');
    let i = pickups.length - gems;
    for (const { shape, count } of items) {
      for (let j = 0; j < count; j++, i++) {
        if (shape) Object.assign(pickups[i], { shape, name: availableName(definitions, COLLECTIBLE_SHAPES[shape], i + 1, pickups[i]) });
      }
    }
  }
  const startCount = definitions.filter(o => o.type === 'enemy').length;
  if (startCount + enemies > GAME_LIMITS.enemies) throw new Error('A game supports up to 8 enemies.');
  const opponents = intent.brief && enemies
    ? [{ behavior: plan.behavior, pace: plan.pace, count: enemies }]
    : intent.opponents || [];
  for (const { behavior, pace, count } of opponents) {
    const speed = speeds[pace];
    const radius = behavior === 'chase' ? 5 : 1.5;
    const behaviorText = behaviors[behavior] + (behavior === 'guard' ? '' : ' at ' + speed + ' m/s');
    for (let i = 0; i < count; i++) {
      const position = findEnemyPosition(state.walk, definitions, route, state.scenery, behavior);
      if (!position) throw new Error('No clear position for every enemy. Try fewer enemies or move the start.');
      const enemy = createEnemy(position, behavior, speed, radius);
      enemy.name = nextEnemyName(definitions);
      definitions.push(enemy);
    }
    summary += 'Add ' + count + (count === 1 ? ' enemy' : ' enemies') + ' to ' + behaviorText + '. ';
  }
  validateGameplay(definitions);
  return { summary: summary.trim(), replace, definitions, route };
}
