import { LIBRARY } from './asset-catalog.mjs';
import { parseBuildRequest, unambiguousBuild } from './build-intent.mjs';
import { islandRequest } from './island-request.js';
import { splitChatCommands } from './chat-combination.js';
import { queryLibrary } from './library-query.js';
import { normalizeRequest } from './prompt-language.js';
import { containsKey } from './prompt-plan.mjs';
import { add, gameplay, quantities } from './scenery-intent.js';
import { foldScenery } from './scenery-reference.js';

// Preserve the whole crossing clause. In particular, "and connect it"
// belongs to the destination, even when another "and" starts a model list.
const separator = /(?:[,;.!] *(?:(?:and|und|plus|with|mit|&) )?| (?:and|und|then|dann|plus|sowie|&|\+) )(?:(?:then|dann|also|auch|noch) )*/g;
const destination = {
  island: /^(?:on (?:the|that) (?:new |second |floating )?island|auf (?:der|die) (?:neuen? |zweiten? |schwebenden? )?insel)$/,
  platform: /^(?:on (?:the|that) (?:new )?platform|auf (?:der|die) (?:neuen? )?plattform)$/,
};

function accompanyingEdits(clauses, kind, namedLocation) {
  // Resolve gameplay first, while any attached locations are still present.
  // Guards, items and checkpoints use the original map, never a named prop.
  const batch = splitChatCommands(clauses);
  if (!batch) return null;
  const { commands, extras, tools } = batch;
  if (namedLocation && (!extras.length || [...tools].some(tool => tool !== 'light' && tool !== 'library'))) return null;
  if (!extras.length) return { commands, decoration: '', models: { groups: [], missing: [] } };
  if (!Object.hasOwn(destination, kind)) return null;
  const items = extras.map(({ clause }) => clause
    .replace(/^(.+) (?:setzen|stellen|pflanzen|platzieren)$/, 'platziere $1')
    .replace(/ (?:too|as well|hinzu|ein)$/, '')
    .replace(/^(?:there|darauf|dort) /, '')
    .replace(/^((?:put|place|plant|add|platziere?|setze?|stelle?|pflanze?) )(?:there|darauf|dort) /, '$1')
    .replace(/^(?:einem|einer) /, 'ein ')
    .replace(/ (?:there|on it|on top of it|darauf|dort|auf ihr)$/, '')
    .replace(/ (?:on|auf) .+$/, part => destination[kind].test(part.trim()) ? '' : part));
  // Never move an explicitly located item or misread another construction
  // as a decorative model. The catalog normally accepts some map suffixes.
  const location = /\b(?:on|in|at|to|into|near|beside|by|above|below|here|auf|bei|am|neben|vor|hinter|hier|links|rechts|left|right)\b/;
  const structure = /\b(?:bridge|island|pier|platform|brue?cke|insel|plattform|steg)\b/;
  for (const item of items) {
    const words = foldScenery(item);
    if (!words || location.test(words) || structure.test(words) || gameplay({ text: words })) return null;
    const match = queryLibrary(item, LIBRARY, { bare: true });
    if (!match || match.groups.some(group => group.placement !== 'auto')) return null;
    if (match.missing.length) {
      // An unknown free-form command is not evidence of a missing model.
      const [first] = words.replace(add, '').split(' ');
      if (!quantities.has(first) && !/^[1-8]$/.test(first) && !add.test(words)) return null;
      if (/\b(?:guardian|watchman|jumping|launch|boost|bounce|jump|sprung|katapult|fight|attack|play)\w*\b/.test(words)) return null;
    }
  }
  const decoration = items.join(' and ');
  // Check the combined quantity budget, including any unresolved groups.
  const models = queryLibrary(decoration, LIBRARY, { bare: true });
  return models && { commands, decoration, models };
}

function buildIntent(build, sceneName) {
  const island = islandRequest(build, sceneName);
  return island?.mode === 'world'
    ? { kind: 'island', direction: island.direction, large: island.large }
    : parseBuildRequest(build, sceneName) || unambiguousBuild(build, sceneName);
}

// "A new island with a house and two trees, then connect it to my map."
// The list can also be a separate instruction like "put a house on it".
// Preserve all clauses, including any other edits and all qualifiers.
function linkAfterScenery(input, sceneName) {
  const clauses = input.split(separator).map(clause => clause.replace(/^sie (.+) verbinden$/, 'verbinde sie $1'));
  const link = clauses.findIndex(s => /^(?:(?:connect|link|join|attach) it|verbinde? sie)\b/.test(s));
  if (link < 1) return null;
  for (let i = 0; i < link; i++) {
    const [subject, list] = clauses[i].split(/ (?:with|mit) (.+)$/);
    if (!/\b(?:island|isle|platform|insel|plattform)\b/.test(subject)) continue;
    const items = clauses.slice(i + 1, link);
    if (list) items.unshift(list);
    else if (!items.some(item => / (?:on it|there|darauf|dort)$/.test(item))) continue;
    const intent = buildIntent(subject + ' and ' + clauses[link], sceneName);
    if (!intent || !Object.hasOwn(destination, intent.kind)) continue;
    const parts = [...clauses.slice(0, i), ...items, ...clauses.slice(link + 1)];
    const result = accompanyingEdits(parts, intent.kind, true);
    if (result) return { intent, ...result };
  }
  return null;
}

