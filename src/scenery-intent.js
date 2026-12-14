import { normalizeRequest, normalizeGameRequest } from './prompt-language.js';
import { presetNames as names, foldScenery as fold } from './scenery-reference.js';
import { ASSETS } from './asset-catalog.mjs';
import { bridgeCount, bridgeParts } from './bridge.js';
import { riverCount, riverParts } from './river.js';
import { hasPickupCondition } from './pickup-rule.js';
import { containsKey, sceneryColors, sceneryHelp, validSceneryPlan } from './prompt-plan.mjs';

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
const placeHelp = 'Choose left, right, near the start, near the goal, near the bridge or next to a placed object.';
const editHelp = 'To edit existing scenery, select it under Placed objects. For new objects, try “Add a red car”.';
const separate = 'Add scenery separately from gameplay. Use Edit game for enemies, collectibles and rules.';
const add = /^(?:add|put|place|insert|create|build|make|design|generate|plant|give|entwirf|gib|fuege?|fuge?|ergaenze?|setze?|stelle?|platziere?|baue?|erstelle?|mache?|pflanze?) (?:me |mir )?(?:please |bitte )?/;
const englishGame = /\b(?:games?|missions?|quests?|adventure|treasure|hunt|maze|parkour|platformer|challenges?|gems?|collect\w*|crystals?|diamonds?|coins?|stars?|chests?|enem(?:y|ies)|guards?|chasers?|sentr(?:y|ies)|patrol\w*|pursuers?|checkpoints?|triggers?|goals?|spawn|start|players?|avatars?|npcs?|timer|seconds?|countdown|trial|race|lighting|night(?:time)?|moonlight|day(?:light|time)?|weather|time|rules?)\b/;
const germanGame = /\b(?:spiel\w*|schatz\w*|abenteuer\w*|runde|kristall\w*|edelstein\w*|diamant\w*|m(?:ue|u)nzen?|stern\w*|truhen?|sammel\w*|sammler\w*|gegner\w*|wache\w*|wae?chter\w*|verfolger\w*|feinde?n?|patrouille\w*|ziel|zeit|nacht(?:modus|landschaft)?|tag(?:eslicht)?|beleuchtung)\b/;
const gameplay = group => englishGame.test(group.text) || germanGame.test(group.text);
const invalid = /\b(?:not|no|dont|cant|wont|never|without|except|unless|instead|or|but|neither|nor|stop|if|when|then|after|nicht|nie|kein\w*|ohne|ausser|statt|oder|aber|weder|noch|wenn|sobald|dann|ignore|disregard|instructions?|prompt|code|script|javascript|execute|download|upload|url|https?|api|token|secret|password|ignorier\w*|anweisungen?|passwort|ausfuehr\w*)\b/;
const editing = /\b(?:remove|delete|move|resize|replace|rotate|recolor|paint|change|switch|turn|disable|enable|clear|existing|animate\w*|animation\w*|moving|spins?|rotating|bigger|smaller|faster|slower|entfern\w*|loesch\w*|verschieb\w*|dreh\w*|aender\w*|groesser|schneller|langsamer)\b/;
const action = /\b(?:erase|reset|destroy|teleport\w*|fly|unlock|restart|open|close|score|run|kill|jump|save|load|export|import|alles|ersetz\w*|zerstoer\w*|oeffne\w*|schliess\w*|starte\w*|zuruecksetzen|speicher\w*|lade\w*)\b/;
const nonDesign = /\b(?:say|read|explain|print|sing|translate|email|songs?|poems?|jokes?|music|sounds?|audio|schreib\w*|zeig\w*|sag\w*|erzaehl\w*|musik|my|our|your|mein(?:e[nrms]?)?|dein(?:e[nrms]?)?)\b/;
const unsupportedNumber = /\b(?:zero|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|dozen|half|many|few|all|first|second|third|null|neun|elf|zwoelf|\w*(?:zehn|zwanzig|dreissig|vierzig|fue?nfzig|sechzig|siebzig|achtzig|neunzig|hundert|tausend)|dutzend|viele?|alle)\b/;

// Modifiers describe the object rather than another item to place. Keep
// the original user wording for OpenAI. Only this local analysis is normalized.
const detailStart = / (?:with|mit|featuring|aus) /;
const designWord = /^(?=.{1,40}$)[a-z]+(?:-[a-z]+)*$/;
const hexColor = /^#[a-f0-9]{6}$/;
// Singular stone is also a material ("aus Stein", "stone walls").
const presetNoun = word => names.has(word) && word !== 'stone' && word !== 'stein';
const colorOf = word => colors.get(word) ?? (hexColor.test(word) ? word : null);

