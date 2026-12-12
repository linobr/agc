import { createStarterGame, matchesRoute } from './starter-game.js';
import { COLLECTIBLE_SHAPES, GAME_LIMITS, validateGameplay } from './gameplay.js';
import { createEnemy, findEnemyPosition } from './enemies.js';
import { speeds, behaviors, unsupported, checkPlan } from './prompt-plan.mjs';
export { checkPlan };

const words = new Map(Object.entries({
  a: 1, an: 1, ein: 1, eine: 1, einen: 1, einer: 1, einem: 1, eins: 1, one: 1, two: 2, zwei: 2, three: 3, drei: 3,
  four: 4, vier: 4, five: 5, funf: 5, six: 6, sechs: 6, seven: 7, sieben: 7,
  eight: 8, acht: 8, nine: 9, neun: 9, ten: 10, zehn: 10, zero: 0, null: 0,
}));
const ordinals = ['first','second','third','fourth','fifth','sixth','seventh','eighth'];
const german = ['erst','zweit','dritt','viert','funft','sechst','siebt','acht'];
const gem = /^(?:gems?|crystals?|collectibles?|kristall(?:e|en)?|edelstein(?:e|en)?|munzen?|coins?|stars?|stern(?:e|en)?|chests?|(?:schatz)?truhen?)$/;
const enemy = /^(?:enem(?:y|ies)|guards?|sentr(?:y|ies)|patrols?|chasers?|pursuers?|(?:gegner|wachter|verfolger)(?:n|in|innen)?|wachen?|feinde?n?|patrouillen?)$/;
const remove = /^(?:remove|delete|clear|entfern\w*|losch\w*|weg)$/;
const scopeError = 'To change every enemy, say “all enemies”. For one, try “the second enemy” or select it in Gameplay.';
const roleOf = noun => /^(guard|sentr|wach)/.test(noun) ? 'guard'
  : /^(chaser|pursuer|verfolger)/.test(noun) ? 'chase' : /^patro/.test(noun) ? 'patrol' : null;

const shapeOf = noun => /^(?:munz|coin)/.test(noun) ? 'coin'
  : /^(?:star|stern)/.test(noun) ? 'star' : /(?:chest|truhe)/.test(noun) ? 'chest' : null;
const listHelp = 'List each group with a count, like “Add a guard and two chasers”. Make other changes separately.';

// Parse a whole list locally or reject it. The five-field provider format only
// carries totals. Roles, speeds and shapes always come from the original text.
function parseGroups(text) {
  let list = text.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '').replace(/^(?:please|bitte) /, '');
  const add = /^(?:add|place|fuge|fug|erganze|setze)\s+/;
  const create = /^(?:create|make|build|design|erstelle?|baue?|mache?)\s+(?:mir\s+)?/;
  const adds = add.test(list);
  if (adds) list = list.replace(add, '').replace(/\s+hinzu$/, '');
  else list = list.replace(create, '');
  const game = /^(?:a |ein |eine )?(?:new |neues |neue )?(?:game|spiel|runde) (?:with|mit) /;
  const newGame = game.test(list);
  if (adds && newGame) throw new Error(listHelp);
  const parts = list.replace(game, '').split(/\s*,\s*(?:(?:und|and)\s+)?|\s+(?:and|und|plus|with|mit)\s+|\s*\+\s*/);
  const pickups = [], opponents = [];
  let gems = 0, enemies = 0;
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    const noun = tokens.pop();
    const number = tokens.shift();
    const count = words.get(number) ?? (/^\d+$/.test(number) ? Number(number) : null);
    if (!count) throw new Error(listHelp);
    if (gem.test(noun)) {
      if (tokens.length && !(tokens.join(' ') === 'treasure' && /^chests?$/.test(noun))) throw new Error(listHelp);
      gems += count;
      pickups.push({ shape: shapeOf(noun), count });
      continue;
    }
    if (!enemy.test(noun)) throw new Error(listHelp);
    let pace = 'normal', behavior = roleOf(noun);
    if (/^(?:slow|fast|quick|(?:normal|schnell|langsam)(?:e[nrms]?)?)$/.test(tokens[0])) {
      const speed = tokens.shift();
      pace = /^(?:slow|langsam)/.test(speed) ? 'slow' : /^normal/.test(speed) ? 'normal' : 'fast';
    }
    if (!behavior && /^(?:patrolling|chasing|stationary|(?:patrouillierend|verfolgend|stehend)e[nrms]?)$/.test(tokens[0]))
      behavior = behaviorFor([tokens.shift()]);
    if (tokens.length || behavior === 'guard' && pace !== 'normal') throw new Error(listHelp);
    enemies += count;
    opponents.push({ behavior: behavior || 'patrol', pace, count });
  }
  if (newGame && !gems) gems = 1;
  const plan = checkPlan({ action: gems ? 'create' : 'add', gems, enemies,
    behavior: opponents[0]?.behavior || 'patrol', pace: opponents[0]?.pace || 'normal' });
  return { plan, pickups, opponents, adds };
}