export function matchBuild(text, sceneName) {
  if (typeof text !== 'string' || text.length > 400 || !text.isWellFormed() ||
      /[\p{Cc}\p{Cf}]|\d[.,]\d/u.test(text) || containsKey(text)) return null;
  const request = text.trim().replace(/^(?:bitte,? )?k(?:ö|oe)nntest du /i, 'kannst du ');
  if (request.includes('?') && !/^(?:(?:please|bitte),? )?(?:(?:can|could|would|will) you|kannst du) /i.test(request)) return null;
  const input = normalizeRequest(request);
  const parse = /\bportal\b/.test(input) ? portalCombination : parseCombination;
  // Interpret a trailing time of day as lighting only for scenery and
  // construction. "Add a guard at night" would need a gameplay condition.
  const time = input.match(/,? (at night|bei nacht|in daylight|bei tageslicht)$/);
  if (time) {
    const setting = /night|nacht/.test(time[1]) ? 'night' : 'daylight';
    const result = parse(input.slice(0, time.index) + ' and ' + setting, sceneName);
    return result?.commands.length === 1 ? result : null;
  }
  return parse(input, sceneName);
}

// A requested portal is a traversal constraint, not a catalog prop. Consume
// one unqualified portal in a construction list, retaining all other edits
// and the complete destination for the existing grammar.
function portalCombination(input, sceneName) {
  if (!/\b(?:island|insel|platform|plattform)\b/.test(input) ||
      !/\b(?:(?:foot[ -]?)?bridge|(?:holz)?br(?:ü|ue?)cke)\b/.test(input) ||
      /\b(?:no|never|not|without|dont|ohne|kein\w*|nicht|instead|or|oder|decorative|decoration)\b/.test(input)) return null;
  const link = /\b(with|mit|via|using|through|by) (?:(?:a|one|the|ein|einem) )?(?:blue |blaues )?portal(?:,\s*(?:(?:and|und) )?| (?:and|und|to) )/;
  const member = /(?:, ?(?:and |und )?| (?:and|und|plus) )(?:(?:a|one|ein|einem) )?(?:blue |blaues )?portal(?=$|[,.;]| (?:and|und|plus) )/;
  const rest=input.replace(link,(_,word)=>word==='mit'||word==='by'?word+' ':'with ').replace(member,'')
    .replace(/\b(island|platform) (?:to|beside|next to) (?:my|the|this) (?:room|room scan|scan|map)(?= with )/,'$1');
  if(rest===input || (input.match(/\bportal\b/g)||[]).length!==1 || /\bportal\b/.test(rest)) return null;
  const direct=buildIntent(rest,sceneName);
  const result=direct ? {intent:direct, commands:[],models:{groups:[],missing:[]}} : parseCombination(rest,sceneName);
  if(!result || !Object.hasOwn(destination,result.intent.kind)) return null;
  return {...result,intent:{...result.intent,portal:true}};
}

function parseCombination(input, sceneName) {
  if (parseBuildRequest(input, sceneName)) return null;
  const cuts = [...input.matchAll(separator), ...input.matchAll(/ (?:with|mit) /g),
    ...input.matchAll(/ (?:on (?=(?:a|an|the) new )|auf (?=(?:die|der|eine|einer) neuen? ))/g)]
    .sort((a, b) => a.index - b.index);
  if (!cuts.length || cuts.length > 12) return null;
  // Check complete contiguous crossing clauses, including a crossing in
  // the middle of a list. Never drop the commands before or after it.
  for (let i = 0; i <= cuts.length; i++) {
    for (let j = cuts.length; j >= i; j--) {
      if (!i && j === cuts.length) continue;
      const left = cuts[i - 1], right = cuts[j];
      const build = input.slice(left ? left.index + left[0].length : 0, right?.index).trim();
      const intent = buildIntent(build, sceneName);
      if (!intent) continue;
      const clauses = [];
      let named = left && /^ (?:on|auf) /.test(left[0]);
      if (left) clauses.push(...input.slice(0, left.index).split(separator));
      if (right) {
        // A location can introduce a list as well as follow its final item.
        // Only the actual new destination can bind such a list.
        let tail = input.slice(right.index + right[0].length);
        const location = tail.match(/^(on it|(?:on|auf) [\p{L} ]+? (?:island|platform|insel|plattform)),? /u);
        if (location && (location[1] === 'on it' || destination[intent.kind]?.test(location[1]))) {
          named = true;
          tail = tail.slice(location[0].length);
        }
        clauses.push(...tail.split(separator));
      }
      try {
        const result = accompanyingEdits(clauses, intent.kind, named);
        if (result) return { intent, ...result };
      } catch { /* Invalid tool parameters cannot make a partial proposal. */ }
    }
  }
  try { return linkAfterScenery(input, sceneName); }
  catch { return null; }
}
