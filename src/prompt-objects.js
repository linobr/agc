import { normalizeRequest } from './prompt-language.js';
import { objectRequest } from './object-prompt.js';
import { launchRequest } from './launchpad.js';
import { placeScenery, scenerySize } from './scenery.js';
import { buildSceneryPlan, verifySceneryIntent } from './scenery-intent.js';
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
export function chatIntent(text, brief, details = []) {
  if (brief) {
    const previous = chatIntent(brief);
    if (previous.request?.plan && previous.request.expected.length) {
      if (!details.length) return { ...previous, continued: true };
      const refined = refineDesign(previous.request, details);
      if (refined) return { ...previous, request: refined, continued: true };
    }
  }
  let request, launch;
  try { request = objectRequest(text, false); } catch { /* Mixed descriptions are allowed in chat. */ }
  try { launch = request?.launch || launchRequest(text); } catch { /* Unrecognized phrasing. */ }
  const relative = request?.relative || relativeRequest(launch?.design || text)?.relative;
  return { request, launch, relative };
}

// A style answer can name only part of a pending list. Match each item
// unambiguously and retain the other objects, locations and exact counts.
// Unrecognized details stay with the model. Never guess a missing target.
function refineDesign(original, details) {
  const expected = original.expected.map(group => ({ ...group }));
  for (const detail of details) {
    let update;
    try { update = objectRequest(detail, false); } catch { return; }
    if (!update?.plan || update.launch || update.relative || !update.expected.length) return;
    const seen = new Set();
    for (const change of update.expected) {
      const matches = expected.filter(group => group.kind === change.kind &&
        group.assetId === change.assetId && group.bridge === change.bridge && group.river === change.river);
      const [target] = matches;
      if (matches.length !== 1 || seen.has(target) || change.count !== target.count || change.placement) return;
      seen.add(target);
      if (change.scale != null) target.scale = change.scale;
      if (change.color) target.color = change.color;
    }
  }
  return { ...original, ...buildSceneryPlan(expected) };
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
  if (!request?.library && !request?.localRiver && !request?.localBridge) return { groups, additions: placeScenery(groups, state, relative) };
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
  try {
    return { groups: compact, additions: placeCompact(compact, state, relative) };
  } catch (error) {
    if (relative || !error.message.startsWith('No clear space')) throw error;
    // A row of trees may have used the last site wide enough for a
    // bridge. Reserve larger sites first on one final bounded pass.
    const order = compact.map((group, index) => ({ group, index, radius: scenerySize(group).radius }))
      .sort((a, b) => b.radius - a.radius);
    if (order.every((item, index) => item.index === index)) throw error;
    const placed = placeCompact(order.map(item => item.group), state, relative);
    const restored = [];
    for (const { group, index } of order) restored[index] = placed.splice(0, group.count);
    return { groups: compact, additions: restored.flat() };
  }
}

function placeCompact(groups, state, relative) {
  const additions = [];
  for (const group of groups) {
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
  return additions;
}
