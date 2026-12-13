// Normalize the command, not the text shown to the user or sent on request.
// Strip only complete, leading forms of address, never words within an edit.
export function normalizeRequest(text) {
  return text.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '').replace(/,? (?:please|bitte)$/, '')
    .replace(/^(?:please|bitte),? /, '')
    .replace(/^(?:(?:can|could|would|will) you|kannst du) /, '')
    .replace(/^(?:(?:i(?:['’]?d| would) like|i want)(?: you to| to)?|ich m(?:ö|oe?)chte|ich h[äa]tte gern) /, '')
    .replace(/^(?:please|bitte),? /, '');
}

// Keep "add to this game" distinct from "turn this scan into a game".
// Avoid stripping arbitrary locations or instructions from the end of a request.
export function normalizeGameRequest(text) {
  const input = text.replace(/\s*&\s*/g, ' and ')
    .replace(/^(?:turn|transform|convert|make) (?:this|my|the) (?:3d )?(?:scan|map|scene|model|level) into /, 'create ')
    .replace(/^(?:add|spawn|put|place|include) (.+?) (?:to|in|on|into) (?:this|my|the) (?:existing )?(?:game|map|scene|level|scan)$/, 'add $1')
    .replace(/^(?:spawn|put|include) /, 'add ')
    .replace(/^(?:generate|set up) /, 'create ');
  return input.replace(/^((?:(?:create|build|make|design|give) (?:me )?)?a )(\d+|one|two|three|four|five)-(gem|coin|star|crystal) (?:treasure hunt|game)(?: with (.+))?$/,
    (_, prefix, quantity, item, other) => prefix + 'game with ' + quantity + ' ' + item + (other ? ' and ' + other : ''));
}

// A collection objective is directional. Swapping "collect" and "avoid" must
// never turn an obstacle into a pickup, even if a provider suggests doing so.
export function collectionObjective(text) {
  const objective = text.match(/^(.+?) (?:where|in which) (?:i|you|players|the player) (?:(?:have|has|need|needs) to |must |can )?(?:collects?|picks? up|gathers?) (.+)$/);
  if (!objective) return null;
  const goals = objective[2].replace(/(?:,? (?:and|then|and then) |, )(?:returns?|go(?:es)? back|get(?:s)? back) to (?:the )?(?:start|starting point|spawn)(?: to win)?$/, '');
  const [pickups, enemies, extra] = goals.split(/,? (?:and (?:avoid|dodge)s?|while (?:avoiding|dodging)) /);
  if (extra !== undefined) throw new Error('List the enemies together, like “avoid a guard and two chasers”.');
  return { title: objective[1], pickups, enemies };
}