function ordinal(token = '') {
  if (ordinals.includes(token)) return ordinals.indexOf(token) + 1;
  if (/^\d+(st|nd|rd|th)$/.test(token)) return parseInt(token, 10);
  return german.indexOf(token.replace(/e[nmrs]?$/, '')) + 1 || null;
}

// Both the command parser and model proposals must pass the same language guards.
function inspect(text) {
  const normalized = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '').replace(/ß/g, 'ss');
  const tokens = normalized.match(/-?\d+(?:[.,]\d+)?(?:st|nd|rd|th)?|[a-z]+/g) || [];
  const has = expression => tokens.some(word => expression.test(word));
  const removes = has(remove);
  const adds = has(/^(?:add\w*|extra|another|additional|noch|fug\w*|hinzu\w*|weitere\w*|zusatzlich\w*|erganz\w*)$/) ||
    has(gem) && has(/^more$/);
  const tunes = has(/^(?:change|set|switch|tune|make|mach\w*|ander\w*|stell\w*|soll\w*|let|lass\w*|speed|slow|beschleunig\w*)$/);
  if (has(/^(?:nicht|nie|not|dont|doesnt|kein\w*|no|never|without|ohne|except|excluding|ausser|weder|avoid|keinesfalls)$/))
    throw new Error(unsupported);
  const pickups = tokens.filter(word => gem.test(word));
  const shape = shapeOf(pickups[0]);
  if (shape && has(/^(?:near|beside|next|behind|above|below|neben|hinter|vor|unter|uber|bei|eingang|entrance)$/))
    throw new Error('Use Gameplay to position collectibles manually. Prompts place them on the route.');
  const nouns = tokens.filter(word => enemy.test(word));
  // An unsupported item in a list must not disappear merely because the
  // remaining item is a single recognized object. A goal is implicit on create.
  const objects = pickups.length + nouns.length;
  const entries = normalized.split(/\s*,\s*(?:(?:und|and)\s+)?|\s+(?:and|und|plus)\s+|\s*\+\s*/);
  const goal = !adds && pickups.length && /^(?:a goal|ein ziel)[.!?]*$/.test(entries.at(-1).trim());
  if (objects && entries.length > objects + Number(goal)) throw new Error(listHelp);
  const tuningRole = nouns.length === 2 && tunes && !adds && !removes && !/[,+]/.test(normalized) &&
    !has(/^(?:and|und|plus|with|mit)$/) && /^(?:guard|patrol)$/.test(nouns[1]);
  if (pickups.length > 1 || nouns.length > 1 && !tuningRole) {
    const groups = parseGroups(normalized);
    return { tokens, has, groups, adds: groups.adds };
  }
  if (removes && (adds || has(gem) || !has(enemy))) throw new Error(unsupported);
  const pace = has(/^(?:slow\w*|langsam\w*)$/) ? 'slow'
    : has(/^(?:fast\w*|quick\w*|schnell\w*|beschleunig\w*)$/) || has(/^speed$/) && has(/^up$/) ? 'fast'
    : has(/^normal\w*$/) ? 'normal' : null;
  return { tokens, has, removes, adds, tunes, pace, noun: nouns[0], shape };
}

// Resolve references in the editor. No names, IDs, positions or scene data
// are sent to the model. Never widen an unclear target into a bulk edit.
function scope(intent, action) {
  const { tokens, has, noun, removes } = intent;
  if (!noun || (action === 'remove') !== removes || has(gem) ||
      has(/^(?:left\w*|right\w*|link\w*|recht\w*|near\w*|nah\w*|closest|last|letzt\w*|selected|ausgewahlt\w*|other|bis|but|aber|in|am|im|mit|bei|on|at|by|inside|around|except|vor|hinter|neben|behind)$/))
    throw new Error(scopeError);
  const i = tokens.indexOf(noun);
  const before = tokens[i - 1], after = tokens[i + 1];
  if (ordinal(before) && /^\d+$/.test(after)) throw new Error(scopeError);
  const index = ordinal(before) ?? (/^\d+$/.test(after) ? Number(after) : null);
  const role = roleOf(noun);
  const all = /^(?:alle[nmrs]?|all|every|samtliche[nmrs]?)$/.test(before) ||
    before === 'the' && tokens[i - 2] === 'all' ||
    action === 'tune' && (noun === 'enemies' && (!before || /^(?:the|make|let|set|change|speed|up|slow|down)$/.test(before)) ||
      noun === 'gegner' && (before === 'die' || before === 'der' && has(/^geschwindigkeit$/)));
  const singular = /^(?:the|den)$/.test(before) && /^(?:enemy|gegner|feind)$/.test(noun);
  if (tokens.some((word, j) => words.has(word) ||
      ((/\d/.test(word) || ordinal(word)) && !(index && (j === i - 1 || j === i + 1)))) ||
      (index !== null && (!index || all)) || (!index && !role && !all && !singular)) throw new Error(scopeError);
  if (action === 'remove' && tokens.some(word => word !== noun && !remove.test(word) &&
      !/^(?:please|bitte|all|every|alle[nmrs]?|samtliche[nmrs]?|the|den|die|der|das|nur|only|ich|mochte|will|loschen|du|kannst|can|you)$/.test(word)
      && !ordinal(word) && !/^\d+$/.test(word))) throw new Error(scopeError);
  return { index, role, all };
}