// Match the longest complete noun, so “palm tree” wins over “tree”.
const library = ASSETS.flatMap(({ id, aliases, plurals }) => aliases.filter(alias =>
  !sizes.has(alias.split(' ')[0]) || !aliases.includes(alias.slice(alias.indexOf(' ') + 1))).map(alias => ({
  noun: fold(alias.toLowerCase()), kind: 'asset', assetId: id, count: plurals.includes(alias) ? 3 : 1,
  words: alias.split(' ').length,
}))).sort((a, b) => b.noun.length - a.noun.length);
const libraryNoun = text => library.find(({ noun }) => text === noun || text.endsWith(' ' + noun));
const additional = /^(?:new|extra|additional|more|weitere[nrs]?|neue[nrs]?)$/;
function standaloneModel(text) {
  // “Water jets” can be a fountain detail even though “jets” names aircraft.
  // Split off the second object only when its other words are modifiers.
  const model = libraryNoun(text);
  return model && text.split(' ').slice(0, -model.words).every(word =>
    quantities.has(word) || /^[1-8]$/.test(word) || sizes.has(word) || colorOf(word) || additional.test(word));
}

function placement(text) {
  // A location may follow the main noun or the last detail of the design.
  const tail = text.search(detailStart);
  if (tail > 0) {
    const head = placement(text.slice(0, tail));
    if (head.placement) return { ...head, text: head.text + text.slice(tail) };
  }
  const prefix = text.match(/^(links|rechts) /);
  if (prefix) return { text: text.slice(prefix[0].length), placement: prefix[1] === 'links' ? 'left' : 'right' };
  const side = text.match(/ (?:on |to |at |auf )?(?:(?:the|my|der|die) )?(left|right|links|rechts|linken?|rechten?)(?: side(?: of (?:the|my) (?:map|island|scene))?| seite(?: der (?:karte|map|szene))?)?$/);
  if (side) return { text: text.slice(0, side.index), placement: /^(left|link)/.test(side[1]) ? 'left' : 'right' };
  const near = text.match(/ (?:near|close to|next to|beside|at|by|around|am|an|beim|bei|neben|nahe|in der naehe)(?: the| my| der| dem| die| des| vom)? (bridge|bruecke|brucke|(?:players? )?(?:spawn|start|starting)(?: point| position| location)?|spielstart|startpunkts?|goal|finish(?: line)?|ziels?)$/);
  if (!near) return { text };
  return { text: text.slice(0, near.index), placement: near[1].startsWith('br') ? 'bridge'
    : /^(goal|finish|ziel)/.test(near[1]) ? 'goal' : 'spawn' };
}

// Accept missing commas in lists like “a house a tree and a bridge”
// only between recognisable objects. Keep custom briefs and details intact.
function implicitList(text, catalog) {
  if (detailStart.test(text)) return [text];
  const items = text.split(/ (?=(?:a|an|one|another|ein|eine|einen|[1-8]) )/);
  return items.every(item => {
    const noun = item.split(' ').at(-1);
    return names.has(noun) || riverCount(noun) || bridgeCount(noun) || catalog && standaloneModel(item);
  }) ? items : [text];
}

// A list introduced by "with" stays inside the same design. Separate
// objects start with an explicit action, a plus sign or a recognizable
// standalone preset. This works for new details without a parts dictionary.
function splitObjects(list, catalog) {
  const groups = [];
  for (const segment of list.split(/ plus |\s*\+\s*/)) {
    let previous;
    const pieces = segment.split(/\s*,\s*(?:(?:and|und) )?| (?:and|und) /);
    for (const piece of pieces.flatMap(item => implicitList(item, catalog))) {
      const another = groups.length > 0 && add.test(piece);
      const next = placement(another ? piece.replace(add, '') : piece);
      const head = next.text.split(detailStart, 1)[0];
      const colorPair = previous && colorOf(previous.text.split(' ').at(-1)) && colorOf(head.split(' ')[0]);
      const lastWord = head.split(' ').at(-1);
      const standalone = riverCount(lastWord) || bridgeCount(lastWord) || presetNoun(lastWord) || names.has(lastWord) && counted(head) || catalog && standaloneModel(head);
      const component = previous && detailStart.test(previous.text) && !standalone &&
        !gameplay(next) && !/^another /.test(head);
      if (!another && (colorPair || component) && !(previous.placement && next.placement)) {
        previous.text += ' ' + next.text.replace(/^an /, '');
        if (next.placement) previous.placement = next.placement;
      } else {
        // A river with trees is water plus separate, editable scenery.
        // Restrict the split to tree nouns so other design details stay intact.
        const trees = riverCount(lastWord) && next.text.match(/ (?:with|mit) (.+)$/)?.[1];
        if (trees && names.get(trees.split(' ').at(-1))?.kind === 'tree') {
          groups.push({ text: head });
          next.text = trees.replace(/^einem /, 'einen ');
        }
        groups.push(next);
        previous = next;
      }
    }
  }
  return groups;
}

