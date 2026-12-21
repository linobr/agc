import { bridgeCount, isBridgeDesign } from './bridge.js';
import { riverCount, isRiverDesign } from './river.js';
import { ALL_MODELS, assetById } from './asset-catalog.mjs';
import { containsKey, sceneryKinds } from './prompt-plan.mjs';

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

const fold = text => text.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/['’]/g, '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[‐‑]/g, '-');
export { names as presetNames, fold as foldScenery };

export function customName(parts) {
  if (isBridgeDesign(parts)) return 'Bridge';
  if (isRiverDesign(parts)) return 'River';
  return 'Custom object';
}

export function sceneryName(item, index) {
  if(item.kind==='item') return item.label+' '+(index+1);
  const kind = item.kind === 'asset' ? assetById(item.assetId).name :
    item.kind === 'custom' ? customName(item.parts) : item.kind[0].toUpperCase() + item.kind.slice(1);
  return kind + ' ' + (index + 1);
}

// Resolve the same words for creation, follow-ups, gameplay and positioning.
// Only a small set of category words can stand for a more specific model.
// Search tags like "beach" or "night" do not identify an existing object.
const categories = {
  tree: 'baum', baum: 'tree', tower: 'turm', turm: 'tower', boat: 'boot', boot: 'boat',
};
const models = ALL_MODELS.map(({ id, name, aliases, tags = '' }) => ({
  id, aliases: [name.toLowerCase(), ...aliases].map(fold), tags: tags.split(' '),
  family: name.toLowerCase().match(/^(?:small|miniature|compact|tiny) (.+)$/)?.[1],
}));

const modelIds = new Map();
for (const { id, aliases } of models) {
  for (const alias of new Set(aliases)) {
    if (!modelIds.has(alias)) modelIds.set(alias, []);
    modelIds.get(alias).push(id);
  }
}

export function sceneryReference(text) {
  if (typeof text !== 'string' || text.length > 100 || containsKey(text)) return null;
  const label = text.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')
    .replace(/^(?:the|my|this|that|der|die|das|dem|den|des|mein(?:e[nmrs]?)?|dies(?:e[nmrs]?)?) /, '');
  const match = label.match(/^([\p{L}\d -]+?)(?: #?(\d{1,2}))?$/u);
  if (!match) return null;
  // Model names can contain digits. Only interpret a trailing number as
  // the scene index when the full label is not already a catalog name.
  const number = match[2] === undefined || modelIds.has(fold(label)) ? undefined : Number(match[2]);
  const literal = fold(number === undefined ? label : match[1]);
  const noun = modelIds.has(literal) ? literal : literal
    .replace(/^(?:park bench|street lamp|pine tree)(?:es|s)?$/, word => word.split(' ')[1])
    .replace(/^(?:lamp posts?|street lights?)$/, word => word.replace(' ', ''));
  const design = bridgeCount(noun) ? 'Bridge' : riverCount(noun) ? 'River' : null;
  const kind = names.get(noun)?.kind ??
    (['custom object', 'eigenes objekt', 'eigenen objekt'].includes(noun) ? 'custom' : null);
  const exact = modelIds.get(noun)?.slice() ?? [];
  const category = Object.hasOwn(categories, noun) ? [noun, categories[noun]] : [];
  const related = models.filter(model => model.family === noun || (kind && model.family === kind) || category.some(word => model.tags.includes(word) ||
    model.aliases.some(alias => alias.endsWith(' ' + word) ||
      (['baum', 'turm', 'boot'].includes(word) && alias.endsWith(word))))).map(model => model.id);
  if (!design && !kind && !exact.length && !related.length) return null;
  return { label, number, kind, exact, related, ...(design && { design }) };
}

export function resolveScenery(reference, scenery = [], chosenId) {
  const ref = typeof reference === 'string' ? sceneryReference(reference) : reference;
  if (!ref) throw new Error('Which object? Use its name and number from Scene objects.');
  // A precise name wins over a category. Never move the palm when a plain
  // Tree is present, even if the palm was the last object selected.
  let candidates = scenery.filter(item => item.kind === ref.kind ||
    item.kind === 'custom' && ref.design === customName(item.parts) ||
    item.kind === 'asset' && ref.exact.includes(item.assetId));
  if (!candidates.length)
    candidates = scenery.filter(item => item.kind === 'asset' && ref.related.includes(item.assetId));
  const selected = chosenId ?? ref.selectedId;
  if (selected != null) candidates = candidates.filter(item => item.id === selected);
  if (ref.number !== undefined)
    candidates = candidates.filter(item => item === scenery[ref.number - 1]);
  if (!candidates.length)
    throw new Error('No placed object matches “' + ref.label + '”. Check the number in Scene objects or add it first.');
  if (candidates.length > 1) {
    const choices = candidates.map(item => {
      const index = scenery.indexOf(item);
      return { id: item.id, name: sceneryName(item, index), index };
    });
    const examples = choices.slice(0, 3).map(choice => '“' + choice.name + '”');
    const error = new Error('Which one? Use the number shown in Scene objects, for example ' + examples.join(', ') + '.');
    error.choices = choices;
    throw error;
  }
  return candidates[0];
}

// A trailing, recognized anchor applies to the whole object list. Strip it
// from a custom design so the provider only receives the requested geometry.
// AGC resolves the reference against the scene again when placing a preview.
export function relativeRequest(text) {
  if (!text || text.length > 400 || containsKey(text)) return null;
  // A chat fallback must not silently move the whole list to the last
  // location when the user gave different objects different anchors.
  const clauses = text.split(/[,;+.?!]|\s+(?:and|und|plus)\s+/i);
  if (clauses.filter(clause => relativeTail(clause)).length > 1)
    throw new Error('Choose one location for these objects. You can add more in a second preview.');
  return relativeTail(text);
}

function relativeTail(text) {
  const match = text.trim().match(/,?\s+(?:next to|beside|near|close to|by|around|neben|direkt neben|bei|beim|nahe|in der n(?:ä|ae)he von|in der n(?:ä|ae)he)\s+([\p{L}\d# -]{1,100}?)(?: (?:ein|hinzu|hin|einf(?:ü|ue)gen|hinzuf(?:ü|ue)gen|platzieren|aufstellen))?(?:,? (?:please|bitte))?[.!?]*$/iu);
  if (!match || !match.index) return null;
  const design = text.trim().slice(0, match.index);
  // Gameplay landmarks and surface picks have separate resolution rules.
  // In mixed requests only the clause attached to this location matters.
  const tail = fold(design.toLowerCase().split(/[,;+.]|\s+(?:and|und|plus)\s+/).at(-1));
  if (/\b(?:guards?|sentr(?:y|ies)|enemies|enemy|chasers?|patrols?|checkpoints?|gems?|coins?|stars?|chests?|goals?|jump[ -]?pads?|launch[ -]?pads?|bounce[ -]?pads?|(?:launch|bounce|boost|catapult)\w*|gegn\w*|wachen?|wae?chter|kontrollpunkt\w*|sterne?|muenzen?|kristall\w*|ziel\w*|sprung\w*|katapultier\w*)\b/.test(tail))
    return null;
  const relative = sceneryReference(match[1].replace(/^(?:a|an|ein(?:e[nmrs]?)?) /i, ''));
  // A model named Start or Bridge must not shadow a map location.
  // Its numbered scene label still addresses the placed object.
  if (!relative || relative.number === undefined &&
      (relative.design === 'Bridge' || /^(?:start|spawn|goal|finish|ziel)$/.test(relative.label))) return null;
  return { design, relative };
}
