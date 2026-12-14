import { normalizeRequest } from './prompt-language.js';
import { containsKey } from './prompt-plan.mjs';
import { foldScenery as fold, presetNames } from './scenery-reference.js';
import { quantities, sizes, colorOf, countHelp, placement, add, additional,
  gameplay, invalid, editing, action, nonDesign, unsupportedNumber } from './scenery-intent.js';

const normalize = value => fold(value.toLowerCase()).replace(/[-_\s]+/g, ' ').trim();
const strings = values => Array.isArray(values) ? values.filter(v => typeof v === 'string') : [];
const pluralize = word => /[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies'
  : word + (/(?:s|x|z|sh|ch)$/.test(word) ? 'es' : 's');
const indexes = new WeakMap();
const descriptor = /^(?:arch|arched|round|square|circular|oval|triangular|rectangular|wooden|metal|metallic|glass|stone|marble|ceramic|steel|brick|concrete|rusty)$/;

// A compound's last word need not describe the model at all ("Corn dog",
// "Computer mouse"). Only generalize an established category or remove a
// material/shape qualifier. Other synonyms belong in the provider metadata.
function headNoun(label) {
  const words = label.split(' ');
  const last = words.at(-1);
  const category = presetNames.get(last)?.kind;
  if (category && (last === category || last === pluralize(category))) return last;
  const head = words.slice(1).join(' ');
  if (descriptor.test(words[0]) && /^[a-z]{2,}/.test(head)) return head;
}

// Index the supplied libraries, independent of provider and object vocabulary.
// Only complete names qualify for automatic placement. Also index the head
// of a compound name ("Pine tree") and the object in a modular model name
// ("River segment"). Tags and substring matches are for browsing only.
function indexLibrary(entries) {
  if (indexes.has(entries)) return indexes.get(entries);
  const lookup = new Map(), models = [];
  for (const entry of entries) {
    if (!entry || typeof entry.name !== 'string' || !entry.name.trim() ||
        typeof entry.id !== 'string' || !/^[\w-]{1,96}$/.test(entry.id) || Object.hasOwn(Object.prototype, entry.id)) continue;
    const name = normalize(entry.name);
    const pluralName = typeof entry.plural === 'string' ? normalize(entry.plural) : pluralize(name);
    const plurals = new Set([pluralName, ...strings(entry.plurals).map(normalize)]);
    const labels = new Set([name, ...strings(entry.aliases).map(normalize), ...plurals]);
    if (typeof entry.slug === 'string') labels.add(normalize(entry.slug));
    const tags = Array.isArray(entry.tags) ? entry.tags.join(' ') : entry.tags;
    models.push({ entry, labels: [...labels], tags: typeof tags === 'string' ? normalize(tags) : '' });
    function record(noun, plural, rank) {
      if (noun && (!lookup.has(noun) || rank < lookup.get(noun).rank))
        lookup.set(noun, { entry, plural, rank });
    }
    for (const label of labels) {
      const plural = label !== name && plurals.has(label);
      const rank = label === name ? 0 : label === pluralName ? 1 : 2;
      record(label, plural, rank);
      if (!label.includes(' ')) continue;
      const head = label.replace(/ (?:segments?|sections?|pieces?|tiles?|models?|sets?|packs?|parts?|variants?)$/, '');
      if (head !== label) {
        record(head, false, 3);
        record(pluralize(head), true, 3);
      } else {
        record(headNoun(label), plural, 3 + rank);
      }
    }
  }
  const index = { lookup, models };
  if (Object.isFrozen(entries)) indexes.set(entries, index);
  return index;
}

// Use the existing bilingual dictionary solely for a second lookup. A
// translation without a matching model still counts as a missing item.
function lookupModel(noun, lookup, translate = true) {
  if (lookup.has(noun)) return lookup.get(noun);
  if (!translate) return;
  const translation = presetNames.get(noun);
  const result = translation && lookup.get(translation.kind);
  return result && { ...result, plural: translation.count > 1 };
}

// Full matches outrank related names, then tags. Break ties in catalog order.
export function searchLibrary(query, entries, limit = 30) {
  if (typeof query !== 'string' || !Array.isArray(entries) || limit <= 0) return [];
  const term = normalize(query);
  const { lookup, models } = indexLibrary(entries);
  if (!term) return models.slice(0, limit).map(model => model.entry);
  const best = lookupModel(term, lookup)?.entry;
  const words = term.split(' ');
  const partial = (text, word) => word.length >= 4 ? text.includes(word) :
    text.startsWith(word) || text.includes(' ' + word);
  const results = [];
  for (const { entry, labels, tags } of models) {
    const score = entry === best ? 0 : labels.includes(term) ? 1
      : labels.some(label => (' ' + label + ' ').includes(' ' + term + ' ')) ? 2
      : labels.some(label => partial(label, term)) ? 3
      : words.every(word => partial(tags, word) || labels.some(label => partial(label, word))) ? 4 : null;
    if (score !== null) results.push({ entry, score });
  }
  return results.sort((a, b) => a.score - b.score).slice(0, limit).map(result => result.entry);
}

const ambiguous = /\b(?:the|that|which|where|what|can|could|why|how|do|i|you|me|it|this|would|should|please|help|something|anything|whatever|things?|objects?|scenery|scan|map|scene|just|instead|using|from|with|mit|made|and|und|der|die|das|den|als|wie|was|warum|welche\w*|du|ich|mir|soll\w*|bitte|mich|launch\w*|bounce\w*|katapult\w*|spring\w*|add|create|build|make|put|place|give|generate|write|show|tell|send)\b/;
const unresolved = /\b(?:near|beside|around|next|on|in|by|at|to|behind|above|below|under|over|left|right|links|rechts|am|beim|bei|neben|auf|hinter|vor|unter|ueber|aus)\b/;

function parseItem(text, lookup, translate) {
  const location = placement(text);
  const words = location.text.split(' ');
  const amount = quantities.get(words[0]) ?? (/^\d+$/.test(words[0]) ? Number(words[0]) : null);
  if (amount !== null) {
    if (amount < 1 || amount > 8) throw new Error(countHelp);
    words.shift();
  }
  if (additional.test(words[0])) words.shift();
  const label = words.join(' ');
  const exact = lookup.get(normalize(label));
  let color = null, scale, named = exact;
  // Consume modifiers only up to the longest complete model title.
  // "Tiny red pandas" means tiny instances of the model "Red Panda".
  while (words.length > 1 && !(named?.rank <= 1)) {
    const word = words[0];
    if (sizes.has(word) && scale === undefined) scale = sizes.get(word);
    else if (colorOf(word) && !color) color = colorOf(word);
    else break;
    words.shift();
    named = lookup.get(normalize(words.join(' ')));
  }
  // A full model title can include words like "open", "half", "can" and
  // variant numbers. Never give that exception to an alias or a partial hit.
  const title = named?.rank <= 1 && (words.length > 1 || !gameplay({ text: label }));
  if (!title && unsupportedNumber.test(label)) throw new Error(countHelp);
  if (!label || !title && (invalid.test(label) || action.test(label) || gameplay({ text: label }) ||
      nonDesign.test(label) || ambiguous.test(label) || unresolved.test(label))) return null;
  if (!title && words.some(word => quantities.has(word) || /^\d+$/.test(word))) return null;
  const noun = normalize(words.join(' '));
  const match = lookupModel(noun, lookup, translate);
  const useExact = exact && (!match || exact.rank < match.rank);
  const model = useExact ? exact : match;
  if (!model && (words.some(word => colorOf(word) || sizes.has(word)) ||
      !words.every(word => /^[a-z]{2,}(?:-[a-z]+)*$/.test(word)))) return null;
  const count = amount ?? (model?.plural ? 3 : 1);
  const group = model && { kind: 'asset', assetId: model.entry.id, count, parts: [],
    placement: location.placement ?? 'auto', color: useExact ? null : color, scale: useExact ? 1 : scale ?? 1 };
  return { group, count, label, amount };
}

// Null lets other editors handle questions, designs, gameplay and mixed
// instructions. An empty groups array means a valid search without hits.
export function queryLibrary(text, entries, { bare = false } = {}) {
  if (typeof text !== 'string' || !Array.isArray(entries) || !text.trim() || text.length > 400 ||
      !text.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(text) || containsKey(text)) return null;
  const request = normalizeRequest(text);
  const explicit = /^(?:(?:please|bitte),? )?(?:i(?:['’]?d| would) like|i want|ich m(?:ö|oe?)chte|ich hätte gern) /i.test(text.trim());
  const normalized = fold(request)
    .replace(/,? (?:no questions(?:,? just (?:add|build|do) it)?|keine (?:rueck)?fragen(?:,? einfach (?:hinzufuegen|machen|bauen))?)$/, '')
    .replace(/^(?:mir )?(.+?) (?:hinzufuegen|einfuegen|platzieren|aufstellen|bauen|erstellen)$/, 'add $1')
    .replace(/ (?:hinzu|hin|ein)$/, '')
    .replace(/ (?:to|in|on|into) (?:this|my|the) (?:island|map|scene|level|scan|game)$/, '')
    .replace(/ (?:auf|in) (?:die|der|meine|meiner) (?:map|karte|szene)$/, '')
    .replace(/\b(?:a couple of|a pair of|ein paar) /g, 'two ')
    .replace(/\ba few /g, 'some ');
  if (!add.test(normalized) && ((!bare && !explicit) || text.includes('?'))) return null;
  if (invalid.test(normalized.replace(/\bstop\b/g, '')) || editing.test(normalized)) return null;
  if (/\d[.,]\d|(?:[-−–]|^\+)\s*\d/.test(normalized)) throw new Error(countHelp);
  if (/[^a-z0-9# ,+&-]/.test(normalized)) return null;
  // English words can have an unrelated translation, e.g. German "Bank".
  const translate = !/^(?:add|put|place|insert|create|build|make|design|generate|plant|give|a|an) /.test(request);
  const original = new Map((request.match(/\p{L}+/gu) ?? []).map(word => [fold(word), word]));
  const { lookup } = indexLibrary(entries);
  const groups = [], missing = [];
  let total = 0;
  const items = normalized.split(/\s*,\s*(?:(?:and|und|plus) )?|\s*[+&]\s*| (?:and|und|plus) /)
    .flatMap(item => {
      const raw = item.replace(/^(?:also|auch) /, '');
      if (lookup.get(normalize(raw))?.rank === 0) return raw;
      return raw.replace(add, '').split(/(?<!\bwith|\bmit) (?=(?:a|an|one|another|ein|eine|einen|\d+) )/);
    });
  for (const item of items) {
    const pieces = item.split(/ (?:with|mit) /);
    for (const [index, piece] of pieces.entries()) {
      const parsed = parseItem(piece, lookup, translate);
      if (!parsed) return null;
      const { group, count, label, amount } = parsed;
      // "With trees" can request a group. "With a striped roof" can
      // describe the preceding design and must not place a separate prop.
      if (index && count === 1 && (group || amount || !/s$/.test(label))) return null;
      total += count;
      if (total > 8) throw new Error(countHelp);
      if (group) groups.push(group);
      else missing.push((amount > 1 ? amount + ' ' : '') + label.replace(/[a-z]+/g, word => original.get(word) ?? word));
    }
  }
  const last = groups.at(-1);
  if (last && last.placement !== 'auto' && !missing.length && groups.slice(0, -1).every(group => group.placement === 'auto'))
    for (const group of groups) group.placement = last.placement;
  return { groups, missing };
}
