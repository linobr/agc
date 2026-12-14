// See docs/kenney-sources.md. Offline verification by default. Imports stage
// only data files and a JS catalog generated here, never code from a pack.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import { readLocalGlb } from '../src/glb.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values: { check, input, out } } = parseArgs({ options: {
  check: { type: 'boolean' }, input: { type: 'string' }, out: { type: 'string' },
} });
assert(!out || (input && !check), 'Use --check or --input DIR --out DIR.');
const source = input ? resolve(input) : join(root, 'public/kenney');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const revision = '910146fb1a9e598f9eafd3bf0fa6ef8294d5f693';
const packs = [
  'nature-kit', 'furniture-kit', 'hexagon-kit', 'food-kit', 'city-kit-commercial',
  'city-kit-suburban', 'city-kit-roads', 'space-kit', 'survival-kit', 'toy-car-kit',
  'watercraft-kit', 'mini-arcade',
];
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const idOf = (pack, slug) => 'kenney-' + pack + '-' + slug + '-v1';

// Keep the first lettered variant of each model. Do not index connectors,
// modular construction parts, track systems, characters or weaponry.
function eligible(slug, size) {
  return size <= 140000 && !/-(?:type-)?[b-z]$/.test(slug) &&
    !/(?:^|-)(?:archery|weapon|turret|knife|tool|character|rocket|gambling)(?:-|$)/.test(slug) &&
    !/^(?:cliff-|bridge-(?:center|side)-|crops-|corridor|pipe-|platform-|monorail-|terrain-|track|supports|unit-wall|structure-|metal-panel|debris-|tile-|low-detail-|detail-|item-|wheel-|electricity-side|electricity-wires|floor|wall)/.test(slug) &&
    !/^road-(?!sign|bridge|straight|crossing|roundabout)/.test(slug) &&
    !/^(?:river|path)-intersection/.test(slug);
}

async function candidates() {
  if (!input) {
    return (await readdir(source)).filter(file => file.endsWith('.glb')).map(file => {
      const pack = packs.find(p => file.startsWith('kenney-' + p + '-'));
      const slug = file.slice(('kenney-' + pack + '-').length, -7);
      assert(pack && slugPattern.test(slug) && file === idOf(pack, slug) + '.glb', file);
      return { pack, slug, file };
    });
  }
  const bytes = await readFile(join(source, 'catalog.json'));
  assert.equal(digest(bytes), '4ffb068b9f1fe7ef1f994adfe0e1663f465e63da6c9f7d344d1200d7ca6219ef');
  const catalog = JSON.parse(bytes);
  return packs.flatMap(pack => {
    const item = catalog.packs.find(p => p.id === pack);
    assert(item && item.author === 'Kenney' && item.license === 'CC0-1.0' &&
      item.url === 'https://kenney.nl/assets/' + pack, pack);
    return item.models.flatMap(({ id, file, size }) => {
      const slug = id.slice(pack.length + 1);
      assert(slugPattern.test(slug) && id === pack + '/' + slug && file === 'packs/' + id + '.glb', id);
      return eligible(slug, size) ? [{ pack, slug, file, size }] : [];
    });
  });
}

