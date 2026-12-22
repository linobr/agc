// A web brief is untrusted prose. Only the editor can resolve object references,
// validate an action, check a route or commit a preview.
import { matchBuild } from './build-combination.js';
import { parseBuildRequest, requiresWalkBuild } from './build-intent.mjs';
import { combinedChatPlan } from './chat-combination.js';
import { queryLibrary } from './library-query.js';
import { LIBRARY } from './asset-catalog.mjs';

const restricted = /\b(?:never|not|without|no|except|unless|only if|instead|or|don't|don’t|nicht|ohne|kein\w*|ausser|außer|statt|oder|nur wenn|falls)\b/i;
const removal = /\b(?:delete|clear|erase|remove|reset|wipe|entfern\w*|lösch\w*|zurücksetzen)\b/i;
const island = /\b(?:islands?|isle|insel[n]?)\b/i;
const platform = /\b(?:platform|plattform)\b/i;
const bridge = /\b(?:\w*bridge|\w*br(?:ü|ue)cke)\b/i;
const portal = /\bportals?\b/i;

export function needsCrossing(text, sceneName) {
  return requiresWalkBuild(text, sceneName) ||
    (portal.test(text) && (island.test(text) || platform.test(text)) && bridge.test(text));
}

export function acceptsBrief(text, hint) {
  // A model cannot grant itself destructive tools, erase an exclusion or
  // replace a requested physical crossing with disconnected decorations.
  if (!hint || removal.test(hint) || restricted.test(text) || restricted.test(hint)) return false;
  if (needsCrossing(text)) {
    for (const noun of [island, platform, portal, bridge])
      if (noun.test(text) && !noun.test(hint)) return false;
  }
  return true;
}

// The provider can write an independent portal sentence. Bind it only to
// one explicit bridge and destination, then check the entire combination.
export function joinRoute(text, sceneName) {
  const parts = text.split(/[.!]\s+/);
  const portalClause = /^(?:add|place|build) (?:a |one |1 )?(?:blue )?portal[.!]?$/i;
  if (parts.length < 2 || !parts.some(p => portalClause.test(p)) ||
      parts.filter(p => portal.test(p)).length !== 1) return text;
  const spans = parts.filter(p => bridge.test(p) && (island.test(p) || platform.test(p)));
  if (spans.length !== 1) return text;
  const joined = parts.filter(p => !portalClause.test(p))
    .map(p => p === spans[0] ? p.replace(/[.!]$/, '') + ', a portal' : p).join('. ');
  return matchBuild(joined, sceneName)?.intent.portal ? joined : text;
}

// Prefer precise counts, placements and companions in a fully understood
// edit over contradictory model output. Unknown vocabulary still goes to AI.
export function knownAdditions(text) {
  try {
    const batch = combinedChatPlan(text);
    if (batch) return !batch.models?.missing.length;
    const models = queryLibrary(text, LIBRARY);
    return !!models?.groups.length && !models.missing.length;
  } catch { return false; }
}

// Keep complete sentences together, e.g. a bridge with its destination and
// its landing props. Recover other independent additions if one tool is
// unavailable. Never split conditions, alternatives, counts or locations.
export function partialEdit(text, sceneName) {
  if (restricted.test(text) || removal.test(text) ||
      /\b(?:if|when|after|before|until|must|unless|wenn|sobald|bis|bevor|erst|danach|muss)\b/i.test(text)) return;
  const parts = text.trim().split(/[.!;]\s+|\n+|(?:,?\s+(?:and|und)\s+)(?=(?:add|place|put|plant|build|create|make|animate|play|baue|füge|platziere|setze|pflanze|mach|animiere)\b)/i).filter(Boolean);
  if (parts.length < 2 || parts.length > 32) return;
  const routes = [], additions = [];
  for (const part of parts) {
    if (part.length > 400) continue;
    if (parseBuildRequest(part, sceneName) || matchBuild(part, sceneName)) routes.push(part);
    else if (/^(?:add|place|put|plant|füge|platziere|setze|pflanze)\s/i.test(part) ||
      /^(?:make it |switch to |mach[e]? es )?(?:night|daylight|nacht|tag)[.!]?$/i.test(part))
      additions.push(part);
  }
  if (routes.length > 1 || (!routes.length && needsCrossing(text, sceneName))) return;
  let kept = routes[0] || '';
  for (const clause of additions) {
    const trial = kept ? kept.replace(/[.!;]$/, '') + '. ' + clause : clause;
    if (trial.length > 400) continue;
    const merged = routes.length ? matchBuild(trial, sceneName) : knownAdditions(trial) || combinedChatPlan(trial);
    if (!kept || merged) kept = trial;
  }
  if (!kept || kept === text || portal.test(text) && !portal.test(kept)) return;
  return kept;
}
