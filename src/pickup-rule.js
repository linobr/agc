import { GAME_LIMITS, validateGameplay } from './gameplay.js';
import { matchesEnemyNumber, ordinal } from './prompt-intent.js';
import { normalizeRequest } from './prompt-language.js';

const pickupShape = o => o.scanCopy ? 'scan item' : o.shape ?? 'gem';
const shapes = new Map([
  ['scan item', 'scan item'], ['scanned item', 'scan item'], ['scan copy', 'scan item'], ['scanobjekt', 'scan item'],
  ['star', 'star'], ['stern', 'star'], ['sterns', 'star'], ['coin', 'coin'], ['münze', 'coin'],
  ['chest', 'chest'], ['treasure chest', 'chest'], ['schatztruhe', 'chest'],
  ['gem', 'gem'], ['gold gem', 'gem'], ['crystal', 'gem'], ['diamond', 'gem'], ['kristall', 'gem'], ['kristalls', 'gem'],
]);
const roles = new Map([
  ['guard', 'guard'], ['wache', 'guard'], ['patrol', 'patrol'], ['patrouille', 'patrol'],
  ['chaser', 'chase'], ['verfolger', 'chase'], ['enemy', 'any'], ['gegner', 'any'],
  ['stationary enemy', 'guard'], ['sentry', 'guard'], ['patrolling enemy', 'patrol'],
  ['chasing enemy', 'chase'], ['pursuer', 'chase'],
]);
const help = 'Try “When I collect the star, disable the guard”. Use Gameplay for other rules.';

