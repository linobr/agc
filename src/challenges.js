import { sceneryHitsObject } from './scenery-clearance.js';
import { MathUtils, Vector3 } from 'three';
import { GAME_LIMITS, validateGameplay } from './gameplay.js';
import { availableName } from './prompt-intent.js';
import { normalizeRequest, normalizeGameRequest } from './prompt-language.js';
import { hasPickupCondition, resolvePickup } from './pickup-rule.js';
import { validTimeLimit } from './project.js';
import { createStarterGame } from './starter-game.js';

// These are entirely local edits. Match the whole request so a negation or
// a second instruction cannot silently turn into a different game.
export function challengeRequest(text) {
  const input = normalizeGameRequest(normalizeRequest(text));
  const checkpoint = input.match(/^(?:add|place|create|set)(?: a| one| another)? checkpoint(?: at (.+))?$/);
  if (checkpoint) return { checkpoint: true, reference: checkpoint[1] };
  if (/^(?:remove|disable|turn off) (?:the )?(?:timer|time limit|time trial)$|^(?:switch to |use )?classic(?: mode)?$/.test(input))
    return { timeLimit: 0 };
  const race = input.replace(/^(?:(?:turn|make|convert|transform) (?:this game|my game|this|it)(?: into)?|create|build|make|start|add|switch to|use|set up) /, '')
    .replace(/^(?:a|an) /, '');
  const prefix = race.match(/^(\d+)[ -]?(seconds?|secs?|s|minutes?|mins?) (?:timed )?(?:race|time trial|timer|countdown)$/);
  const suffix = race.match(/^(?:timed race|time trial|race|(?:set |change )?(?:the )?(?:time limit|timer|countdown)) (?:to |for |of )?(\d+) ?(seconds?|secs?|s|minutes?|mins?)$/);
  const duration = prefix || suffix;
  if (duration) {
    const seconds = Number(duration[1]) * (duration[2].startsWith('m') ? 60 : 1);
    if (!validTimeLimit(seconds)) throw new Error('Choose a time limit between 10 and 600 whole seconds.');
    return { timeLimit: seconds };
  }
  if (/^(?:timed race|time trial)$/.test(race)) return { timeLimit: 60 };
  // Keep complete timer commands above. In a pickup condition, words like
  // "Race Medal" and "Checkpoint Token" may be names from Gameplay.
  if (hasPickupCondition(input)) return null;
  if (/\bcheckpoints?\b/.test(input))
    throw new Error('Try “Add a checkpoint” or “Add a checkpoint at Star 2”. Move the flag in Gameplay to place it elsewhere.');
  if (/\b(?:timer|time limit|countdown|time trial|timed race|race)\b/.test(input))
    throw new Error('Try “Make it a 45-second race” or “Remove the timer”. Make other changes separately.');
  return null;
}

function floorAt(point, walk) {
  const hit = walk.support(point, .4, .65);
  if (!hit) return null;
  point.y = hit.height + .3 * (1 / hit.triangle.walkNormal.y - 1) + .04;
  return walk.validateSpawn(point).valid ? point : null;
}

