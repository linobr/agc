import { normalizeRequest, normalizeGameRequest } from './prompt-language.js';
import { hasPickupCondition } from './pickup-rule.js';
import { containsKey, sceneryColors, sceneryHelp, sceneryKinds, validSceneryPlan } from './prompt-plan.mjs';

// A built-in object is available without a model. Keep singular and plural
// forms separate so “a tree” and “some trees” work without a numeric count.
const names = new Map();
const aliases = {
  tree: ['baum', 'baeume baume baeumen'], rock: ['stone boulder fels stein', 'stones boulders felsen steine'],
  bush: ['busch strauch', 'buesche busche straeucher'], flower: ['blume', 'blumen'],
  bench: ['bank parkbank', 'baenke banke parkbaenke'], table: ['tisch', 'tische'],
  chair: ['stuhl', 'stuehle stuhle'], lamp: ['lantern lamppost streetlamp streetlight lampe laterne strassenlaterne', 'lanterns lampposts streetlamps streetlights lampen laternen strassenlaternen'],
  crate: ['box kiste', 'boxes kisten'], barrel: ['fass', 'faesser fasser'],
  fence: ['zaun', 'zaeune zaune'], sign: ['signpost schild wegweiser', 'signposts schilder'],
  tent: ['zelt', 'zelte'], house: ['haus', 'haeuser hauser'], car: ['auto wagen', 'autos'],
  mushroom: ['pilz', 'pilze'],
};
for (const kind of sceneryKinds) {
  if (kind === 'custom') continue;
  const [singular, plural] = aliases[kind];
  for (const word of [kind, ...singular.split(' ')]) names.set(word, { kind, count: 1 });
  for (const word of [kind + (kind.endsWith('h') ? 'es' : 's'), ...plural.split(' ')]) names.set(word, { kind, count: 3 });
}

const quantities = new Map(Object.entries({
  a: 1, an: 1, one: 1, another: 1, ein: 1, eine: 1, einen: 1, eins: 1,
  two: 2, zwei: 2, three: 3, drei: 3, four: 4, vier: 4, five: 5, fuenf: 5, funf: 5,
  six: 6, sechs: 6, seven: 7, sieben: 7, eight: 8, acht: 8, some: 3, einige: 3, mehrere: 3,
}));
const sizes = new Map(Object.entries({ tiny: .5, little: .7, small: .7, medium: 1, big: 1.5, tall: 1.5, large: 1.5, huge: 2 }));
const colors = new Map(Object.entries({ ...sceneryColors, grey: sceneryColors.gray, golden: sceneryColors.gold }));
for (const ending of ['', 'e', 'en', 'es', 'er', 'em']) {
  for (const [stem, size] of Object.entries({ winzig: .5, klein: .7, mittler: 1, gross: 1.5, hoh: 1.5, riesig: 2 }))
    sizes.set(stem + ending, size);
  for (const [stem, color] of Object.entries({
    rot: 'red', blau: 'blue', gruen: 'green', grun: 'green', gelb: 'yellow', orang: 'orange', lila: 'purple',
    violett: 'purple', rosa: 'pink', schwarz: 'black', weiss: 'white', braun: 'brown', grau: 'gray',
    golden: 'gold', silbern: 'silver',
  })) colors.set(stem + ending, sceneryColors[color]);
}