// Resolve references against the current game, never against model-generated IDs.
function resolve(reference, names, objects, kind) {
  const name = reference.replace(/^(?:the|a|an|den|die|das|des|der)\s+/, '');
  const [word, ...rest] = name.split(' ');
  const number = kind === 'enemy' && name.match(/^(?:enemy|gegner) #?([1-9]\d*)$/)?.[1];
  const index = ordinal(word);
  const label = number ? 'any' : names.get(index ? rest.join(' ') : name);
  // A generated "Gold gem" keeps its name when "Gold gem 2" is added.
  // Prefer a unique displayed name within the requested shape. Ordinals
  // always use list order, and quoted names bypass the shape lookup.
  if (!label || kind === 'collectible' && !index) {
    const literal = name.replace(/^["“](.+)["”]$/, '$1').replace(/ #(?=\d)/, ' ');
    const named = objects.filter(o => o.type === kind &&
      o.name.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ #(?=\d)/, ' ') === literal);
    if (named.length > 1) throw new Error('Several matches. Give each object a unique name in Gameplay.');
    if (named.length === 1) {
      if (!label || pickupShape(named[0]) === label) return named[0];
      throw new Error('Several matches. Put the exact name in quotes or say “the first ' + label + '” to choose by shape.');
    }
    if (!label) throw new Error(help);
  }
  const matches = number ? objects.filter(o => matchesEnemyNumber(o, number)) : objects.filter(o => o.type === kind &&
    (label === 'any' || label === (kind === 'enemy' ? o.behavior : pickupShape(o))));
  if (!index && matches.length > 1) {
    if (number) throw new Error('Several matches. Give each enemy a unique number in Gameplay.');
    const noun = label === 'any' ? 'enemy' : label === 'chase' ? 'chaser' : label;
    throw new Error('Several matches. Put the exact name in quotes or say “the first ' + noun + '”.');
  }
  const object = matches[(index || 1) - 1];
  if (!object) throw new Error('No matching ' + kind + '. Check the items in Gameplay.');
  return object;
}

export const resolvePickup = (reference, objects) => resolve(reference, shapes, objects, 'collectible');

// Catch conditions in either order before an object noun can trigger creation.
// Unsupported rules stay local and receive help rather than a replacement plan.
export const hasPickupCondition = input => /\b(?:when|whenever|once|as soon as|if|after|on (?:collecting|picking up|grabbing)|wenn|sobald|beim (?:einsammeln|aufheben))\b/.test(input);
export function isRuleRequest(text) {
  const input = normalizeRequest(text);
  return hasPickupCondition(input) || /\b(?:disable|enable|(?:de)?activate|(?:de)?aktivier\w*)\b/.test(input);
}

export function parseRule(text) {
  let input = normalizeRequest(text);
  const reversed = input.match(/^([^,]+?),? ((?:if|when|whenever|once|as soon as|after|on collecting|on picking up|on grabbing|wenn|sobald|beim) .+)$/);
  if (reversed) input = reversed[2] + ', ' + reversed[1];
  const german = input.match(/^(?:wenn|sobald) ich ([^,]+?) (?:einsammle|einsammele|sammle|aufhebe),? (deaktiviere|aktiviere) (.+)$/)
    ?? input.match(/^beim (?:einsammeln|aufheben) ([^,]+?),? (deaktiviere|aktiviere) (.+)$/);
  if (german) return { pickup: german[1], target: german[3], activate: german[2] === 'aktiviere' };

  // Match the entire condition and action. Resolve both references exactly so
  // that a qualifier, negation or extra action cannot silently change scope.
  const event = input.match(/^(?:when|whenever|once|as soon as|if|after) (.+)$/)?.[1];
  const active = event?.match(/^(?:(?:i|you) (?:collect|pick up|grab)|the player (?:collects|picks up|grabs)) (.+)$/)
    ?? input.match(/^(?:on|after) (?:collecting|picking up|grabbing) (.+)$/);
  const parts = active
    ? active[1].match(/^([^,]+?)(?:, | (?=(?:then|please|disable|enable|deactivate|activate|turn|make) ))(.+)$/)
    : event?.match(/^([^,]+?) is (?:collected|picked up|grabbed),? (.+)$/);
  if (!parts) throw new Error(help);
  const [, pickup, action] = parts;
  const command = action.replace(/^(?:then )?(?:please )?/, '');
  const direct = command.match(/^(disable|deactivate|turn off|enable|activate|turn on) (.+)$/);
  if (direct) return { pickup, target: direct[2], activate: ['enable', 'activate', 'turn on'].includes(direct[1]) };
  const change = command.match(/^turn (.+) (on|off)$/)
    ?? command.match(/^make (.+) (appear|disappear)$/)
    ?? command.match(/^(.+) should (appear|disappear)$/)
    ?? command.match(/^(.+) (appear|disappear)s$/);
  if (!change) throw new Error(help);
  return { pickup, target: change[1], activate: ['on', 'appear'].includes(change[2]) };
}

function ruleProblem(item, enemy, activate) {
  if (!item.enabled) return 'Enable the collectible in Gameplay first.';
  if (item.rules.some(rule => rule.action.targetId === enemy.id || rule.action.type === 'finishGame'))
    return 'This collectible already controls that enemy or ends the game. Check its rules in Gameplay.';
  if (enemy.enabled === activate)
    return 'The enemy already starts ' + (activate ? 'enabled' : 'disabled') + '. Change its initial state in Gameplay.';
  if (item.rules.length >= GAME_LIMITS.rules) return 'This collectible has no free rule slots.';
}

export function canUseStarSwitch(definitions) {
  const stars = definitions.filter(o => o.shape === 'star');
  const guards = definitions.filter(o => o.behavior === 'guard');
  return stars.length === 1 && guards.length === 1 && !ruleProblem(stars[0], guards[0], false);
}

export function pickupRule(text, { definitions, route }) {
  const { pickup, target, activate } = parseRule(text);
  const objects = structuredClone(definitions);
  const item = resolvePickup(pickup, objects);
  const enemy = resolve(target, roles, objects, 'enemy');
  const problem = ruleProblem(item, enemy, activate);
  if (problem) throw new Error(problem);
  item.rules.push({ event: 'collected', action: { type: activate ? 'activate' : 'deactivate', targetId: enemy.id } });
  validateGameplay(objects);
  return {
    definitions: objects, route, replace: false,
    summary: 'Collect “' + item.name + '” to ' + (activate ? 'enable' : 'disable') + ' “' + enemy.name + '”.',
  };
}
