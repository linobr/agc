import { LIBRARY } from './asset-catalog.mjs';
import { requiresWalkBuild } from './build-intent.mjs';
import { challengeRequest } from './challenges.js';
import { queryLibrary } from './library-query.js';
import { interpret } from './prompt-intent.js';
import { normalizeRequest } from './prompt-language.js';
import { containsKey, validChatPlan } from './prompt-plan.mjs';
import { add, invalid } from './scenery-intent.js';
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

function command(clause, counts) {
  if (/^(?:(?:make it|switch to|set lighting to|mach(?:e)? es) )?(?:night|nighttime|moonlight|nacht)$/.test(clause))
    return ['light', 'Night'];
  if (/^(?:(?:make it|switch to|set lighting to|mach(?:e)? es) )?(?:day|daylight|daytime|tag)$/.test(clause))
    return ['light', 'Daylight'];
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

// Only combine different tools. Pure model lists retain library search,
// partial results and online lookup. Pure game lists keep their own rules.
export function combinedChatPlan(text) {
  if (typeof text !== 'string' || text.length > 400 || !text.isWellFormed() ||
      /[\p{Cc}\p{Cf}]|\d[.,]\d/u.test(text) || containsKey(text) || requiresWalkBuild(text)) return null;
  const input = normalizeRequest(text).replace(/ and then | und dann /g, ' and ');
  if (invalid.test(foldScenery(input))) return null;
  if (text.includes('?') && !/^(?:(?:please|bitte) )?(?:(?:can|could|would|will) you|kannst du) /i.test(text.trim())) return null;
  const clauses = input.split(/, ?(?:(?:and|und) )?|[.;] | (?:and|und|plus|&|\+) /);
  if (clauses.length < 2 || clauses.length > 4 || clauses.includes('')) return null;
  const counts = { pickups: 0, enemies: 0 };
  const tools = new Set(), plan = { reply: 'Local preview', commands: [], groups: [] };
  try {
    for (const raw of clauses) {
      const clause = raw.replace(/^(?:also|auch) /, '');
      if (requiresWalkBuild(clause)) return null;
      const result = command(clause, counts);
      if (result) {
        const [tool, value] = result;
        if (tool !== 'game' && tools.has(tool)) return null;
        tools.add(tool);
        plan.commands.push(value);
      } else {
        const match = queryLibrary(clause, LIBRARY, { bare: true });
        if (!match || match.missing.length || match.groups.length !== 1) return null;
        // A trailing location in a list can modify the entire list.
        if (match.groups[0].placement !== 'auto' && !add.test(foldScenery(clause)) &&
            (tools.has('game') || tools.has('library') || tools.has('flag') || tools.has('pad'))) return null;
        tools.add('library');
        plan.groups.push(match.groups[0]);
      }
    }
  } catch { return null; }
  if (tools.size < 2 || counts.pickups > 5 || counts.enemies > 4) return null;
  return validChatPlan(plan) ? plan : null;
}