function behaviorFor(tokens) {
  return tokens.some(t => /^(?:chase\w*|chasing|pursu\w*|folg\w*|verfolg\w*|jag\w*)$/.test(t)) ? 'chase'
    : tokens.some(t => /^(?:guards?|stationary|still|wachter\w*|wache\w*|steh\w*)$/.test(t)) ? 'guard'
    : tokens.some(t => /^patro/.test(t)) ? 'patrol' : null;
}

export function commandPlan(text) {
  const intent = inspect(text);
  if (intent.groups) return intent.groups.plan;
  const { tokens, has, removes, adds, tunes, pace, noun } = intent;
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
  const newGame = has(/^(?:spiel|game|runde)$/) && has(/^(?:create|build|make|new|design|erstell\w*|mach\w*|bau\w*|neu\w*)$/);
  let gems = count(gem), enemies = count(enemy);
  if (newGame && !has(gem)) gems = enemies ? 1 : 3;
  if (has(gem) && !gems || noun && !enemies) throw new Error('Use 1–5 gems and 1–4 enemies per request.');
  const adding = adds || has(/^(?:create|place|setz\w*|erstell\w*)$/) ||
    tokens.slice(0, tokens.indexOf(noun)).some(t => words.has(t) || /^\d+$/.test(t));
  const action = removes ? 'remove' : gems ? 'create'
    : enemies ? ((tunes || pace) && !adding ? 'tune' : 'add') : 'unsupported';
  if (action === 'remove' || action === 'tune') {
    scope(intent, action);
    enemies = 0;
  }
  const behavior = behaviorFor(action === 'tune' ? tokens.filter(t => t !== noun) : tokens);
  const editing = action === 'tune';
  return { action, gems, enemies, behavior: behavior || (editing ? 'keep' : 'patrol'), pace: pace || (editing ? 'keep' : 'normal') };
}

// Precise follow-up edits are local even if a provider is enabled.
export function localEditPlan(text, state) {
  const intent = inspect(text);
  if (intent.groups) return intent.groups.plan;
  if (intent.shape) return commandPlan(text);
  if (intent.removes || intent.adds && intent.has(gem) && state.definitions.length ||
      intent.noun && !intent.adds && !intent.has(gem) && (intent.tunes || intent.pace)) {
    const plan = commandPlan(text);
    if (plan.action === 'remove' || plan.action === 'tune' && (plan.behavior !== 'keep' || plan.pace !== 'keep') ||
        intent.adds && intent.has(gem)) return plan;
  }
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
  definitions.push(...added);
  return game.route;
}

function editEnemies(plan, intent, definitions, { role, index, all }) {
  const existing = definitions.filter(o => o.type === 'enemy');
  const candidates = existing.filter(o => !role || o.behavior === role);
  const targets = index ? candidates.slice(index - 1, index) : candidates;
  if (!existing.length) throw new Error('This game has no enemies yet. Try “Add a patrolling enemy”.');
  if (!targets.length) throw new Error('No matching enemy. Check the list in Gameplay.');
  if (!all && targets.length !== 1) throw new Error(scopeError);
  const label = targets.length === 1 ? targets[0].name : 'all matching enemies (' + targets.length + ')';
  if (plan.action === 'remove') {
    if (definitions.some(o => o.rules.some(rule => targets.some(e => e.id === rule.action.targetId))))
      throw new Error('A rule targets an enemy. Edit that rule in Gameplay before removing enemies.');
    return { definitions: definitions.filter(o => !targets.includes(o)), summary: 'Remove ' + label + '. Keep the rest of the game.' };
  }
  const behavior = behaviorFor(intent.tokens.filter(t => t !== intent.noun)) ||
    (intent.pace ? 'keep' : plan.behavior);
  const pace = intent.pace || (behavior === 'keep' ? plan.pace : 'keep');
  if (behavior === 'keep' && pace === 'keep') throw new Error(unsupported);
  for (const target of targets) {
    if (behavior !== 'keep' && target.behavior !== behavior)
      Object.assign(target, { behavior, radius: behavior === 'chase' ? 5 : 1.5 });
    if (pace !== 'keep' && target.behavior !== 'guard') target.speed = speeds[pace];
  }
  if (behavior === 'keep' && targets.every(o => o.behavior === 'guard'))
    throw new Error('Guards stay still. Change their behavior to patrol or chase first.');
  const edits = [];
  if (behavior !== 'keep') edits.push(behaviors[behavior]);
  if (pace !== 'keep' && behavior !== 'guard') edits.push('move at ' + speeds[pace] + ' m/s');
  const note = pace !== 'keep' && targets.some(o => o.behavior === 'guard') ? ' Guards stay still.' : '';
  return { definitions, summary: 'Set ' + label + ' to ' + edits.join(' and ') + '.' + note };
}

