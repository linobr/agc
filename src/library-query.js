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
    const tags = Array.isArray(entry.tags) ? strings(entry.tags).join(' ') : entry.tags;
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
  const direct = lookup.get(noun);
  if (direct?.rank <= 1 || !translate) return direct;
  const translation = presetNames.get(noun);
  const result = translation && lookup.get(translation.kind);
  // Prefer an exact translated category over a loose alias for a specific
  // variant. A supplied exact name always takes precedence.
  if (!result || direct && direct.rank <= result.rank) return direct;
  return { ...result, plural: translation.count > 1 };
}

// Suggest a close spelling only in the manual picker. A single insertion,
// deletion, replacement or letter swap never authorizes automatic placement.
function closeSpelling(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length < b.length) [a, b] = [b, a];
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i + 1) === b.slice(i);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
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
  if (!results.length && term.length >= 5 && /^[a-z ]+$/.test(term)) {
    for (const { entry, labels } of models) {
      if (labels.some(label => closeSpelling(term, label))) results.push({ entry, score: 5 });
      if (results.length >= limit) break;
    }
  }
  return results.sort((a, b) => a.score - b.score).slice(0, limit).map(result => result.entry);
}

const ambiguous = /\b(?:too|only|itself|there|here|becomes?|modify|the|that|which|where|what|can|could|why|how|do|i|you|me|it|this|would|should|please|help|something|anything|whatever|things?|objects?|scenery|scan|map|scene|just|instead|using|from|with|mit|made|and|und|der|die|das|den|als|wie|was|warum|welche\w*|du|ich|mir|soll\w*|bitte|mich|launch\w*|bounce\w*|katapult\w*|spring\w*|add|create|build|make|put|place|give|generate|write|show|tell|send)\b/;
const unresolved = /\b(?:daneben|darauf|dorthin|dort|hier|dahinter|near|beside|around|next|on|in|by|at|to|behind|above|below|under|over|left|right|links|rechts|am|beim|bei|neben|auf|hinter|vor|unter|ueber|aus)\b/;

// Don't downgrade a requested gameplay change to an unknown model name.
// Complete catalog titles containing these words are still unambiguous.
const effect = /\b(?:gravity|speed|health|damage|jumps?|higher|lower|increase|decrease|reduce|boost|double|triple|everyone|everything|schwerkraft|geschwindigkeit|hoeher|erhoehe?|verringere?|schnell\w*|spruenge|alle[sr]?)\b|^(?:set|adjust|configure|keep|let|allow|tune|enable|disable|slow down|stelle? ein) /;

// Recognize complete titles in a locally shipped index, even if the model
// isn't available. Never use tags or loose aliases to relax command parsing.
// A leading action or a standalone gameplay noun still belongs to the editor.
function catalogTitle(text, vocabulary) {
  if (!vocabulary) return;
  const words = text.split(' ');
  if (quantities.has(words[0]) || /^\d+$/.test(words[0])) words.shift();
  const noun = words.join(' ');
  const model = vocabulary.get(normalize(noun));
  if (!model || model.rank > 1 || action.test(words[0]) || editing.test(words[0]) ||
      effect.test(words[0] + ' ') || ambiguous.test(words[0]) || nonDesign.test(noun) ||
      words.length === 1 && gameplay({ text: noun })) return;
  return model;
}

function parseItem(text, lookup, translate, vocabulary) {
  // A final "left" may be part of a model name, not a placement command.
  const complete = catalogTitle(text, vocabulary);
  const location = complete ? { text } : placement(text);
  const known = complete || catalogTitle(location.text, vocabulary);
  if (!known && editing.test(text)) return null;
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
  const title = known || named?.rank <= 1 && (words.length > 1 || !gameplay({ text: label }));
  if (!title && effect.test(label)) return null;
  if (!label || !title && (invalid.test(label) || action.test(label) || gameplay({ text: label }) ||
      nonDesign.test(label) || ambiguous.test(label) || unresolved.test(label))) return null;
  if (!title && unsupportedNumber.test(label)) throw new Error(countHelp);
  if (!title && words.some(word => quantities.has(word) || /^\d+$/.test(word))) return null;
  const noun = normalize(words.join(' '));
  const match = lookupModel(noun, lookup, translate);
  const useExact = exact && (!match || exact.rank < match.rank);
  const model = useExact ? exact : match;
  if (!model && !known && (words.some(word => colorOf(word) || sizes.has(word)) ||
      !words.every(word => /^[a-z]{2,}(?:-[a-z]+)*$/.test(word)))) return null;
  const count = amount ?? ((model ?? known)?.plural ? 3 : 1);
  const group = model && { kind: 'asset', assetId: model.entry.id, count, parts: [],
    placement: location.placement ?? 'auto', color: useExact ? null : color, scale: useExact ? 1 : scale ?? 1 };
  return { group, count, label, amount, location: location.placement };
}

