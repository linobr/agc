import { createStarterGame } from './starter-game.js';
import { GAME_LIMITS, validateGameplay } from './gameplay.js';
import { createEnemy, findEnemyPosition } from './enemies.js';

const speeds = { slow: 0.65, normal: 1.2, fast: 2.4 };
const behaviors = { guard: 'stand guard', patrol: 'patrol', chase: 'chase you' };
const unsupported = 'Try “3 gems and a guard”, “Add a patrol”, “Make all enemies chase me” or “Remove all enemies”.';
const words = new Map(Object.entries({
  a: 1, an: 1, ein: 1, eine: 1, einen: 1, eins: 1, one: 1, two: 2, zwei: 2, three: 3, drei: 3,
  four: 4, vier: 4, five: 5, funf: 5, six: 6, sechs: 6, seven: 7, sieben: 7,
  eight: 8, acht: 8, nine: 9, neun: 9, ten: 10, zehn: 10, zero: 0, null: 0,
}));

// Static hosting and unsupported Macs have a small, explicit command vocabulary.
// The same finite plan is used by both the optional model and the command parser.
function tokenize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[a-z]+|-?\d+(?:[.,]\d+)?/g) || [];
}
const quantified = tokens => tokens.some(token => words.has(token) || /\d/.test(token));
export function commandPlan(text) {
  const tokens = tokenize(text);
  const has = expression => tokens.some(word => expression.test(word));
  const gem = /^(?:gems?|crystals?|collectibles?|kristall(?:e|en)?|edelstein(?:e|en)?|munzen?|coins?)$/;
  const enemy = /^(?:enem(?:y|ies)|guards?|sentr(?:y|ies)|patrols?|gegner\w*|wachter\w*|wachen?|feinde?n?|verfolger\w*|patrouillen?)$/;
  const count = type => {
    const i = tokens.findIndex(word => type.test(word));
    if (i < 0) return 0;
    for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
      const word = tokens[j];
      if (/^(?:und|and|mit|with|plus)$/.test(word) || gem.test(word) || enemy.test(word)) break;
      if (words.has(word)) return words.get(word);
      if (Number.isFinite(Number(word.replace(',', '.')))) return Number(word.replace(',', '.'));
    }
    return 1;
  };
  const removes = has(/^(?:remove|delete|clear|entfern\w*|losch\w*|weg)$/);
  const tunes = has(/^(?:change|set|switch|tune|make|mach\w*|ander\w*|stell\w*|soll\w*|let|lass\w*)$/);
  const behavior = has(/^(?:chase\w*|chasing|pursu\w*|folg\w*|verfolg\w*|jag\w*)$/) ? 'chase'
    : has(/^(?:guards?|stationary|still|wachter\w*|wache\w*|steh\w*)$/) ? 'guard' : 'patrol';
  const pace = has(/^(?:slow\w*|langsam\w*)$/) ? 'slow' : has(/^(?:fast\w*|quick\w*|schnell\w*)$/) ? 'fast' : 'normal';
  const newGame = has(/^(?:spiel|game|runde)$/) && has(/^(?:create|build|make|new|design|erstell\w*|mach\w*|bau\w*|neu\w*)$/);
  let gems = count(gem), enemies = count(enemy);
  if (has(/^(?:nicht|not|kein\w*|no|never|without|ohne)$/) || removes && (has(gem) || !has(enemy)))
    throw new Error(unsupported);
  if (newGame && !has(gem)) gems = enemies ? 1 : 3;
  if (has(gem) && !gems || has(enemy) && !enemies) throw new Error('Use 1–5 gems and 1–4 enemies per request.');
  const adding = has(/^(?:add|create|place|fug\w*|setz\w*|erstell\w*)$/)
    || quantified(tokens) && has(/^(?:make|mach\w*|lass\w*)$/);
  const action = removes ? 'remove' : gems ? 'create'
    : enemies ? (tunes && !adding ? 'tune' : 'add') : 'unsupported';
  if (action === 'remove' || action === 'tune') checkScope(action, tokens);
  if (action === 'remove' || action === 'tune') enemies = 0;
  return { action, gems, enemies, behavior, pace };
}

// A request about an individual enemy must never become a bulk edit.
function checkScope(action, tokens) {
  if (['remove', 'tune'].includes(action) && quantified(tokens))
    throw new Error('This command changes every enemy. Select a single enemy in Gameplay to edit it individually.');
}

