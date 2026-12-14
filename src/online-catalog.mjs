// These IDs and bounds are also used by saved projects and offline games.
// Live metadata never supplies a fetch URL, model checksum or display label.
import { onlineRows } from './online-rows.mjs';

export const catalogBase = 'https://raw.githubusercontent.com/Hidencod/tge-assets/';
const revision = '910146fb1a9e598f9eafd3bf0fa6ef8294d5f693';
const irregular = new Map([['mouse', 'mice'], ['sheep', 'sheep'], ['deer', 'deer'], ['fish', 'fish'], ['goose', 'geese']]);
function pluralOf(label) {
  return label.replace(/[^ ]+$/, word => {
    if (irregular.has(word)) return irregular.get(word);
    if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + 'ies';
    return word + (/(?:s|x|z|sh|ch)$/.test(word) ? 'es' : 's');
  });
}

export const ONLINE = Object.freeze(onlineRows.map(([pack, slug, sha256, bytes, triangles, scale, width, height, depth, words]) => {
  const key = pack + '/' + slug;
  const full = words || slug.replaceAll('-', ' ');
  const label = full.replace(/ (?:type )?a$/, '').replace(/^(?:animal|vehicle|prop|item) (?=[a-z])/, '');
  const singular = new Set([label, full]);
  const plurals = [...singular].map(pluralOf);
  return Object.freeze({
    id: 'online-' + pack + '-' + slug + '-v1', online: true, key,
    name: label[0].toUpperCase() + label.slice(1), plural: pluralOf(label),
    aliases: [...new Set([...singular, ...plurals])], plurals,
    tags: 'kenney ' + pack.replaceAll('-', ' ') + ' ' + full,
    thumb: 'online-previews/' + pack + '-' + slug + '.webp',
    page: 'https://kenney.nl/assets/' + pack,
    source: catalogBase + revision + '/packs/' + key + '.glb',
    license: 'CC0-1.0', sha256, bytes, triangles, scale,
    parts: [{ shape: 'box', color: '#ffffff', x: 0, y: height / 2, z: 0, width, height, depth }],
  });
}));