// No generated code, coordinates, IDs or rules are accepted from the model.
// Build and validate a separate proposal before mutating any editor state.
export function proposeGame(plan, state, prompt = '') {
  checkPlan(plan);
  const intent = inspect(prompt);
  const groups = intent.groups;
  if (groups && Object.keys(groups.plan).some(key => groups.plan[key] !== plan[key])) throw new Error(listHelp);
  const target = ['remove', 'tune'].includes(plan.action) ? scope(intent, plan.action) : null;
  if (!target && intent.removes) throw new Error(unsupported);
  // Even the first “+ Patrol” on a fresh scan should produce a winnable objective.
  const { action, gems, enemies, behavior, pace } = plan.action === 'add' && !state.definitions.length
    ? { ...plan, action: 'create', gems: 1 } : plan;
  if (!state.walk?.spawn) throw new Error('Recalculate the floor and check the start position first.');
  let definitions = structuredClone(state.definitions), route = state.route;
  const extend = action === 'create' && definitions.length > 0 && intent.adds;
  const replace = action === 'create' && definitions.length > 0 && !extend;
  const items = groups?.pickups.length ? groups.pickups : [{ shape: intent.shape, count: gems }];
  const targetCount = items.map(({ shape, count }) => {
    const pickup = shape ? COLLECTIBLE_SHAPES[shape].toLowerCase() : 'gem';
    return count + ' ' + pickup + (count === 1 ? '' : 's');
  }).join(', ');
  let summary;
  if (extend) {
    if (!intent.has(gem)) throw new Error(unsupported);
    route = extendRoute(state, definitions, gems);
    summary = 'Add ' + targetCount + ' and extend the route. Keep existing objects and rules. ';
  } else if (action === 'create') {
    const game = createStarterGame(state.walk, gems);
    if (!game) throw new Error('No verified round trip for that many gems. Try fewer gems or move the start.');
    ({ definitions, route } = game);
    summary = (replace ? 'Replace all ' + state.definitions.length + ' gameplay objects and their rules with ' : 'Create ') +
      targetCount + ' and a return goal. ';
  } else if (action === 'add') {
    summary = '';
  } else {
    ({ definitions, summary } = editEnemies(plan, intent, definitions, target));
  }
  if (action === 'create') {
    // Apply shapes only to new pickups, retaining prior names and rule targets.
    const pickups = definitions.filter(o => o.type === 'collectible');
    let i = pickups.length - gems;
    for (const { shape, count } of items) {
      for (let j = 0; j < count; j++, i++) {
        if (shape) Object.assign(pickups[i], { shape, name: COLLECTIBLE_SHAPES[shape] + ' ' + (i + 1) });
      }
    }
  }
  const startCount = definitions.filter(o => o.type === 'enemy').length;
  if (startCount + enemies > GAME_LIMITS.enemies) throw new Error('A game supports up to 8 enemies.');
  let number = startCount + 1;
  const opponents = groups?.opponents ?? (enemies ? [{ behavior, pace, count: enemies }] : []);
  for (const { behavior, pace, count } of opponents) {
    const speed = speeds[pace];
    const radius = behavior === 'chase' ? 5 : 1.5;
    const behaviorText = behaviors[behavior] + (behavior === 'guard' ? '' : ' at ' + speed + ' m/s');
    for (let i = 0; i < count; i++) {
      const position = findEnemyPosition(state.walk, definitions, route);
      if (!position) throw new Error('No clear position for every enemy. Try fewer enemies or move the start.');
      const enemy = createEnemy(position, behavior, speed, radius);
      while (definitions.some(o => o.name === 'Enemy ' + number)) number++;
      enemy.name = 'Enemy ' + number++;
      definitions.push(enemy);
    }
    summary += 'Add ' + count + (count === 1 ? ' enemy' : ' enemies') + ' to ' + behaviorText + '. ';
  }
  validateGameplay(definitions);
  return { summary: summary.trim(), replace, definitions, route };
}
