// Keep the editor's free route and the checks on a model proposal in agreement.
// A connected destination is one operation. A list of two props is still a
// library request, and a bridge between existing banks must never add land.
const directions = {
  left: 'left', links: 'left', right: 'right', rechts: 'right',
  front: 'front', ahead: 'front', vorn: 'front', vorne: 'front',
  back: 'back', behind: 'back', hinten: 'back',
};
const polite = /^(?:(?:can|could|would|will) you|kannst du|koe?nntest du) /;
const add = /^(?:add|place|put|insert|build|make|create|generate|give|fue?ge?|setze?|platziere?|stelle?|lege?|baue?|erstelle?|mache?|gib) (?:me |mir )?(?:please |bitte )?(?:noch )?/;
const fold = value => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/\s+/g, ' ');

function words(text, sceneName) {
  if (typeof text !== 'string' || text.length > 400 || /[\p{Cc}\p{Cf}]/u.test(text)) return '';
  let s = fold(text).replace(/^(?:please|bitte),? /, '')
    .replace(/\. (?:could you|can you|kannst du) (?:please )?((?:connect|link|verbinde) [^?]+)\?$/, ' and $1');
  if (s.includes('?') && !polite.test(s)) return '';
  s = s.replace(polite, '').replace(/^(?:please|bitte),? /, '')
    .replace(/^(?:i(?:['’]?d| would) like|i want|ich moe?chte|ich hatte gern) (?:you to |to )?/, '')
    .replace(/[.!?]+$/, '').replace(/,? (?:please|bitte)$/, '').replace(/, +/g, ' ')
    .replace(/\b(?:setzte|setz)\b/g, 'setze').replace(/\bsinseln\b/g, 'inseln')
    .replace(/\b(?:connectet|conected|conneted|connnected)\b/g, 'connected');
  // The scene name stays local. Only match it as an endpoint of the link.
  const name = typeof sceneName === 'string' && fold(sceneName.replace(/\.[a-z0-9]+$/i, ''));
  if (name && /^[a-z0-9 _-]{2,96}$/.test(name) && !/\b(?:and|und|or|oder|not|nicht)\b/.test(name))
    s = s.replace(new RegExp('\\b(to|from|of|beside|mit|von|an|neben) ' + name + '(?= |$)', 'g'), '$1 home');
  return s.replace(/\bbrand[- ]new\b/g, 'new')
    .replace(/\b(?:from|connect|link) (?:this|my|the current) (island|platform) to (?:a new|another) one\b/g,
      (all, noun) => all.replace(/one$/, noun));
}

// English and German both allow a direction before the destination, after
// the destination or after the entire request. Never discard a second side.
function readSide(s) {
  let direction = 'auto';
  const rest = s.replace(/\b(?:(?:on|to|at|in) (?:(?:the|my) )?|nach |auf der )?(left|right|front|ahead|back|behind|links|rechts|vorne?|hinten)(?: side)?(?: of home| of me| von home)?\b/g,
    (_, side) => {
      direction = direction === 'auto' ? directions[side] : null;
      return '';
    });
  return { direction, rest: rest.trim().replace(/ +/g, ' ') };
}

function phrase(text, sceneName) {
  // Only reduce complete phrases. Unrecognised constraints, extra changes
  // and named locations remain in the sentence so anchored matches fail.
  const input = words(text, sceneName)
    .replace(/(?:[.;] | (?:and )?(?:then|dann) )((?:connect|link|join) it|verbinde sie)\b/g, ' and $1')
    .replace(/\b(to|from) mine\b/g, '$1 home')
    .replace(/\bto the other one\b/g, 'to bank')
    .replace(/^(?:(?:make|turn|change) the|mache? (?:die|den|das)) /, 'edit ')
    .replace(/\b(?:to the (?:other )?island|zur (?:anderen )?insel)\b/g, 'to bank')
    .replace(/\b(?:(?:die|der|dem|den|meine[mnr]?) (?:jetzig|aktuell|bestehend|erst|ursprunglich|vorhanden)e[nmr]?(?: (?:insel|plattform|karte|map|scan|szene|objekt))?|(?:dies|mein)e[nmr]? (?:insel|plattform|karte|map|scan|szene)|(?:die|der|dem|den) (?:hauptinsel|karte|map|scan|szene)|festland)\b/g, 'home')
    .replace(/\b(?:(?:(?:the|my|our|this) )?(?:current|original|first|starting|main|existing)|this|my|our) (?:one|island|map|platform|land|shore|side|scan|scene)\b|\b(?:the )?(?:mainland|map|scan|scene|current object)\b/g, 'home')
    .replace(/\bback to home\b/g, 'to home')
    .replace(/\b(?:the |these |those )?(?:two |2 |both |existing )*(?:islands|platforms|banks|sides|shores)\b|\b(?:die |den |beide[n]? |zwei |2 |bestehenden )+(?:inseln|plattformen|ufer[n]?|seiten)\b/g, 'banks')
    .replace(/\b(?:(?:the |der |die |eine[r]? )?(?:wooden |holzern[e]? |hoelzerne )?(?:foot[ -]?bridge|pedestrian bridge|bridge|walkway|causeway|(?:holz|fussganger)?brue?cke|laufsteg))\b/g, 'bridge')
    .replace(/\b(?:pier|jetty|dock|steg|anlegesteg)\b/g, 'pier')
    .replace(/\b(?:insel|isle|islet)\b/g, 'island')
    .replace(/\b(?:plattform|landing platform|extension|erweiterung)\b/g, 'platform')
    .replace(/\b(?:walkable|traversable|crossable|playable|accessible|reachable|(?:begeh|betret|passier|bespiel|erreich)bar(?:e[nmr]?)?)\b/g, 'walk')
    .replace(/\b(?:that |which )?(?:i|we|the player|players) can (?:walk|run) (?:on|across|over|to)\b|\b(?:auf|ue?ber) die ich (?:laufen|gehen) kann\b/g, 'walk')
    .replace(/\b(?:that is |which is )?(?:connected|linked|joined|attached|verbunden)\b/g, 'linked')
    .replace(/\b(?:that |which )?(?:connects|links|joins) (?=banks\b)/g, 'connecting ')
    .replace(/\b(?:connect|link|join|attach|verbinde?|verknue?pfe?)\b/g, 'connect')
    .replace(/ (?:ein|hinzu) und /g, ' und ')
    .replace(/\b(?:and|und) (?:then |dann )?(?:setze?|place|put|build|add|lege?|stelle?|baue?|platziere?) /g, 'and place ')
    .replace(/\bund\b/g, 'and')
    .replace(/\bue?ber (?=die (?:lue?cke|schlucht))/g, 'across ')
    .replace(/\b(?:banks of (?:the |this )?river|banks (?:des flusses|vom fluss))\b/g, 'banks')
    .replace(/\b(?:by|via|using|through|mit|ue?ber|durch|per)\b/g, 'with')
    .replace(/\b(?:zu|zur|zum) (?=home|ein|der|die|dem|island|platform)/g, 'to ')
    .replace(/\b(?:von home|from here)\b/g, 'from home')
    .replace(/\b(?:next to|beside|neben) home\b/g, 'beside')
    .replace(/\b(?:a|an|one|ein(?:e[nmr]?)?|the|die|der|den) (?=(?:new|second|additional|floating|neue|weitere|zweite|schwebend|walk|bridge|island|pier|platform))/g, '')
    .replace(/\b(?:another|new|second|floating|additional|(?:neu|weiter|zweit|schwebend)e[nmr]?) (?=(?:walk|floating|schwebend|island|platform|pier|bridge))/g, '')
    .replace(/^(?:platform of home|(?:extend|expand|enlarge|erweitere?|vergroessere?) home)(?: with | um )?/, 'extend ')
    .replace(/(?: hinzu| ein| (?:hinzufue?gen|einfue?gen|erstellen|bauen|platzieren))$/, '')
    .replace(/^(?:mir )?(?:bitte )?/, '').replace(add, '').trim();
  return readSide(input);
}

const ends = / (?:so (?:that )?(?:each|either) end(?: of bridge)? (?:touches|meets|reaches|lands on|rests on) (?:a different |one |an? )?island|(?:so ?)?dass? jedes ende(?: (?:der )?bridge)? (?:je )?(?:island berue?hrt|auf (?:einer )?island (?:liegt|endet|aufliegt)))$/;

function interpret({ rest, direction }) {
  if (!direction || !rest) return null;
  if (/^(?:connect banks(?: with (?:walk )?bridge)?|(?:walk )?bridge (?:between|zwischen|connecting|across) (?:banks|(?:the |die )?(?:gap|lue?cke|schlucht))|(?:walk )?bridge (?:from home )?to bank)$/.test(rest))
    return { kind: 'bridge', direction, existing: true };
  if (/^(?:walk (?:bridge|crossing)|bridge walk)$/.test(rest)) return { kind: 'bridge', direction };
  if (/^(?:walk )?pier(?: walk)?$/.test(rest)) return { kind: 'pier', direction };
  if (/^(?:extend|(?:extend )?(?:walk )?platform(?: walk)?)$/.test(rest)) return { kind: 'platform', direction };
  const destination = rest.match(/\b(island|platform)\b/);
  if (!destination) return null;
  const target = rest.replace(ends, '').replace(destination[0], 'land').replace(' beside', '');
  const s = target.replace(/\bwalk (?=bridge|land)/g, '').replace(/ walk$/, '');
  if (/^(?:walk land|land walk|linked land)$/.test(target) ||
      /^(?:extend )?land (?:linked(?: (?:to|with) home)? )?with bridge(?: (?:to home|with home|linked(?: with home)?|between banks|zwischen banks|connecting (?:it to home|banks)))?$/.test(s) ||
      /^land (?:linked to home|(?:and )?connect (?:it|sie)(?:(?: to| with) home(?: with bridge)?| with bridge(?: (?:to|with) home)?)?|and place bridge (?:between banks|zwischen banks|(?:so )?(?:on|auf) banks|(?:from home )?to it|to home))$/.test(s) ||
      /^land die with bridge(?: with home)? (?:linked|walk) ist$/.test(s) ||
      /^bridge (?:from home )?(?:to|leading to|connecting home to) land$/.test(s) ||
      /^connect (?:home (?:to|with) land|land (?:to|with) home|land) with bridge$/.test(s))
    return { kind: destination[0], direction };
  return null;
}

export function parseBuildRequest(text, sceneName) {
  return interpret(phrase(text, sceneName));
}

// A relationship we cannot build is still a relationship. Prevent a library
// or chat fallback from silently substituting a pair of decorative objects.
const movement = /\b(?:walk|reach|cross|traverse|across|on foot|laufen|erreichen|ue?berqueren|zu fuss)\b/;
const relation = /\b(?:connect|connects|linked|connecting|links|joins|between|zwischen|verbinden|verbindet|verbindung|touches|berue?hrt)\b/;
const link = /\b(?:island|platform|land)\b.*\b(?:with|over) (?:walk )?bridge\b|\bbridge (?:leading )?to (?:island|platform|bank)\b/;
export function requiresWalkBuild(text, sceneName) {
  const input = phrase(text, sceneName);
  if (interpret(input)) return true;
  const { rest } = input;
  if (/\b(?:between|zwischen)\b.*\bbridge\b/.test(rest) && !/\b(?:banks|walk|connect|linked|island|platform)\b/.test(rest))
    return false;
  if (/\b(?:decorative|decoration|scenery|deko|dekorativ\w*|not|no|never|nicht|kein\w*|ohne|without)\b/.test(rest)) return false;
  return /\b(?:bridge|pier|island|platform|banks|crossing)\b/.test(rest) &&
    (movement.test(rest) || relation.test(rest) || link.test(rest));
}

// A free-form brief need not follow the command grammar. Check what the
// user wants to reach and how, independently of the provider's chosen verb.
// Allow relational words in any order, but no unknown targets, constraints,
// negation, counts or unrelated actions that the proposed route would lose.
const context = new Set((
  'i id love like need want would we me us you my our it its that this one can could should must lets let get have please use ' +
  'explore visit access travel reach run cross traverse go walk take lead leads leading make player players foot ' +
  'and an a the to with for on over between either both across of in at from beside here there each end other so ' +
  'connect connecting linked join joins linking spans route path way bridge pier island platform home banks bank gap ' +
  'ich wir mich mir du zu im am brauche mochten mochte moechte gerne gern hatte bitte ' +
  'hier von laufen gehen erreichen ueberqueren uberqueren besuchen spieler kann konnen verbinden verbunden verbindet ' +
  'der die das den dem dieser ein eine einer einem uber mit auf zwischen dort zum zur zu fur fuss sie es dass'
).split(' '));

function compatibleBrief(rest, request) {
  const clause = rest.replace(ends, '').replace(/\bi['’]d\b/g, 'id')
    .replace(/\b(?:a )?(?:little )?(?:extra |floating |additional )?(?:(?:bit|piece|patch) of )?(?:land|ground)\b/g, 'platform')
    .replace(/\b(?:brand[- ]new|additional|extra|another|floating|new) (?=island|platform|pier|bridge)/g, '')
    .replace(/\blet['’]s\b/g, 'lets');
  if (/^(?:(?:can|could|should|would|must) (?:i|we|the|it)|kann (?:ich|man))\b/.test(clause)) return false;
  if (!clause || !clause.split(' ').every(word => context.has(word))) return false;
  const destinations = clause.match(/\b(?:island|platform|pier)\b/g) || [];
  const bridges = clause.match(/\bbridge\b/g) || [];
  if (destinations.length > 1 || bridges.length > 1) return false;
  const travel = movement.test(clause), connected = relation.test(clause) || link.test(clause);
  if (!travel && !connected) return false;
  if (request.existing) return request.kind === 'bridge' && !destinations.length && /\b(?:bank|banks|gap)\b/.test(clause);
  if (/\b(?:bank|banks|gap)\b/.test(clause)) return false;
  if (request.kind === 'bridge') return bridges.length === 1 && !destinations.length && travel;
  if (request.kind === 'pier') return !bridges.length && destinations[0] === 'pier' && travel;
  return destinations[0] === request.kind;
}

// A complete but less conventional description may still have a single
// safe interpretation. Reuse the same evidence checks for a free fallback.
export function unambiguousBuild(text, sceneName) {
  const input = phrase(text, sceneName);
  if (!input.direction) return null;
  const requests = [
    { kind: 'island' }, { kind: 'platform' }, { kind: 'bridge' }, { kind: 'pier' },
    { kind: 'bridge', existing: true },
  ].filter(request => compatibleBrief(input.rest, request));
  return requests.length === 1 ? { ...requests[0], direction: input.direction } : null;
}

export function matchesBuildIntent(text, request, sceneName) {
  if (!request || !['island', 'platform', 'pier', 'bridge'].includes(request.kind)) return false;
  const input = phrase(text, sceneName);
  if (!input.direction || request.direction !== input.direction) return false;
  const parsed = interpret(input);
  return parsed ? parsed.kind === request.kind && !!parsed.existing === !!request.existing
    : compatibleBrief(input.rest, request);
}
