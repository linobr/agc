import { scanCommand, scanSpinRequest } from './scan-actions.js';
import { LIBRARY, assetById } from './asset-catalog.mjs';
import { ONLINE } from './online-catalog.mjs';
import { requiresWalkBuild } from './build-intent.mjs';
import { challengeRequest } from './challenges.js';
import { commandCuts, queryLibrary } from './library-query.js';
import { interpret } from './prompt-intent.js';
import { normalizeRequest } from './prompt-language.js';
import { containsKey, validChatPlan } from './prompt-plan.mjs';
import { add, invalid, quantities, placement } from './scenery-intent.js';
import { foldScenery } from './scenery-reference.js';

// Translate one additive gameplay clause with the regular command parser.
// A creation, replacement, reference, rule or ambiguous count must not be
// shortened into an addition just to fit the chat command vocabulary.
function addition(clause, counts) {
  const noun = clause.replace(/^(?:add|place|put|spawn|f[uü]ge?|fuege?|setze?|platziere?) /, '').replace(/ (?:hinzu|ein)$/, '');
  if (!/^(?:[1-5]|a|an|one|two|three|four|five|ein(?:e[nm]?)?|zwei|drei|vier|fünf|fuenf) /.test(noun)) return;
  let intent;
  try { intent = interpret('Add ' + noun); } catch { return; }
  if (!intent.adds || intent.pickups.length + intent.opponents.length !== 1) return;
  const [pickup] = intent.pickups, [enemy] = intent.opponents;
  const { count } = pickup || enemy;
  counts.pickups += pickup ? count : 0;
  counts.enemies += enemy ? count : 0;
  const type = pickup ? pickup.shape || 'gem' : enemy.behavior === 'chase' ? 'chaser' : enemy.behavior;
  const speed = enemy && enemy.pace !== 'normal' ? enemy.pace + ' ' : '';
  return 'Add ' + (count === 1 ? 'a ' : count + ' ') + speed + type + (count === 1 ? '' : 's');
}

// Match a complete lighting instruction, including when it is one clause
// of a larger request. "A night guard" must remain a request for a guard.
export function lightingCommand(clause) {
  const setting = clause.replace(/^(?:(?:set|switch|change) (?:the )?(?:lighting|time of day|scene|map|it) to|(?:switch|change|go)(?: back)? to|make (?:it|the scene|the map)|turn on|use|stelle? (?:die )?(?:beleuchtung|tageszeit|szene) auf|wechs(?:le|el) zu|mache?(?: es)?) /, '');
  if (/^(?:moonlight|night(?:time| time| mode)?|nacht(?:modus)?|verwandle die umgebung in eine nachtlandschaft)$/.test(setting))
    return 'Night';
  if (/^(?:daylight|day(?:time| time| mode)?|tag(?:eslicht)?)$/.test(setting))
    return 'Daylight';
}

function command(clause, counts) {
  const lighting = lightingCommand(clause);
  if (lighting) return ['light', lighting];
  if (/^(?:(?:add|place|build) )?(?:a |one )?(?:jump|launch|bounce)[ -]?pad$/.test(clause))
    return ['pad', 'Add a jump pad'];
  if (/^make all enemies (?:faster|slower|chase me|patrol|stand still)$/.test(clause))
    return ['enemies', 'M' + clause.slice(1)];
  const challenge = challengeRequest(clause.replace(/^(?:a |one )?checkpoint$/, 'add a checkpoint')
    .replace(/^set (?:a |an )?(?=\d)/, ''));
  if (challenge?.checkpoint && !challenge.reference) return ['flag', 'Add a checkpoint'];
  if (challenge?.timeLimit) return ['timer', 'Time trial ' + challenge.timeLimit + ' seconds'];
  const game = addition(clause, counts);
  if (game) return ['game', game];
}

// Keep unrecognised clauses intact for the appropriate placement tool.
// It must account for each one before the commands can be previewed.
export function splitChatCommands(clauses) {
  const counts = { pickups: 0, enemies: 0 }, tools = new Set(), commands = [], extras = [];
  for (const raw of clauses) {
    const clause = raw.trim().replace(/^(?:also|auch) /, '');
    if (!clause || invalid.test(foldScenery(clause))) return null;
    const result = command(clause, counts);
    if (result) {
      const [tool, value] = result;
      if (tool !== 'game' && tools.has(tool)) return null;
      tools.add(tool);
      commands.push(value);
    } else {
      const shared = tools.has('game') || tools.has('library') || tools.has('flag') || tools.has('pad');
      extras.push({ clause, shared });
      tools.add('library');
    }
  }
  if (counts.pickups > 5 || counts.enemies > 4 || !validChatPlan({ reply: 'Local preview', commands, groups: [] })) return null;
  return { tools, commands, extras };
}

