import { normalizeRequest } from './prompt-language.js';
import { objectRequest } from './object-prompt.js';
import { launchRequest } from './launchpad.js';
import { placeScenery } from './scenery.js';
import { verifySceneryIntent } from './scenery-intent.js';
import { relativeRequest, resolveScenery, sceneryName } from './scenery-reference.js';
import { propCommand } from './prop-actions.js';

// Split only a complete, supported role for a single new decoration. The
// geometry still goes through the normal intent, size and placement checks.
export function newObjectRole(text) {
  const words = normalizeRequest(text);
  if (!/^(?:place|add|build|put|create|füge?|fuege?|platziere?|baue?|erstelle?) /.test(words)) return null;
  const split = words.match(/^(.+?) (?:and|und) ((?:make|turn|set|use|mach(?:e)?|nutz(?:e)?) .+)$/);
  const as = words.match(/^(.+?) (?:as|als) (.+?)(?: ein| hinzu)?$/);
  const role = split ? propCommand(split[2]) : as ? propCommand('make it ' + as[2]) : null;
  return role && !role.name && role.type !== 'none' ? { design: (split || as)[1], type: role.type } : null;
}

export function resolveAnchor(relative, state, chosenId) {
  if (!relative) return;
  const target = resolveScenery(relative, state.scenery, chosenId);
  return { ...relative, selectedId: target.id, label: sceneryName(target, state.scenery.indexOf(target)) };
}

// Inspect the *current* message even if the user attached a previous exchange.
// Only known clauses are binding. Free-form descriptions can go beyond the
// local grammar. Never assume that a missing design erases a jump request.
export function chatIntent(text, affirmed) {
  if (affirmed) {
    const previous = chatIntent(affirmed);
    if (previous.request?.plan && previous.request.expected.length) return previous;
  }
  let request, launch;
  try { request = objectRequest(text, false); } catch { /* Mixed descriptions are allowed in chat. */ }
  try { launch = request?.launch || launchRequest(text); } catch { /* Unrecognized phrasing. */ }
  const relative = request?.relative || relativeRequest(launch?.design || text)?.relative;
  return { request, launch, relative };
}

export function checkChatObjects({ request, launch, relative }, plan) {
  if (!plan.groups.length && !plan.commands.length) return; // A question or clarification.
  if (launch) {
    const jump = plan.commands.map(launchRequest).find(Boolean);
    if (!jump || launch.surface !== jump.surface || !!launch.spinner !== !!jump.spinner)
      throw new Error('The reply missed your jump spot. Nothing changed. Try this prompt in Edit game.');
  }
  if (request?.expected.length) verifySceneryIntent(request, { groups: plan.groups });
  if (relative && (!plan.groups.length || plan.groups.some(g => g.placement !== 'auto')))
    throw new Error('The reply missed your chosen location. Nothing changed. Try placing the object in Objects.');
}

// Plain rivers and bridges have portable designs. Use them in chat only
// after checking the provider's plan against the original request.
export function placeRequested(groups, state, relative, request) {
  if (!request?.localRiver && !request?.localBridge) return { groups, additions: placeScenery(groups, state, relative) };
  if (groups !== request.plan.groups) verifySceneryIntent(request, { groups });
  const local = request.plan.groups;
  try {
    return { groups: local, additions: placeScenery(local, state, relative) };
  } catch (error) {
    if (!error.message.startsWith('No clear space')) throw error;
  }
  // Small scans can have very little supported ground. Resize only
  // unspecified sizes. Give each item its own bounded placement pass,
  // checking preceding placements without committing a partial change.
  const compact = local.map((g, i) => request.expected[i].scale == null ? { ...g, scale: .5 } : g);
  const additions = [];
  for (const group of compact) {
    for (let i = 0; i < group.count; i++) {
      const draft = { ...state, scenery: [...state.scenery, ...additions] };
      // When a dense scan exhausts the automatic search, each half
      // still gets a bounded chance. Never override a chosen location.
      const sides = !relative && group.placement === 'auto' ? ['auto', 'left', 'right'] : [group.placement];
      for (const placement of sides) {
        try {
          additions.push(...placeScenery([{ ...group, count: 1, placement }], draft, relative));
          break;
        } catch (error) {
          if (placement === sides.at(-1) || !error.message.startsWith('No clear space')) throw error;
        }
      }
    }
  }
  return { groups: compact, additions };
}