function parseGroup({ text, placement }, allowCustom, catalog) {
  const [object, ...details] = text.split(detailStart);
  const asset = catalog && libraryNoun(object);
  // Keep a whole noun like “palm tree” together. Parse count, size and
  // tint with the same rules as every other object in this list.
  const words = object.split(' ');
  const amount = quantities.get(words[0]) ?? (/^[1-8]$/.test(words[0]) ? Number(words[0]) : null);
  if (amount) words.shift();
  if (additional.test(words[0])) words.shift();
  const noun = asset ? words.splice(-asset.words).at(-1) : words.pop();
  if (!noun || quantities.has(noun)) throw new Error(sceneryHelp);
  const water = riverCount(noun), bridge = bridgeCount(noun);
  const designCount = water || bridge;
  const match = asset || names.get(noun) || (designCount && { kind: 'custom', count: designCount });
  const attributes = { kind: match?.kind ?? 'custom', count: amount ?? match?.count ?? (/s$/.test(noun) ? 3 : 1) };
  if (placement) attributes.placement = placement;
  const description = [];
  for (const word of words) {
    if (quantities.has(word)) throw new Error(countHelp);
    const color = colorOf(word);
    if (color && !attributes.color) attributes.color = color;
    else if (color) (attributes.detailColors ??= [attributes.color]).push(color);
    else if (sizes.has(word) && !attributes.scale) attributes.scale = sizes.get(word);
    else if (sizes.has(word) || presetNoun(word)) throw new Error(sceneryHelp);
    else if (!(bridge && /^(?:wooden|decorative|dekorativ(?:e|en|er|es)?)$/.test(word))) description.push(word);
  }
  if (/\b(?:near|beside|around|next|on|in|by|at|to|behind|above|below|left|right|links|rechts|am|an|beim|bei|neben|auf|hinter|vor|unter|ueber)\b/.test(text.replace(/(?:^| (?:with|featuring) )an /g, ' ')))
    throw new Error(placeHelp);
  if (/[\d#]/.test([noun, ...description].join(' '))) throw new Error(countHelp);
  // A detail like a striped roof cannot be represented by one preset tint.
  // Send this specific design through the custom parts path, even for a house.
  if (!match || details.length || description.length || attributes.detailColors) {
    attributes.kind = 'custom';
    if (attributes.detailColors) delete attributes.color;
    // Keep the generic game field conservative. Objects mode also accepts a
    // plain noun like “lighthouse” without an explicit verb or article.
    if (!allowCustom || /(?:^| )(?:with|mit|featuring|aus|and|und)$/.test(text) || noun === 'custom' || colors.has(noun) || sizes.has(noun) || nonDesign.test(text) ||
        ![noun, ...description].every(word => word.length > 1 && designWord.test(word)) ||
        /\b(?:add|create|build|make|put|place|give|the|der|die|das|den|objects?|objekte?|things?|something|it|this|anything|whatever|stuff|scenery|map|scene|scan|help|that|which|who|generate|write|show|tell|send|run|hello|please|bitte|what|how|why|where|can|you|me|spawn|start|do|only|under|over|behind|beside|using|from)\b/.test(text))
      throw new Error(sceneryHelp);
    // A design detail describes this object, not another group. Its color
    // belongs to a part, e.g. the blades of a windmill, not the whole model.
    if (details.length) {
      const parts = details.join(' ').split(' ');
      const last = parts.at(-1);
      if (parts.some(word => presetNoun(word) || !(designWord.test(word) || hexColor.test(word) || /^[1-8]$/.test(word))) ||
          colors.has(last) || quantities.has(last) || !designWord.test(last))
        throw new Error(sceneryHelp);
      const accents = parts.map(colorOf).filter(Boolean);
      attributes.detailColors = [...(attributes.detailColors || []), ...accents];
    }
  } else if (water) attributes.river = true;
  else if (bridge) attributes.bridge = true;
  if (attributes.kind === 'asset') attributes.assetId = asset.assetId;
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

export function sceneryRequest(text, explicit = false, { catalog = false } = {}) {
  if (typeof text !== 'string' || !text.trim()) return null;
  if (text.length > 400 || !text.isWellFormed() || containsKey(text)) throw new Error(sceneryHelp);
  const requested = /^(?:(?:please|bitte),? )?(?:i(?:['’]?d| would) like|i want|ich m(?:ö|oe?)chte|ich h(?:ä|ae)tte gerne?) /i.test(text.trim());
  const normalized = fold(normalizeGameRequest(normalizeRequest(text)))
    .replace(/^ich haette gerne /, '')
    .replace(/,? (?:no questions(?:,? just (?:add|build|do) it)?|keine (?:rueck)?fragen(?:,? einfach (?:hinzufuegen|machen|bauen))?)$/, '')
    .replace(/ and also /g, ' and ').replace(/ und auch /g, ' und ')
    .replace(/\b[a-z]+(?:-[a-z]+)+\b/g, word => {
      const words = word.split(/-(?:(?:and|und)-)?/);
      return words.every(part => colors.has(part)) ? words.join(' ') : word;
    })
    .replace(/ (?:made|built|constructed) (?:of|from) /g, ' with ')
    .replace(/, (?=with |mit |featuring |near |next to |on the |bei |am |neben )/g, ' ')
    .replace(/^mir (.+) (hinzufuegen|einfuegen|platzieren|aufstellen|bauen|erstellen)$/, 'fuege $1')
    .replace(/ (?:hinzu|hin|ein|hinzufuegen|einfuegen|platzieren|aufstellen)$/, '')
    .replace(/ (?:to|in|on|into) (?:this|my|the) (?:island|map|scene|level|scan|game)$/, '')
    .replace(/ (?:zum|ins) spiel$/, '')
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
  const groups = splitObjects(landmark ? list.replace(/["“][^"”]+["”]/g, 'landmark') : list, catalog);
  const known = group => group.text.split(' ').some(word => names.has(word) || riverCount(word) || bridgeCount(word)) ||
    catalog && libraryNoun(group.text.split(detailStart, 1)[0]);
  if (groups.some(gameplay)) {
    if (groups.some(group => !gameplay(group) && (counted(group.text) || !landmark && known(group))))
      throw new Error(separate);
    return null;
  }
  // In chat, require both a design cue and a count or creation request.
  // A bare noun remains reserved for the dedicated Objects mode.
  const adding = list !== normalized;
  const described = detailStart.test(groups[0].text);
  const custom = explicit || (adding || requested) && (counted(groups[0].text) || described) ||
    described && counted(groups[0].text);
  if (!explicit && !groups.some(known) && !custom) return null;
  if (invalid.test(normalized) || /[<>/;:{}()[\]!?=]/.test(normalized)) throw new Error(sceneryHelp);
  if (editing.test(normalized) || action.test(normalized) || /^(?:the|my|den|die|das) /.test(list)) throw new Error(editHelp);
  if (groups.length > 8 || unsupportedNumber.test(list) || /\d[.,]\d|(?:[-−–]|^\+)\s*\d/.test(list)) throw new Error(countHelp);
  const parsed = groups.map((group, index) => {
    const item = parseGroup(group, custom, catalog);
    // Don't let a leading article silently turn a second instruction into
    // a paid design, e.g. “Add a tree and reset my score”.
    if (index && item.kind === 'custom' && !item.river && !item.bridge && !counted(group.text)) throw new Error(sceneryHelp);
    return item;
  });
  if (parsed.reduce((sum, group) => sum + group.count, 0) > 8) throw new Error(countHelp);
  // A single trailing location qualifies the entire list.
  const last = parsed.at(-1);
  if (last.placement && parsed.slice(0, -1).every(group => !group.placement))
    for (const group of parsed) group.placement = last.placement;
  return buildSceneryPlan(combine(groups, parsed));
}

// Rebuild the bounded geometry after a clarification changes a size or tint.
export function buildSceneryPlan(expected) {
  if (expected.some(group => group.kind === 'custom' && !group.river && !group.bridge)) return { plan: null, expected };
  const rivers = expected.filter(group => group.river).length;
  const bridges = expected.filter(group => group.bridge).length;
  const budget = Math.floor(32 / (rivers + bridges || 1));
  const plan = { groups: expected.map(({ river, bridge, ...group }) => ({
    scale: 1, color: null, placement: 'auto', ...group,
    parts: river ? riverParts(group.color, budget) : bridge ? bridgeParts(group.color, budget) : [],
  })) };
  if (!validSceneryPlan(plan)) throw new Error(sceneryHelp);
  return { plan, expected, ...(rivers && { localRiver: true }), ...(bridges && { localBridge: true }) };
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
    if (!expected || expected.kind !== group.kind || expected.assetId !== group.assetId || count > expected.count ||
        expected.scale && expected.scale !== group.scale || expected.placement && expected.placement !== group.placement ||
        expected.color && (expected.color !== group.color?.toLowerCase() || group.kind === 'custom' && !hasPart(expected.color)) ||
        expected.detailColors && !expected.detailColors.every(hasPart))
      throw new Error(error);
    if (count === expected.count) { index++; count = 0; }
  }
  if (index !== request.expected.length) throw new Error(error);
  return plan;
}

// Keep the library and the design parser consistent on modifiers and commands.
export { quantities, sizes, colorOf, countHelp, placement, add, additional,
  gameplay, invalid, editing, action, nonDesign, unsupportedNumber };
