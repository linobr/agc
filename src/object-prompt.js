import { relativeRequest } from './scenery-reference.js';
import { launchRequest } from './launchpad.js';
import { normalizeRequest } from './prompt-language.js';
import { sceneryHelp } from './prompt-plan.mjs';
import { sceneryRequest, verifySceneryIntent } from './scenery-intent.js';

// A small offline design uses the same bounded shapes and validation as a
// generated object. Leave briefs with extra details to the design service.
function lighthouse(request) {
  const red = '#dc382f', ivory = '#fff6e1', navy = '#153743';
  const part = (y, width, height, color, shape = 'cylinder', z = 0, depth = width) =>
    ({ shape, color, x: 0, y, z, width, height, depth });
  const parts = [
    part(.07, .78, .14, navy),
    part(.36, .66, .44, ivory), part(.71, .62, .26, red),
    part(.99, .58, .30, ivory), part(1.27, .54, .26, red), part(1.53, .50, .26, ivory),
    part(1.71, .77, .10, navy), part(1.92, .43, .32, '#ffcd49'),
    part(2.11, .57, .06, navy), part(2.29, .68, .30, red, 'cone'), part(2.45, .09, .16, navy),
    part(.31, .17, .34, navy, 'box', .32, .04),
    part(.99, .12, .17, navy, 'box', .28, .04),
  ];
  return verifySceneryIntent(request, {
    groups: [{ kind: 'custom', count: 1, placement: 'auto', scale: 1, color: null, parts }],
  });
}

// A launch is a local game operation. Only a separately validated design
// can be sent to the object planner, after the usual explicit confirmation.
export function objectRequest(text, explicit) {
  const launch = launchRequest(text);
  if (launch && !launch.design) return { launch, expected: [], plan: { groups: [] } };
  const original = launch?.design || text;
  const { design, relative } = relativeRequest(original) || { design: original };
  let request;
  try {
    request = sceneryRequest(design, explicit, { catalog: true });
  } catch (error) {
    if (error.message !== sceneryHelp) throw error;
    throw new Error('AGC could not separate the objects from the other instructions. Nothing was sent. Describe one design with its details, or try the actions separately.');
  }
  if (!request) {
    if (!launch) return null;
    throw new Error('Combine a jump pad with scenery, or request other game edits separately.');
  }
  if (relative && request.expected.some(group => group.placement))
    throw new Error('Choose one location for these objects. You can add more in a second preview.');
  const localTower = /^(?:(?:build|make|add|create|place|put) (?:a |one )?lighthouse|(?:baue?|erstelle?|f[uü]ge?|fuege?|setze?) (?:einen? )?leuchtturm(?: ein| hinzu)?)$/.test(normalizeRequest(design));
  return { ...request, ...(relative && { relative }), launch, design, localTower: localTower && !request.plan,
    plan: request.plan ?? (localTower ? lighthouse(request) : null) };
}
