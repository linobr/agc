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

export const isRuleRequest = text => /^(?:when|if|on collecting|wenn|sobald|beim einsammeln)\b/i.test(text);

export function pickupRule(text, { definitions, route }) {
  const input = text.toLowerCase().normalize('NFC').replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const parts = input.match(/^(?:(?:when|if) i (?:collect|pick up)|on collecting) ([^,]+?),? (disable|deactivate|enable|activate) (.+)$/)
    ?? input.match(/^(?:wenn|sobald) ich ([^,]+?) (?:einsammle|einsammele|sammle|aufhebe),? (deaktiviere|aktiviere) (.+)$/)
    ?? input.match(/^beim einsammeln ([^,]+?),? (deaktiviere|aktiviere) (.+)$/);
  if (!parts) throw new Error(help);
  const objects = structuredClone(definitions);
  const item = resolve(parts[1], shapes, objects, 'collectible');
  const enemy = resolve(parts[3], roles, objects, 'enemy');
  const activate = /^(?:enable|activate|aktiviere)$/.test(parts[2]);
  if (!item.enabled) throw new Error('Enable the collectible in Gameplay first.');
  if (item.rules.some(rule => rule.action.targetId === enemy.id || rule.action.type === 'finishGame'))
    throw new Error('This collectible already controls that enemy or ends the game. Check its rules in Gameplay.');
  if (enemy.enabled === activate)
    throw new Error('The enemy already starts ' + (activate ? 'enabled' : 'disabled') + '. Change its initial state in Gameplay.');
  if (item.rules.length >= GAME_LIMITS.rules) throw new Error('This collectible has no free rule slots.');
  item.rules.push({ event: 'collected', action: { type: activate ? 'activate' : 'deactivate', targetId: enemy.id } });
  validateGameplay(objects);
  return {
    definitions: objects, route, replace: false,
    summary: 'Collect “' + item.name + '” to ' + (activate ? 'enable' : 'disable') + ' “' + enemy.name + '”.',
  };
}
