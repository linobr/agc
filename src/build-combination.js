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
  const { commands, extras } = batch;
  if (namedLocation && commands.length) return null;
  if (!extras.length) return { commands, decoration: '', models: { groups: [], missing: [] } };
  if (!Object.hasOwn(destination, kind)) return null;
  const items = extras.map(({ clause }) => clause
    .replace(/ (?:too|as well|hinzu|ein)$/, '')
    .replace(/^(?:there|darauf|dort) /, '')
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

export function matchBuild(text, sceneName) {
  if (typeof text !== 'string' || text.length > 400 || !text.isWellFormed() ||
      /[\p{Cc}\p{Cf}]|\d[.,]\d/u.test(text) || containsKey(text)) return null;
  if (text.includes('?') && !/^(?:(?:please|bitte) )?(?:(?:can|could|would|will) you|kannst du) /i.test(text.trim())) return null;
  const input = normalizeRequest(text);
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
      const island = islandRequest(build);
      const intent = island?.mode === 'world'
        ? { kind: 'island', direction: island.direction, large: island.large }
        : parseBuildRequest(build, sceneName) || unambiguousBuild(build, sceneName);
      if (!intent) continue;
      const clauses = [];
      if (left) clauses.push(...input.slice(0, left.index).split(separator));
      if (right) clauses.push(...input.slice(right.index + right[0].length).split(separator));
      try {
        const result = accompanyingEdits(clauses, intent.kind, left && /^ (?:on|auf) /.test(left[0]));
        if (result) return { intent, ...result };
      } catch { /* Invalid tool parameters cannot make a partial proposal. */ }
    }
  }
  return null;
}