// Prefer the midpoint of a guided route. For hand-built scenes try the
// approach to a pickup, then the pickup itself. Never infer landmarks.
function checkpointSite({ walk, definitions, route, scenery = [] }, reference) {
  if (!walk?.spawn) throw new Error('Check the walkable floor and the start position before placing a checkpoint.');
  const available = point => point && !scenery.some(item => sceneryHitsObject(item, {
    position: [point.x, point.y + .8, point.z], size: [1, 1.6, 1],
  })) && definitions.every(o => {
    if (o.type !== 'checkpoint' && o.type !== 'enemy' && o.type !== 'launchpad') return true;
    return Math.abs(point.x - o.position[0]) > o.size[0] / 2 + .8 ||
      Math.abs(point.z - o.position[2]) > o.size[2] / 2 + .8;
  });
  if (reference) {
    let pickup;
    try { pickup = resolvePickup(reference, definitions); }
    catch (error) {
      if (error.message.startsWith('Several matches')) throw error;
      throw new Error('Use a collectible name from Gameplay, like “Add a checkpoint at Star 2”. To mark a landmark, add a checkpoint and move the flag in Gameplay.');
    }
    const point = new Vector3().fromArray(pickup.position);
    point.y -= .7;
    if (available(point) && floorAt(point, walk)) return { point, at: pickup.name };
    throw new Error('No safe space at that collectible. Check the floor, enemies and nearby flags.');
  }
  const path = route?.length ? route.slice(0, (route.length + 1) / 2).map(p => new Vector3().fromArray(p))
    : [walk.spawn, ...definitions.filter(o => o.type === 'collectible' && o.enabled).map(o => {
      const p = new Vector3().fromArray(o.position);
      p.y -= .7;
      return p;
    })];
  if (path.length === 1) {
    const starter = createStarterGame(walk, 1, null, scenery);
    if (starter) path.push(new Vector3().fromArray(starter.route[1]));
  }
  const candidates = [];
  for (let i = 1; i < path.length; i++) {
    for (const fraction of [.5, .75, 1, .25]) {
      const point = path[i - 1].clone().lerp(path[i], fraction);
      if (Math.hypot(point.x - walk.spawn.x, point.z - walk.spawn.z) < 1.05 || !available(point)) continue;
      candidates.push({ point, rank: Math.abs(i - 1 + fraction - (path.length - 1) / 2) });
    }
  }
  for (const { point } of candidates.sort((a,b) => a.rank - b.rank).slice(0, 32)) {
    if (floorAt(point, walk)) return { point };
  }
  throw new Error('No safe space for a flag. Try another collectible or move an existing checkpoint in Gameplay.');
}

export function createCheckpoint(state, reference) {
  if (state.definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
  const { point, at } = checkpointSite(state, reference);
  const number = state.definitions.filter(o => o.type === 'checkpoint').length + 1;
  const object = {
    id: MathUtils.generateUUID(), type: 'checkpoint', name: availableName(state.definitions, 'Checkpoint', number),
    position: [point.x, point.y + .8, point.z], size: [1, 1.6, 1], enabled: true, rules: [],
  };
  return { object, at };
}

export function challengePreview(command, state) {
  let { definitions, route, starter } = state;
  const fresh = definitions.every(o => o.type === 'launchpad');
  if (fresh && command.timeLimit === 0) {
    if (!state.timeLimit) throw new Error('There is no timed game yet.');
    return { definitions, route, timeLimit: 0, summary: 'Remove the timer and return to Classic mode.' };
  }
  if (fresh) {
    const game = createStarterGame(state.walk, 1, null, state.scenery, definitions);
    if (!game) throw new Error('No safe round trip. Move the start or choose a larger walkable area.');
    ({ definitions, route } = game);
    definitions.push(...state.definitions);
  }
  let summary = fresh ? 'Create a gem and a return goal. ' : '';
  if (command.checkpoint) {
    const { object, at } = createCheckpoint({ walk: state.walk, definitions, route, scenery: state.scenery }, command.reference);
    definitions = [...definitions, object];
    validateGameplay(definitions);
    summary += 'Add “' + object.name + '”' + (at ? ' at “' + at + '”' : '') + '. Step on the flag to save your return point.';
    return { definitions, route, summary };
  }
  const { timeLimit } = command;
  if (timeLimit === state.timeLimit && !fresh)
    throw new Error(timeLimit ? 'The timer is already set to ' + timeLimit + ' seconds.' : 'Classic mode is already active.');
  summary += timeLimit ? 'Finish in ' + timeLimit + ' seconds. Save this as the default play mode.' : 'Remove the timer and return to Classic mode.';
  return { definitions, route, starter, timeLimit, summary };
}