// Null lets other editors handle questions, designs, gameplay and mixed
// instructions. An empty groups array means a valid search without hits.
// A fallback catalog is indexed lazily. Never let its vocabulary change
// the list structure or replace an accepted match in the primary catalog.
export function queryLibrary(text, entries, { bare = false, fallback, vocabulary } = {}) {
  if (typeof text !== 'string' || !Array.isArray(entries) || !text.trim() || text.length > 400 ||
      !text.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(text) || containsKey(text)) return null;
  const request = normalizeRequest(text);
  const explicit = /^(?:(?:please|bitte),? )?(?:i(?:['’]?d| would) like|i want|ich m(?:ö|oe?)chte|ich h(?:ä|ae?)tte gerne?) /i.test(text.trim());
  // Strip only affirmative list conventions. Negations, instructions,
  // mixed game changes and conditions continue to the ordinary planner.
  const normalized = fold(request)
    .replace(/^ich haette gerne? /, '')
    .replace(/,? (?:no questions(?:,? just (?:add|build|do) it)?|keine (?:rueck)?fragen(?:,? einfach (?:hinzufuegen|machen|bauen))?)$/, '')
    .replace(/,? (?:if available|if you have (?:it|them)|falls vorhanden|sofern verfuegbar)$/, '')
    .replace(/^(?:mir )?(?:bitte )?(.+?) (?:hinzufuegen|einfuegen|platzieren|aufstellen|bauen|erstellen)$/, 'fuege $1')
    .replace(/ (?:hinzu|hin|ein)$/, '')
    .replace(/ (?:to|in|on|into) (?:this|my|the) (?:island|map|scene|level|scan|game)$/, '')
    .replace(/ (?:auf|in) (?:die|der|den|dem|meine[nrm]?) (?:map|karte|szene|insel|scan|spiel)$/, '')
    .replace(/ (?:from (?:the |your |a )?(?:public )?(?:3d )?(?:model |object )?(?:library|libraries)|aus (?:der|den) (?:3d[ -])?(?:modell|objekt)?bibliothek(?:en)?)(?=$|,| (?:and|und|sowie) )/g, '')
    .replace(/^(add|insert|place|put|fuege|platziere)(?: (?:these|the following|folgende) (?:models|objects|items|modelle|objekte))?:\s*/, '$1 ')
    .replace(/^(?:spawn(?! (?:point|position|location)\b)|include) /, 'add ')
    .replace(/\b(?:a couple of|a pair of|ein paar) /g, 'two ')
    .replace(/\ba few /g, 'some ')
    .replace(/\b(\d+)\s*[x×] /g, '$1 ')
    .replace(/\b(?:as well as|sowie)\b/g, 'and')
    .replace(/(?:\s*;\s*|\. (?=(?:add|place|put|build|insert|fuege|platziere) ))/g, ', ')
    .replace(/^(fuege?|stelle?|setze?|platziere?|baue?|erstelle?|gib) (?:mir )?(?:bitte )?noch /, '$1 ')
    .replace(/ (?:hinzu|ein)(?= und (?:stelle?|fuege?|platziere?|setze?) )/g, '')
    .replace(/(\bstelle? .+?) auf(?= und |,|$)/g, '$1');
  if (!add.test(normalized) && ((!bare && !explicit) || text.includes('?'))) return null;
  if (invalid.test(normalized.replace(/\bstop\b/g, ''))) return null;
  if (/\d[.,]\d|(?:[-−–]|^\+)\s*\d/.test(normalized)) throw new Error(countHelp);
  if (/[^a-z0-9# ,+&-]/.test(normalized)) return null;
  // English words can have an unrelated translation, e.g. German "Bank".
  const translate = !/^(?:add|put|place|insert|create|build|make|design|generate|plant|give|spawn|include|a|an)[ :]/.test(request);
  const original = new Map((request.match(/\p{L}+/gu) ?? []).map(word => [fold(word), word]));
  const { lookup } = indexLibrary(entries);
  const titles = Array.isArray(vocabulary) ? indexLibrary(vocabulary).lookup : null;
  const groups = [], missing = [];
  let fallbackLookup;
  let total = 0, lastPlacement, shareLocation = !/[.;]/.test(request);
  const items = normalized.split(/\s*,\s*(?:(?:and|und|plus) )?|\s*[+&]\s*| (?:and|und|plus) /)
    .flatMap(item => {
      const raw = item.replace(/^(?:also|auch|dazu) /, '');
      if (lookup.get(normalize(raw))?.rank === 0) return raw;
      const subject = raw.replace(add, '').replace(/ (?:too|as well)$/, '');
      if (titles && (catalogTitle(subject, titles) || catalogTitle(placement(subject).text, titles))) return subject;
      return subject.split(/(?<!\bwith|\bmit) (?=(?:a|an|one|another|two|three|four|five|six|seven|eight|ein|eine|einen|zwei|drei|vier|fue?nf|sechs|sieben|acht|\d+) )/);
    });
  for (const item of items) {
    const pieces = item.split(/ (?:with|mit) /);
    for (const [index, piece] of pieces.entries()) {
      let parsed = parseItem(piece, lookup, translate, titles);
      if (!parsed) return null;
      if (!parsed.group && Array.isArray(fallback) && fallback.length) {
        fallbackLookup ??= indexLibrary(fallback).lookup;
        const alternative = parseItem(piece, fallbackLookup, translate, titles);
        if (alternative?.group) parsed = alternative;
      }
      const { group, count, label, amount } = parsed;
      // "With trees" can request a group. "With a striped roof" can
      // describe the preceding design and must not place a separate prop.
      if (index && count === 1 && (group || amount || !/s$/.test(label))) return null;
      if (lastPlacement) shareLocation = false;
      lastPlacement = parsed.location;
      total += count;
      if (total > 8) throw new Error(countHelp);
      if (group) groups.push(group);
      else missing.push((amount > 1 ? amount + ' ' : '') + label.replace(/[a-z]+/g, word => original.get(word) ?? word));
    }
  }
  // A trailing location can belong to a missing model. Keep the shared
  // placement on the available items, without overwriting explicit choices.
  if (lastPlacement && shareLocation)
    for (const group of groups) group.placement = lastPlacement;
  return { groups, missing };
}
