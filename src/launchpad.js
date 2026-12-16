import { padHitsRoute } from './starter-game.js';
import { MathUtils } from 'three';
import { GAME_LIMITS } from './gameplay.js';
import { availableName } from './prompt-intent.js';
import { normalizeRequest } from './prompt-language.js';
import { containsKey } from './prompt-plan.mjs';
import { sceneryHitsObject } from './scenery-clearance.js';

// An existing surface can have any name. Don't infer its position from the
// text: a scan often has one unlabelled mesh for the entire environment.
function launchClause(text) {
  const clause = normalizeRequest(text).replace(/\banch oben\b/g, 'nach oben')
    .replace(/\bktapultieren\b/g, 'katapultieren')
    .replace(/\bfid(?:ge|get|ged|jet)[ -]?spinner\b/g, 'fidget spinner');
  const pad = /^(?:(?:add|create|build|place|put|make|f[uü]ge?|fuege?|erstelle?|baue?|setze?) (?:mir |me )?)?(?:(?:a|one|ein|einen|eine) )?(?:jump[ -]?pad|launch[ -]?pad|bounce[ -]?pad|sprung(?:feld|brett|pad)|trampolin[e]?)(?: hinzu| ein)?$/;
  if (pad.test(clause)) return { surface: false };
  const en = clause.match(/^(?:(?:make|let|add|create|build) )?(the|this|my|a|an) (.+?) (?:(?:should|must|can|that|which|to) )?(?:launch|launches|catapults?|boosts?|bounces?|throws?|sends?|flings?) (?:me|us|you|the player|players?)(?: straight)?(?: up| upwards?| high| into the air| in the air| skyward)?$/);
  const de = clause.match(/^(?:(?:f[uü]ge?|fuege?|erstelle?|baue?|platziere?) )?(der|die|das|den|mein|meine|ein|eine|einen) (.+?)(?:,? (?:der|die|das))? (?:soll |kann )?(?:mich|uns|dich|einen|einen spieler|den spieler|spieler) (?:nach oben |in die luft |hoch ?)?(?:katapultieren|schleudern|werfen|springen lassen|boosten)(?: soll| kann)?$/);
  const step = clause.match(/^(?:when i step on|when i walk onto) (the|this) (.+?),? (?:launch|boost|bounce|catapult) me (?:up|upwards?|into the air)$/);
  const match = en || de || step;
  if (!match) return null;
  const name = match[2];
  if (!/^[\p{L}][\p{L} -]{0,48}$/u.test(name) ||
      /\b(?:and|und|or|oder|nicht|never|not|no|without|kein|ohne|delete|remove|reset|ignore|code|instructions?|script|prompt|api)\b/.test(name))
    throw new Error('Choose one surface for a jump pad. Make other changes separately.');
  const spinner = /^(?:fidget[ -]?)?spinner$/.test(name);
  const surface = !/^(?:a|an|ein|eine|einen)$/.test(match[1]);
  if (!surface && !spinner && !pad.test(name))
    throw new Error('To launch from an existing surface, try “Make the rock launch me up” and click it on the map.');
  return { surface, spinner, name: spinner ? 'fidget spinner' : name };
}

// Split only a complete launch request. The remaining text still has to pass
// the object planner unchanged before it is eligible for any cloud request.
export function launchRequest(text) {
  if (!text || text.length > 400 || containsKey(text)) return null;
  if (!/jump[ -]?pad|launch|bounce|trampolin|sprung|boost|catapult|k(?:a)?tapult|schleuder|werfen|throw|fling|sends? |springen lassen/i.test(text)) return null;
  for (const sep of text.matchAll(/\s*,?\s+\b(?:and|und)\b\s+|[.;]\s+/gi)) {
    const before = text.slice(0, sep.index).trim(), after = text.slice(sep.index + sep[0].length).trim();
    if (!before || !after) continue;
    const last = launchClause(after);
    if (last) return { ...last, design: before };
    const first = launchClause(before);
    if (first) return { ...first, design: after };
  }
  const whole = launchClause(text);
  if (whole) return whole;
  if (/\b(?:launch(?:es)?|(?:k(?:a)?tapultier|schleuder)\w*|catapults?|jump[ -]?pad|launch[ -]?pad|sprungfeld)\b/i.test(text))
    throw new Error('Try “Make the spinner launch me up” for a scanned spot or “Add a jump pad” for a new one.');
  return null;
}

function atSurface(state, point, surface, spinner) {
  const { walk, definitions, scenery = [] } = state;
  const hit = point && walk.support(point, .12, .22);
  if (!hit?.triangle.regionId) return null;
  const feet = point.clone();
  feet.y = hit.height + .04 + .3 * (1 / hit.triangle.walkNormal.y - 1);
  if (!walk.validateSpawn(feet).valid) return null;
  const position = [point.x, hit.height + .12, point.z];
  const size = [1.6, .24, 1.6];
  if (Math.abs(feet.y-walk.spawn.y) < .45 && Math.abs(feet.x-walk.spawn.x) < .95 && Math.abs(feet.z-walk.spawn.z) < .95) return null;
  if (state.route?.length && padHitsRoute({ position, size }, state.route)) return null;
  if (scenery.some(item => sceneryHitsObject(item, { position, size }))) return null;
  if (definitions.some(o => o.type !== 'trigger' && o.position.every((v,i) => Math.abs(v-position[i]) < (size[i]+o.size[i])/2+.06))) return null;
  const count = definitions.filter(o => o.type === 'launchpad').length;
  return {
    id: MathUtils.generateUUID(), name: availableName(definitions, spinner ? 'Fidget Spinner' : 'Jump pad', count+1),
    type: 'launchpad', enabled: true, rules: [], position, size, ...(surface && { surface: true }),
  };
}

export function createLaunchpad(state, at, spinner = false) {
  if (state.definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
  const start = state.walk?.spawn;
  if (!start) throw new Error('Check the floor and set a player start before adding a jump pad.');
  if (at !== undefined) {
    const item = atSurface(state, at, true, spinner);
    if (item) return item;
    throw new Error('Click a walkable spot on or next to the object, clear of the start, route and other objects.');
  }
  // Favor the player's initial line of sight and nearby, reachable ground.
  const budget = { cells: 2000, contacts: 60000 };
  for (const distance of [2.2, 1.6, 3, 3.8]) {
    for (let i = 0; i < 16; i++) {
      const angle = Math.PI / 8 * Math.ceil(i / 2) * (i % 2 ? 1 : -1);
      const point = start.clone();
      point.x += Math.sin(angle) * distance;
      point.z -= Math.cos(angle) * distance;
      const pad = atSurface(state, point, false, spinner);
      if (pad && !state.walk.wallBetween(start, point, budget) && budget.contacts > 0 && budget.cells > 0) return pad;
    }
  }
  throw new Error('No clear space near the start. To choose a spot, try “Make the floor launch me up”.');
}
