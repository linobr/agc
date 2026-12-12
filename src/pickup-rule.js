import { GAME_LIMITS, validateGameplay } from './gameplay.js';

const shapes = new Map([
  ['star', 'star'], ['stern', 'star'], ['sterns', 'star'], ['coin', 'coin'], ['münze', 'coin'],
  ['chest', 'chest'], ['treasure chest', 'chest'], ['schatztruhe', 'chest'],
  ['gem', 'gem'], ['crystal', 'gem'], ['kristall', 'gem'], ['kristalls', 'gem'],
]);
const roles = new Map([
  ['guard', 'guard'], ['wache', 'guard'], ['patrol', 'patrol'], ['patrouille', 'patrol'],
  ['chaser', 'chase'], ['verfolger', 'chase'], ['enemy', 'any'], ['gegner', 'any'],
]);
const help = 'Try “When I collect the star, disable the guard”. Use Gameplay for other rules.';
const numbers = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
const german = ['erst', 'zweit', 'dritt', 'viert', 'fünft', 'sechst', 'siebt', 'acht'];

// Resolve references against the current game, never against model-generated IDs.
function resolve(reference, names, objects, kind) {
  const name = reference.replace(/^(?:the|den|die|das|des|der)\s+/, '');
  const [word, ...rest] = name.split(' ');
  const index = Math.max(numbers.indexOf(word), german.indexOf(word.replace(/e[nmrs]?$/, '')));
  const label = names.get(index < 0 ? name : rest.join(' '));
  if (!label) throw new Error(help);
  const matches = objects.filter(o => o.type === kind &&
    (label === 'any' || label === (kind === 'enemy' ? o.behavior : o.shape ?? 'gem')));
  if (index < 0 && matches.length > 1)
    throw new Error('Several matches. Specify which one, like “the first star” or “the second guard”.');
  const object = matches[Math.max(0, index)];
  if (!object) throw new Error('No matching ' + kind + '. Check the items in Gameplay.');
  return object;
}

// Catch conditions in either order before an object noun can trigger creation.
// Unsupported rules stay local and receive help rather than a replacement plan.
export const isRuleRequest = text => /\b(?:when|if|after|on collecting|wenn|sobald|beim (?:einsammeln|aufheben)|disable|enable|(?:de)?activate|(?:de)?aktivier\w*)\b/i.test(text);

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
  let input = text.trim().toLowerCase().normalize('NFC').replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
    .replace(/^(?:please|bitte) /, '').replace(/ (?:please|bitte)$/, '');
  const reversed = input.match(/^((?:disable|deactivate|enable|activate|deaktiviere|aktiviere) [^,]+?),? ((?:if|when|after|on collecting|wenn|sobald|beim) .+)$/);
  if (reversed) input = reversed[2] + ', ' + reversed[1];
  const parts = input.match(/^(?:(?:when|if|after) i (?:collect|pick up)|on collecting|after (?:collecting|picking up)) ([^,]+?),? (disable|deactivate|enable|activate) (.+)$/)
    ?? input.match(/^(?:wenn|sobald) ich ([^,]+?) (?:einsammle|einsammele|sammle|aufhebe),? (deaktiviere|aktiviere) (.+)$/)
    ?? input.match(/^beim (?:einsammeln|aufheben) ([^,]+?),? (deaktiviere|aktiviere) (.+)$/);
  if (!parts) throw new Error(help);
  const objects = structuredClone(definitions);
  const item = resolve(parts[1], shapes, objects, 'collectible');
  const enemy = resolve(parts[3], roles, objects, 'enemy');
  const activate = /^(?:enable|activate|aktiviere)$/.test(parts[2]);
  const problem = ruleProblem(item, enemy, activate);
  if (problem) throw new Error(problem);
  item.rules.push({ event: 'collected', action: { type: activate ? 'activate' : 'deactivate', targetId: enemy.id } });
  validateGameplay(objects);
  return {
    definitions: objects, route, replace: false,
    summary: 'Collect “' + item.name + '” to ' + (activate ? 'enable' : 'disable') + ' “' + enemy.name + '”.',
  };
}