// Some older kits encode word boundaries only in camelCase scene-node names.
function wordsFor(slug, json) {
  const plain = text => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = json.nodes.map(n => n.name?.replace(/\(Clone\)$/, ''))
    .find(n => n && plain(n) === plain(slug));
  return (name || slug).replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const models = [];
for (const { pack, slug, size, file } of await candidates()) {
  const id = idOf(pack, slug);
  assert(id.length <= 64, id);
  const bytes = await readFile(join(source, file));
  // Some mirrored GLBs have a few more or fewer bytes of padding than
  // listed. The imported bytes themselves are covered by the pin below.
  if (size) assert(Math.abs(bytes.length - size) <= 8, id);
  assert(eligible(slug, bytes.length), id);
  // Two Unity exports list the child of an identity transform as scene root.
  // Restore the true root in place. All transforms, indices and binary data stay intact.
  if (input && (pack === 'nature-kit' || pack === 'space-kit')) {
    const chunk = bytes.subarray(20, 20 + bytes.readUInt32LE(12));
    const metadata = JSON.parse(chunk);
    assert.deepEqual(metadata.nodes[0], {
      children: [1], name: 'tmpParent', translation: [0,0,0], rotation: [0,0,0,1], scale: [1,1,1],
    });
    assert.deepEqual(metadata.scenes, [{ nodes: [1] }]);
    const label = '"scenes":[{"nodes":[';
    const offset = chunk.indexOf(label);
    assert(offset > 0 && chunk[offset + label.length] === 49, id);
    chunk[offset + label.length] = 48;
  }
  const json = readLocalGlb(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const words = wordsFor(slug, json);
  if (json.animations?.length || json.skins?.length || / [b-z]( |$)/.test(words)) continue;
  assert(!(json.images || []).some(i => i.uri) && !json.buffers.some(b => b.uri), id);
  assert((json.extensionsUsed || []).every(name =>
    ['KHR_texture_transform', 'KHR_materials_unlit'].includes(name)), id);
  models.push({ id, pack, slug, words, bytes, hash: digest(bytes) });
}
models.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
assert(models.length && new Set(models.map(m => m.id)).size === models.length);

// Measure fully decoded geometry using the same loader and resource policy as AGC.
const entry = join(root, 'virtual-kenney-inspector.js');
const bundle = await build({
  root, configFile: false, publicDir: false, logLevel: 'error',
  plugins: [{
    name: 'kenney-inspector',
    resolveId(id) { if (id === entry) return entry; },
    load(id) {
      if (id === entry) return `export { Box3, Vector3, LoadingManager } from 'three';
        export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
        export { localGlbResourceURL } from './src/glb.js';`;
    },
  }],
  build: { write: false, lib: { entry, formats: ['iife'], name: 'Inspector' } },
});

async function measure(encoded) {
  const { Box3, Vector3, LoadingManager, GLTFLoader, localGlbResourceURL } = globalThis.Inspector;
  const manager = new LoadingManager().setURLModifier(localGlbResourceURL);
  let failed = false;
  manager.onError = () => { failed = true; };
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const { scene } = await new GLTFLoader(manager).parseAsync(bytes.buffer, '');
  const size = new Box3().setFromObject(scene, true).getSize(new Vector3()).toArray();
  if (failed || !size.every(Number.isFinite)) throw new Error('Texture or bounds error.');
  let triangles = 0;
  const resources = new Set();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes } = mesh.geometry;
    const count = (index ?? attributes.position).count;
    if (count % 3) throw new Error('Invalid mesh triangle count.');
    triangles += count / 3;
    resources.add(mesh.geometry);
    for (const material of [mesh.material].flat()) {
      resources.add(material);
      for (const property of Object.values(material)) if (property?.isTexture) resources.add(property);
    }
  });
  for (const resource of resources) {
    resource.dispose();
    if (resource.isTexture) resource.image?.close?.();
  }
  if (Math.min(...size) < .001 || !triangles) return null;
  const [width, height, depth] = size;
  // Preserve relative sizes for most props. Make tiny props visible in scans.
  const scale = Math.min(1.7 / width, 1.7 / depth, 2.5 / height, Math.max(1.6, .42 / Math.max(...size)));
  return [triangles, scale, ...size.map(v => Math.ceil(v * scale * 1e6) / 1e6)];
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({ content: [bundle].flat()[0].output[0].code });
  for (const model of models) {
    try {
      model.geometry = await page.evaluate(measure, model.bytes.toString('base64'));
    } catch (error) { throw new Error(model.id, { cause: error }); }
  }
} finally { await browser.close(); }
const accepted = models.filter(m => m.geometry);
const total = accepted.reduce((sum, m) => sum + m.bytes.length, 0);
const pin = digest(accepted.map(m => m.id + ' ' + m.hash).join('\n'));
console.log(accepted.length, 'models,', total, 'bytes. Manifest SHA-256', pin);
assert.equal(pin, 'b4278175c48393a6712aa28c93d1c3272b9ac4d957f7ea266cd99099d6763c0b',
  'The imported model set or GLB bytes have changed. Review before upgrading.');