export function checkPlan(plan) {
  if (!plan || !['create','add','tune','remove'].includes(plan.action) ||
      Object.keys(plan).length !== 5 || !Object.hasOwn(behaviors, plan.behavior) ||
      !Object.hasOwn(speeds, plan.pace) || typeof plan.behavior !== 'string' || typeof plan.pace !== 'string')
    throw new Error(unsupported);
  const { action, gems, enemies } = plan;
  if (!Number.isInteger(gems) || gems < 0 || gems > 5 || !Number.isInteger(enemies) || enemies < 0 || enemies > 4)
    throw new Error('Use 1–5 gems and up to 4 enemies per request.');
  if ((action === 'create') !== (gems > 0) || (action === 'add' && !enemies) ||
      (action === 'remove' || action === 'tune') && enemies) throw new Error(unsupported);
  return plan;
}

// No generated code, coordinates, IDs or rules are accepted from the model.
// Build and validate a separate proposal before mutating any editor state.
export function proposeGame(plan, state, prompt = '') {
  checkPlan(plan);
  checkScope(plan.action, tokenize(prompt));
  // Even the first “+ Patrol” on a fresh scan should produce a winnable objective.
  const { action, gems, enemies, behavior, pace } = plan.action === 'add' && !state.definitions.length
    ? { ...plan, action: 'create', gems: 1 } : plan;
  if (!state.walk?.spawn) throw new Error('Recalculate the floor and check the start position first.');
  let definitions = structuredClone(state.definitions), route = state.route;
  const existing = definitions.filter(o => o.type === 'enemy');
  const replace = action === 'create' && definitions.length > 0;
  const speed = speeds[pace];
  const radius = behavior === 'chase' ? 5 : 1.5;
  const behaviorText = behaviors[behavior] + (behavior === 'guard' ? '' : ' at ' + speed + ' m/s');
  let summary;
  if (action === 'create') {
    const game = createStarterGame(state.walk, gems);
    if (!game) throw new Error('No verified round trip for that many gems. Try fewer gems or move the start.');
    ({ definitions, route } = game);
    summary = (replace ? 'Replace all ' + state.definitions.length + ' gameplay objects and their rules with ' : 'Create ') +
      gems + (gems === 1 ? ' gem' : ' gems') + ' and a return goal. ';
  } else if (action === 'add') {
    summary = '';
  } else if (!existing.length) {
    throw new Error('This game has no enemies yet. Try “Add a patrolling enemy”.');
  } else if (action === 'remove') {
    if (definitions.some(o => o.rules.some(rule => existing.some(e => e.id === rule.action.targetId))))
      throw new Error('A rule targets an enemy. Edit that rule in Gameplay before removing enemies.');
    definitions = definitions.filter(o => o.type !== 'enemy');
    summary = 'Remove all enemies (' + existing.length + '). Keep the rest of the game.';
  } else {
    const tokens = tokenize(prompt);
    const speedOnly = pace !== 'normal' && behavior === 'patrol' && !tokens.some(t => t.startsWith('patro'));
    for (const enemy of existing) {
      if (behavior !== 'guard') enemy.speed = speed;
      if (!speedOnly && enemy.behavior !== behavior) Object.assign(enemy, { behavior, radius });
    }
    summary = speedOnly ? 'Set enemy speed to ' + speed + ' m/s. Stationary guards stay still.'
      : 'Set all enemies (' + existing.length + ') to ' + behaviorText + '.';
  }
  const startCount = action === 'create' ? 0 : existing.length;
  if (startCount + enemies > GAME_LIMITS.enemies) throw new Error('A game supports up to 8 enemies.');
  for (let i = 1; i <= enemies; i++) {
    const position = findEnemyPosition(state.walk, definitions, route);
    if (!position) throw new Error('No clear position for every enemy. Try fewer enemies or move the start.');
    const enemy = createEnemy(position, behavior, speed, radius);
    enemy.name = 'Enemy ' + (startCount + i);
    definitions.push(enemy);
  }
  if (enemies) summary += 'Add ' + enemies + (enemies === 1 ? ' enemy' : ' enemies') + ' to ' + behaviorText + '.';
  validateGameplay(definitions);
  return { summary: summary.trim(), replace, definitions, route };
}