// Only combine different tools. Pure model lists retain library search,
// partial results and online lookup. Pure game lists keep their own rules.
export function combinedChatPlan(text) {
  if (typeof text !== 'string' || text.length > 400 || !text.isWellFormed() ||
      /[\p{Cc}\p{Cf}]|\d[.,]\d/u.test(text) || containsKey(text) || requiresWalkBuild(text)) return null;
  const input = normalizeRequest(text)
    .replace(/ and then | und dann /g, ' and ')
    .replace(/([,.;!]) *(?:then|dann) /g, '$1 ');
  if (invalid.test(foldScenery(input))) return null;
  if (text.includes('?') && !/^(?:(?:please|bitte) )?(?:(?:can|could|would|will) you|kannst du) /i.test(text.trim())) return null;
  const cuts = commandCuts(input, /, ?(?:(?:and|und) )?|[.;!] | (?:and|und|plus|&|\+) /g);
  const clauses = piecesOf(input, cuts);
  if (clauses.length < 2 || clauses.length > 4 || clauses.includes('')) return null;
  return planClauses(clauses);
}

function piecesOf(s, cuts) {
  return Array.from({length:cuts.length+1}, (_,i)=>
    s.slice(i ? cuts[i-1].index+cuts[i-1][0].length : 0,cuts[i]?.index).trim());
}

function planClauses(clauses, withScan = false) {
  try {
    const batch = splitChatCommands(clauses);
    if (!batch || (!withScan && batch.tools.size < 2)) return null;
    // A second pad requires a separate surface choice. Other gameplay
    // edits are staged against the new state and the jump is tested again.
    if (withScan && batch.tools.has('pad')) return null;
    for (const { clause, shared } of batch.extras) {
      if (requiresWalkBuild(clause)) return null;
      const match = queryLibrary(clause, LIBRARY, { bare: true, vocabulary: ONLINE });
      if (!match || match.missing.length + match.groups.length !== 1) return null;
      const words = foldScenery(clause);
      // Only explicit model requests can become a named omission. Never
      // reinterpret an unknown action as a prop to be silently skipped.
      if (match.missing.length && !add.test(words) && !quantities.has(words.split(' ')[0]) && !/^[1-8] /.test(words)) return null;
      // A trailing location in a list can modify the entire list.
      if (shared && placement(words).placement && !add.test(words)) return null;
    }
    const { commands } = batch;
    if (!batch.extras.length) return { commands };
    // Semicolons retain separate placements. Re-parse the complete list to
    // check the eight-model limit including any unavailable entries.
    const lookupText = batch.extras.map(e => e.clause).join('; ');
    const options = { bare: true, vocabulary: ONLINE };
    const models = queryLibrary(lookupText, LIBRARY, options);
    if (!models || models.groups.length + models.missing.length !== batch.extras.length ||
        !validChatPlan({ reply:'Local preview', commands, groups:models.groups })) return null;
    if (models.missing.length) {
      const indexed = queryLibrary(lookupText, LIBRARY, { ...options, fallback: ONLINE });
      models.lookupText = lookupText;
      models.hints = indexed?.groups.map(g => assetById(g.assetId)).filter(m => m.online).map(m => m.name);
    }
    return { commands, models };
  } catch { return null; }
}

// Keep a complete scan instruction together (including "spin and launch"
// and a star above it). Only stage companion edits if every clause resolves.
export function combinedScanPlan(text) {
  if (typeof text !== 'string' || text.length > 400 || !text.isWellFormed() ||
      !/\b(?:spin|spinning|rotate|rotating|drehen|drehung|rotieren|scan|scanned|jump|collectible|sprungfeld|sprungaufgabe)\b/i.test(text) ||
      /[?\p{Cc}\p{Cf}]|\d[.,]\d/u.test(text) || containsKey(text)) return null;
  const s = normalizeRequest(text);
  const cuts = commandCuts(s, /(?:[,;.!] *(?:(?:and|und) )?| (?:and|und|plus|&|\+) )(?:(?:then|dann|also|auch) )*/g);
  if (!cuts.length || cuts.length > 6) return null;
  const pieces = piecesOf(s, cuts);
  if (pieces.includes('')) return null;
  for (let i=0; i<pieces.length; i++) {
    for (let j=Math.min(i+2,cuts.length); j>=i; j--) {
      const rest = [...pieces.slice(0,i), ...pieces.slice(j+1)];
      if (!rest.length || rest.length>4) continue;
      const clause=s.slice(i ? cuts[i-1].index+cuts[i-1][0].length : 0,cuts[j]?.index);
      const scan=scanCommand(clause), spin=j===i && scanSpinRequest(clause);
      if (!scan?.action && !spin) continue;
      const extras=planClauses(rest,true);
      if (extras) return scan ? { scan, extras } : { spin, extras };
    }
  }
  return null;
}
