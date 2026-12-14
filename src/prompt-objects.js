import { normalizeRequest } from './prompt-language.js';
import { objectRequest } from './object-prompt.js';
import { launchRequest } from './launchpad.js';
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
export function chatIntent(text) {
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