// Model labels start with the source names. Normalize vendor abbreviations,
// material adjectives and noun-first ordering for natural-language search.
const labels = {
  'building type': 'house', 'bathroom mirror': 'mirror',
  'lamp wall': 'wall lamp', 'chair desk': 'desk chair',
  'vehicle racer': 'racing car', 'vehicle speedster': 'sports car',
  'vehicle vintage racer': 'vintage racing car', 'vehicle drag racer': 'drag racer',
  'vehicle racer low': 'low racing car', 'vehicle monster truck': 'monster truck',
  'vehicle truck': 'truck', 'vehicle suv': 'suv',
  'boat house': 'houseboat', 'boat sail': 'sailboat', 'boat speed': 'speedboat',
  'boat row': 'rowboat', 'boat tow': 'towboat', 'boat tug': 'tugboat',
  'boat fishing': 'fishing boat', 'ship cargo': 'cargo ship',
  'glass wine': 'wine glass', 'cake birthday': 'birthday cake', 'cup coffee': 'coffee cup',
  'cup tea': 'tea cup', 'lollypop': 'lollipop', 'maki vegetable': 'vegetable maki',
  'lamp round floor': 'round floor lamp', 'lamp square floor': 'square floor lamp',
  'lamp round table': 'round table lamp', 'lamp square table': 'square table lamp',
  'lamp square ceiling': 'square ceiling lamp', 'lounge sofa': 'sofa',
  'table coffee': 'coffee table', 'stool bar': 'bar stool', 'bed bunk': 'bunk bed',
  'sign highway': 'highway sign', 'road sign stop': 'stop sign', 'road sign street': 'street sign',
  'road sign warning': 'warning sign', 'road straight': 'road segment', 'plant bush': 'bush',
  'river straight': 'river segment', 'path straight': 'path segment', 'rock crystals': 'crystal rock',
  'craft cargo': 'cargo spaceship', 'craft speeder': 'space speeder', 'craft racer': 'space racer',
  'craft miner': 'mining spaceship',
};
function english(pack, words) {
  let text = words.replace(/ a\b/g, '').replace(/\bdefault\b ?/g, '').trim()
    .replace(/^ground /, '').replace(/^(?:unit|building|crop|resource|utensil|machine) (?!type)/, '')
    .replace(/^kitchen (?=fridge|microwave|stove|coffee machine|blender)/, '')
    .replace('advocado', 'avocado').replace('musterd', 'mustard').replace('chopstic ', 'chopstick ')
    .replace('cream cne', 'cream cone').replace('wholer', 'whole').replace('leafs', 'leaves')
    .replace('darkh', 'dark').replace(/(\d)x (\d)/, '$1x$2');
  if (pack === 'hexagon-kit' && (text === 'house' || text === 'tree') && words.startsWith('unit ')) return 'miniature ' + text;
  if (pack === 'hexagon-kit') {
    if (words.startsWith('building ')) return text + ' tile';
    if (words === 'bridge') return 'hexagonal bridge';
    if (words === 'river straight') return 'hexagonal river tile';
  }
  const adjectives = [];
  const suffix = / (small|large|tall|short|narrow|wide|low|long|double|single|round|square|flat|straight|curved|half|open|closed|empty|old|detailed|vintage|modern|basic|dark|red|blue|purple|yellow|fortified|raw|cooked|damaged|broken)$/;
  while (!Object.hasOwn(labels, text) && suffix.test(text)) {
    adjectives.push(text.match(suffix)[1]);
    text = text.replace(suffix, '');
  }
  const name = labels[text] || text
    .replace(/^(tree|bridge|path|fence|table|bottle|log) (wood|stone|pine|palm|oak|glass|oil|ketchup|mustard|planks|stack)$/, '$2 $1')
    .replace(/^wood /, 'wooden ').replace(/^(tree|oak tree|pine tree) (fall|autumn)$/, 'autumn $1')
    .replace(/^(?:tree) (oak|pine|palm) (fall|autumn)$/, 'autumn $1 tree');
  return [...adjectives, name].join(' ');
}

// Optional synonyms and translations improve discovery. They never create
// catalog entries or select a model to download or place.
const synonyms = {
  'racing car': ['car', 'race car', 'racecar'], 'sports car': ['sportscar'],
  'river segment': ['river', 'river section', 'stream'], 'road segment': ['road', 'street'],
  'path segment': ['path'], 'wooden bridge': ['bridge', 'wood bridge'],
  'cargo spaceship': ['spaceship', 'spacecraft'], 'cargo ship': ['freighter'],
  'sailboat': ['boat', 'sailing boat'], 'round floor lamp': ['lamp', 'floor lamp'],
  'round table lamp': ['table lamp'], 'fridge': ['refrigerator'], 'sofa': ['couch'],
  'open bookcase': ['bookshelf', 'bookcase'], 'modern television': ['tv', 'television'],
  'potted plant': ['plant'], 'tent': ['camping tent'],
  'red flower': ['flower'], 'campfire pit': ['campfire'], 'street sign': ['road sign'],
  'curved light': ['streetlight', 'street lamp'], 'burger': ['hamburger'],
  'grass forest': ['forest'], 'stone mountain': ['mountain'], 'water island': ['island'],
};
const translations = {
  house: 'haus häuser', building: 'gebäude gebäude', skyscraper: 'wolkenkratzer wolkenkratzer',
  bridge: 'brücke brücken', river: 'fluss flüsse', tree: 'baum bäume', 'pine tree': 'kiefer kiefern',
  'oak tree': 'eiche eichen', 'palm tree': 'palme palmen', bush: 'busch büsche', flower: 'blume blumen',
  plant: 'pflanze pflanzen', rock: 'felsen felsen', stone: 'stein steine', tent: 'zelt zelte',
  fence: 'zaun zäune', mushroom: 'pilz pilze', campfire: 'lagerfeuer lagerfeuer', car: 'auto autos',
  road: 'strasse strassen', street: 'straße straßen', boat: 'boot boote', ship: 'schiff schiffe',
  sailboat: 'segelboot segelboote', chair: 'stuhl stühle', desk: 'schreibtisch schreibtische',
  table: 'tisch tische', bench: 'sitzbank bänke', lamp: 'lampe lampen', mirror: 'spiegel spiegel',
  bed: 'bett betten', pillow: 'kissen kissen', television: 'fernseher fernseher', speaker: 'lautsprecher lautsprecher',
  fridge: 'kühlschrank kühlschränke', trashcan: 'mülleimer mülleimer', shower: 'dusche duschen',
  tower: 'turm türme', castle: 'burg burgen', sign: 'schild schilder', 'traffic light': 'ampel ampeln',
  box: 'kiste kisten', barrel: 'fass fässer', gate: 'tor tore', bucket: 'eimer eimer',
  spaceship: 'raumschiff raumschiffe', astronaut: 'astronaut astronauten', meteor: 'meteorit meteoriten',
  apple: 'apfel äpfel', banana: 'banane bananen', carrot: 'karotte karotten', cake: 'kuchen kuchen',
  fish: 'fisch fische', egg: 'ei eier', bottle: 'flasche flaschen', pumpkin: 'kürbis kürbisse',
};
function labelsFor({ pack, words }) {
  const name = english(pack, words);
  const base = [name, ...(synonyms[name] || [])];
  const alias = new Set(base.slice(1));
  if (name.endsWith(' tile')) alias.add(name.slice(0, -5));
  const german = [...new Set([...base, ...alias])].flatMap(n => translations[n] ? [translations[n]] : []);
  return [name, [...alias], german];
}