const countHelp = 'Use a whole number from 1 to 8, with at most 8 objects in total.';
const placeHelp = 'Choose left, right, near the start, near the goal or near the bridge. You can also move objects after applying.';
const editHelp = 'To edit existing scenery, select it under Placed objects. For new objects, try “Add a red car”.';
const separate = 'Add scenery separately from gameplay. Use Edit game for enemies, collectibles and rules.';
const add = /^(?:add|put|place|insert|create|build|make|design|generate|plant|give|fuege?|fuge?|ergaenze?|setze?|stelle?|platziere?|baue?|erstelle?|mache?|pflanze?) (?:me |mir )?(?:please |bitte )?/;
const englishGame = /\b(?:games?|missions?|quests?|adventure|treasure|hunt|maze|parkour|platformer|challenges?|gems?|collect\w*|crystals?|diamonds?|coins?|stars?|chests?|enem(?:y|ies)|guards?|chasers?|sentr(?:y|ies)|patrol\w*|pursuers?|checkpoints?|triggers?|goals?|spawn|start|players?|avatars?|npcs?|timer|seconds?|countdown|trial|race|lighting|night(?:time)?|moonlight|day(?:light|time)?|weather|time|rules?)\b/;
const germanGame = /\b(?:spiel\w*|schatz\w*|abenteuer\w*|runde|kristall\w*|edelstein\w*|diamant\w*|m(?:ue|u)nzen?|stern\w*|truhen?|sammel\w*|sammler\w*|gegner\w*|wache\w*|wae?chter\w*|verfolger\w*|feinde?n?|patrouille\w*|ziel|zeit|nacht(?:modus|landschaft)?|tag(?:eslicht)?|beleuchtung)\b/;
const gameplay = group => englishGame.test(group.text) || germanGame.test(group.text);
const invalid = /\b(?:not|no|dont|cant|wont|never|without|except|unless|instead|or|but|neither|nor|stop|if|when|then|after|nicht|nie|kein\w*|ohne|ausser|statt|oder|aber|weder|noch|wenn|sobald|dann|ignore|instructions?|prompt|code|script|javascript|execute|download|upload|url|https?|api|token|secret|password)\b/;
const editing = /\b(?:remove|delete|move|resize|replace|rotate|recolor|paint|change|switch|turn|disable|enable|clear|existing|animate\w*|moving|spins?|rotating|bigger|smaller|faster|slower|entfern\w*|loesch\w*|verschieb\w*|dreh\w*|aender\w*|groesser|schneller|langsamer)\b/;
const action = /\b(?:erase|reset|destroy|teleport\w*|fly|unlock|restart|open|close|score|run|kill|jump|save|load|export|import|alles|ersetz\w*|zerstoer\w*|oeffne\w*|schliess\w*|starte\w*|zuruecksetzen|speicher\w*|lade\w*)\b/;
const unsupportedNumber = /\b(?:zero|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|dozen|half|many|few|all|first|second|third|null|neun|elf|zwoelf|\w*(?:zehn|zwanzig|dreissig|vierzig|fue?nfzig|sechzig|siebzig|achtzig|neunzig|hundert|tausend)|dutzend|viele?|alle)\b/;

function placement(text) {
  const prefix = text.match(/^(links|rechts) /);
  if (prefix) return { text: text.slice(prefix[0].length), placement: prefix[1] === 'links' ? 'left' : 'right' };
  const side = text.match(/ (?:on |to |at |auf )?(?:(?:the|my|der|die) )?(left|right|links|rechts|linken?|rechten?)(?: side(?: of (?:the|my) (?:map|island|scene))?| seite(?: der (?:karte|map|szene))?)?$/);
  if (side) return { text: text.slice(0, side.index), placement: /^(left|link)/.test(side[1]) ? 'left' : 'right' };
  const near = text.match(/ (?:near|close to|next to|beside|at|by|around|am|an|beim|bei|neben|nahe|in der naehe)(?: the| my| der| dem| die| des| vom)? (bridge|bruecke|brucke|(?:players? )?(?:spawn|start|starting)(?: point| position| location)?|spielstart|startpunkts?|goal|finish(?: line)?|ziels?)$/);
  if (!near) return { text };
  return { text: text.slice(0, near.index), placement: near[1].startsWith('br') ? 'bridge'
    : /^(goal|finish|ziel)/.test(near[1]) ? 'goal' : 'spawn' };
}

// Keep design details together. “A house with a red roof and two windows”
// describes one design. “A house with a red roof and two trees” has two.
function splitObjects(list) {
  const groups = [];
  const detail = /\b(?:windows?|doors?|roofs?|walls?|balcon(?:y|ies)|chimneys?|towers?|wheels?|wings?|blades?|stripes?|dots?|lights?|legs?|arms?|ears?|eyes?|horns?|fenstern?|tueren?|wand|waenden?|dach|daecher|balkon(?:e|en|s)?|schornsteine?|tuerme|raeder|fluegeln?|streifen|lichter|beine|arme|ohren|augen|hoerner)$/;
  for (const piece of list.split(/\s*,\s*(?:(?:and|und) )?| (?:and|und|plus) |\s*\+\s*/)) {
    // An explicit next action starts a new object, even when its noun
    // (such as “windows”) can also be a detail of the preceding design.
    if (groups.length && add.test(piece)) {
      groups.push(placement(piece.replace(add, '')));
      continue;
    }
    const next = placement(piece);
    const previous = groups.at(-1);
    const colorPair = previous && colors.has(previous.text.split(' ').at(-1)) && colors.has(next.text.split(' ')[0]);
    const component = previous && / (?:with|mit) /.test(previous.text) && detail.test(next.text);
    if ((colorPair || component) && !previous.placement) {
      previous.text += ' ' + next.text;
      if (next.placement) previous.placement = next.placement;
    } else groups.push(next);
  }
  return groups;
}