// Prefer full-sized props from dedicated kits over tabletop miniatures.
const rows = [...accepted].sort((a, b) => packs.indexOf(a.pack) - packs.indexOf(b.pack)).map(m => [
  m.pack, m.slug, m.hash, m.bytes.length, ...m.geometry, ...labelsFor(m),
]);
const catalog = `// Generated by scripts/import-kenney.mjs. See docs/kenney-sources.md for CC0 sources.
// Pack, slug, SHA-256, bytes, triangles, scale, grounded width/height/depth, label, synonyms, translations.
const rows = [
${rows.map(row => '  ' + JSON.stringify(row)).join(',\n')}
];

const irregular = { shelf:'shelves', bookshelf:'bookshelves', leaf:'leaves', loaf:'loaves',
  tomato:'tomatoes', potato:'potatoes', cactus:'cacti', fish:'fish', sheep:'sheep', mouse:'mice', spacecraft:'spacecraft' };
function pluralOf(label) {
  return label.replace(/[^ ]+$/, word => {
    if (Object.hasOwn(irregular, word)) return irregular[word];
    if (/(?:ies|es|rs|ks|ds|ts|ps|ns|fs|gs|ls|ms)$/.test(word)) return word;
    if (/[^aeiou]y$/.test(word)) return word.slice(0,-1) + 'ies';
    return word + (/(?:s|x|z|sh|ch)$/.test(word) ? 'es' : 's');
  });
}
export const KENNEY = rows.map(([pack,slug,sha256,bytes,triangles,scale,width,height,depth,label,synonyms,german]) => {
  const id = 'kenney-' + pack + '-' + slug + '-v1';
  const name = label[0].toUpperCase() + label.slice(1);
  const singular = [label, ...synonyms];
  const plural = pluralOf(label);
  const plurals = new Set(singular.map(pluralOf));
  for (const pair of german) {
    const [one, many] = pair.split(' ');
    singular.push(one);
    if (many !== one) plurals.add(many);
  }
  return {
    id, name, plural, aliases: [...new Set([...singular, ...plurals])], plurals: [...plurals],
    tags: ('kenney ' + pack + ' ' + slug).replaceAll('-', ' '),
    page: 'https://kenney.nl/assets/' + pack,
    source: 'https://raw.githubusercontent.com/Hidencod/tge-assets/${revision}/packs/' + pack + '/' + slug + '.glb',
    license: 'CC0-1.0', file: 'kenney/' + id + '.glb', sha256, bytes, triangles, scale,
    parts: [{ shape: 'box', color: '#ffffff', x: 0, y: height / 2, z: 0, width, height, depth }],
  };
});
`;

if (out) {
  const dir = resolve(out, 'public/kenney');
  await mkdir(dir, { recursive: true });
  await mkdir(resolve(out, 'src'), { recursive: true });
  for (const model of accepted) await writeFile(join(dir, model.id + '.glb'), model.bytes);
  await writeFile(resolve(out, 'src/kenney-catalog.mjs'), catalog);
} else {
  assert.equal(await readFile(join(root, 'src/kenney-catalog.mjs'), 'utf8'), catalog, 'Stale catalog.');
  assert.equal((await readdir(join(root, 'public/kenney'))).filter(n => n.endsWith('.glb')).length, accepted.length);
}