function parseGroup({ text, placement }, allowCustom) {
  const [object, detail, extra] = text.split(/ (?:with|mit) /);
  const words = object.split(' ');
  const amount = quantities.get(words[0]) ?? (/^[1-8]$/.test(words[0]) ? Number(words[0]) : null);
  if (amount) words.shift();
  if (/^(?:new|extra|additional|more|weitere[nrs]?|neue[nrs]?)$/.test(words[0])) words.shift();
  const noun = words.pop();
  if (!noun || quantities.has(noun)) throw new Error(sceneryHelp);
  const match = names.get(noun);
  const attributes = { kind: match?.kind ?? 'custom', count: amount ?? match?.count ?? (/s$/.test(noun) ? 3 : 1) };
  if (placement) attributes.placement = placement;
  const description = [];
  for (const word of words) {
    if (quantities.has(word)) throw new Error(countHelp);
    const color = colors.get(word) ?? (/^#[a-f0-9]{6}$/.test(word) ? word : null);
    if (color && !attributes.color) attributes.color = color;
    else if (color && !attributes.detailColors) attributes.detailColors = [attributes.color, color];
    else if (sizes.has(word) && !attributes.scale) attributes.scale = sizes.get(word);
    else if (color || sizes.has(word) || (names.has(word) && word !== 'stone')) throw new Error(sceneryHelp);
    else description.push(word);
  }
  if (/\b(?:near|beside|around|next|on|in|by|at|to|behind|above|below|left|right|links|rechts|am|an|beim|bei|neben|auf|hinter|vor|unter|ueber)\b/.test(text.replace(/^an /, '')))
    throw new Error(placeHelp);
  if (/[\d#]/.test([noun, ...description].join(' '))) throw new Error(countHelp);
  // A detail like a striped roof cannot be represented by one preset tint.
  // Send this specific design through the custom parts path, even for a house.
  if (!match || detail !== undefined || description.length || attributes.detailColors) {
    attributes.kind = 'custom';
    if (attributes.detailColors) delete attributes.color;
    // Keep the generic game field conservative. Objects mode also accepts a
    // plain noun like “lighthouse” without an explicit verb or article.
    if (!allowCustom || noun === 'custom' || colors.has(noun) || sizes.has(noun) || description.length > 4 ||
        ![noun, ...description].every(word => /^[a-z]{2,40}$/.test(word)) ||
        /\b(?:add|create|build|make|put|place|give|the|der|die|das|den|objects?|objekte?|things?|something|it|this|anything|whatever|stuff|scenery|map|scene|scan|help|that|which|who|generate|write|show|tell|send|run|hello|please|bitte|what|how|why|where|can|you|me|spawn|start|do|only|under|over|behind|beside|using|from)\b/.test(text))
      throw new Error(sceneryHelp);
    // A design detail describes this object, not another group. Its color
    // belongs to a part, e.g. the blades of a windmill, not the whole model.
    if (detail !== undefined) {
      const parts = detail.split(' ');
      if (!detail || extra !== undefined || parts.length > 8 ||
          parts.some(word => !/^(?:[a-z]{1,40}|#[a-f0-9]{6}|[1-8])$/.test(word) || names.has(word) && word !== 'stone') ||
          colors.has(parts.at(-1)) || quantities.has(parts.at(-1))) throw new Error(sceneryHelp);
      const accents = parts.map(word => colors.get(word) ?? (word.startsWith('#') && word)).filter(Boolean);
      attributes.detailColors = [...(attributes.detailColors || []), ...accents];
    }
  }
  return attributes;
}

const counted = text => quantities.has(text.split(' ')[0]) || /^\d+ /.test(text);

// Adjacent repetitions can be one model group. Two different custom designs
// may have identical attributes, so retain their wording when comparing them.
function combine(groups, expected) {
  const result = [];
  let lastKey;
  for (const [index, { count, ...attrs }] of expected.entries()) {
    const { text } = groups[index];
    const design = attrs.kind === 'custom' ? (counted(text) ? text.slice(text.indexOf(' ') + 1) : text) : '';
    const key = JSON.stringify([attrs, design]);
    if (key === lastKey) result.at(-1).count += count;
    else result.push({ ...attrs, count });
    lastKey = key;
  }
  return result;
}

export function sceneryRequest(text, explicit = false) {
  if (typeof text !== 'string' || !text.trim()) return null;
  if (text.length > 400 || !text.isWellFormed() || containsKey(text)) throw new Error(sceneryHelp);
  const normalized = normalizeGameRequest(normalizeRequest(text))
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/['’]/g, '')
    .replace(/^ich haette gerne /, '')
    .replace(/^mir (.+) (hinzufuegen|einfuegen|platzieren|aufstellen|bauen|erstellen)$/, 'fuege $1')
    .replace(/ (?:hinzu|hin|ein|hinzufuegen|einfuegen|platzieren|aufstellen)$/, '')
    .replace(/ (?:to|in|on|into) (?:this|my|the) (?:island|map|scene|level|scan|game)$/, '')
    .replace(/ zum spiel$/, '')
    .replace(/ (?:auf|in) (?:die|der|meine|meiner) (?:map|karte|szene)$/, '')
    .replace(/\b(?:a couple of|a pair of|ein paar) /g, 'two ')
    .replace(/\ba few /g, 'some ')
    .replace(/\b(?:park bench|street lamp|pine tree)(es|s)?\b/g, word => word.split(' ')[1])
    .replace(/\b(?:lamp posts?|street lights?)\b/g, word => word.replace(' ', ''));
  // A landmark or a pickup can have a name like “Rock and Tree Park”.
  // Let the game parser resolve the full reference before splitting the list.
  if (hasPickupCondition(normalized) || /^(?:switch to |use )?classic(?: mode)?$/.test(normalized)) return null;
  const landmark = /^(?:add|place|create|set) (?:a |an |another |one )?(?:checkpoint|guard|sentry|gem|gold gem|crystal|coin|star) (?:at|by|near|on|beside|next to) /.test(normalized);
  const list = normalized.replace(add, '');
  const groups = splitObjects(landmark ? list.replace(/["“][^"”]+["”]/g, 'landmark') : list);
  const known = group => group.text.split(' ').some(word => names.has(word));
  if (groups.some(gameplay)) {
    if (groups.some(group => !gameplay(group) && (counted(group.text) || !landmark && known(group))))
      throw new Error(separate);
    return null;
  }
  const adding = list !== normalized;
  const custom = explicit || adding && counted(groups[0].text);
  if (!explicit && !groups.some(known) && !custom) return null;
  if (invalid.test(normalized) || /[<>/;:{}()[\]!?=]/.test(normalized)) throw new Error(sceneryHelp);
  if (editing.test(normalized) || action.test(normalized) || /^(?:the|my|den|die|das) /.test(list)) throw new Error(editHelp);
  if (groups.length > 8 || unsupportedNumber.test(list) || /\d[.,]\d|(?:[-−–]|^\+)\s*\d/.test(list)) throw new Error(countHelp);
  const parsed = groups.map((group, index) => {
    const item = parseGroup(group, custom);
    // Don't let a leading article silently turn a second instruction into
    // a paid design, e.g. “Add a tree and reset my score”.
    if (index && item.kind === 'custom' && !counted(group.text)) throw new Error(sceneryHelp);
    return item;
  });
  if (parsed.reduce((sum, group) => sum + group.count, 0) > 8) throw new Error(countHelp);
  // A single trailing location qualifies the entire list.
  const last = parsed.at(-1);
  if (last.placement && parsed.slice(0, -1).every(group => !group.placement))
    for (const group of parsed) group.placement = last.placement;
  const expected = combine(groups, parsed);
  if (expected.some(group => group.kind === 'custom')) return { plan: null, expected };
  const plan = { groups: expected.map(group => ({ scale: 1, color: null, placement: 'auto', ...group, parts: [] })) };
  if (!validSceneryPlan(plan)) throw new Error(sceneryHelp);
  return { plan, expected };
}

// Schema validation bounds the geometry. These checks separately bind the
// provider to the types, counts and explicit attributes in the user's words.
export function verifySceneryIntent(request, plan) {
  const error = 'The proposed design does not match your request. Try a simpler description.';
  if (!validSceneryPlan(plan) || !request?.expected?.length) throw new Error(error);
  let index = 0, count = 0;
  for (const group of plan.groups) {
    const expected = request.expected[index];
    count += group.count;
    const hasPart = color => group.parts.some(part => part.color.toLowerCase() === color);
    if (!expected || expected.kind !== group.kind || count > expected.count ||
        expected.scale && expected.scale !== group.scale || expected.placement && expected.placement !== group.placement ||
        expected.color && (expected.color !== group.color?.toLowerCase() || group.kind === 'custom' && !hasPart(expected.color)) ||
        expected.detailColors && !expected.detailColors.every(hasPart))
      throw new Error(error);
    if (count === expected.count) { index++; count = 0; }
  }
  if (index !== request.expected.length) throw new Error(error);
  return plan;
}
