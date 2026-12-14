// No network by default. See docs/cozy-sources.md for the staged import procedure.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  check: { type: 'boolean' }, index: { type: 'string' }, input: { type: 'string' },
  download: { type: 'boolean' }, out: { type: 'string' },
} });
const out = values.out && resolve(values.out);
assert(!out || (out !== resolve(root) && !values.check), 'Use a separate staging directory for --out.');
assert(!values.index || out, '--index requires --out DIR.');
assert(!values.download || (out && !values.input), '--download requires --out DIR without --input.');
const maxBytes = 1_150_000, maxTriangles = 15_000;
const kits = new Set(['cozy-buildings', 'cozy-nature', 'cozy-terrain']);
const base = JSON.parse(await readFile(join(root, 'scripts/library-sources.json'), 'utf8'));
const existing = new Set(base.map(pin => pin.page));
const pins = await readFile(join(root, 'src/cozy-catalog.mjs'), 'utf8').catch(error => {
  if (error.code !== 'ENOENT' || !values.index) throw error;
});
const previous = pins ? (await import('../src/cozy-catalog.mjs')).COZY : [];
const digests = new Map(previous.map(pin => [pin.id, pin.sha256]));

// Apply language rules to catalog text, independent of vendor IDs. Keep topic tags
// for browsing. Using all of them as exact names would turn e.g. "car" into a car wash.
const variants = word => [word, word.replaceAll('ü', 'ue').replaceAll('ö', 'oe')
  .replaceAll('ä', 'ae').replaceAll('ß', 'ss')];
function pluralize(word) {
  if (word.endsWith('leaf')) return word.slice(0, -1) + 'ves';
  if (word.endsWith('s')) return word;
  if (/(ch|sh|x|z)$/.test(word)) return word + 'es';
  if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + 'ies';
  return word + 's';
}
const inflections = new Map(Object.entries({
  baum: 'bäume', haus: 'häuser', berg: 'berge', block: 'blöcke', werk: 'werke',
  pfad: 'pfade', stamm: 'stämme', fluss: 'flüsse', vorsprung: 'vorsprünge',
  see: 'seen', strand: 'strände', insel: 'inseln', bogen: 'bögen', segment: 'segmente',
  terminal: 'terminals', kino: 'kinos', museum: 'museen', blitz: 'blitze', fahrt: 'fahrten',
  hain: 'haine', stumpf: 'stümpfe', set: 'sets', ung: 'ungen', it: 'iten',
}));
function namesFor({ name, slug, tags }) {
  const title = name.en.toLowerCase(), de = name.de.toLowerCase();
  const english = new Set([title, tags[0]]);
  const slugText = slug.replaceAll('-', ' ');
  if (title.includes(slugText) || tags.includes(slugText)) english.add(slugText);
  const other = tags[1];
  if (other && (other.includes(' ') || title.endsWith(' ' + other) ||
    title.startsWith(other + ' ') && /\b(plane|tile|segment|tree)$/.test(title))) english.add(other);
  const noun = de.split(' ').at(-1);
  const german = new Set([de, noun]);
  const short = noun.replace(/(?:segment|fläche|kachel|gipfel)$/u, '').replace(/-$/, '');
  if (short.length >= 3) german.add(short);
  for (const word of ['brücke', 'baum', 'insel', 'gipfel', 'haus', 'pfad', 'düne']) {
    if (noun.endsWith(word)) german.add(word);
  }
  const plural = pluralize(title);
  const plurals = new Set([...english].map(pluralize));
  // A plural title may describe a single grouped GLB. Preserve the label
  // rather than inflecting it again. An article or explicit count still wins.
  if (plural === title) {
    for (const word of variants(de)) plurals.add(word);
  }
  for (const word of plural === title ? [] : german) {
    const suffix = [...inflections.keys()].find(key => word.endsWith(key));
    const inflected = suffix ? word.slice(0, -suffix.length) + inflections.get(suffix) :
      word.endsWith('e') ? word + 'n' : null;
    if (inflected) for (const form of variants(inflected.replace(/er /, 'e '))) plurals.add(form);
  }
  const aliases = new Set([...english, ...[...german].flatMap(variants), ...plurals]);
  return { name: name.en, plural, aliases: [...aliases], plurals: [...plurals], tags: tags.join(' ') };
}

function fromIndex(index) {
  assert(index.api === 'grab3d' && index.version === 1 && index.count === index.models.length,
    'Expected a complete Grab3D v1 models index.');
  const selected = [];
  for (const model of index.models) {
    const { slug, kit, origin, license, rigged, page, specs } = model;
    if (!kits.has(kit?.slug) || origin?.method !== 'procedural' || origin.aiContent !== false ||
        license !== 'CC0-1.0' || rigged || existing.has(page)) continue;
    const file = model.files.filter(f => f.format === 'glb' && ['full', 'light'].includes(f.variant))
      .sort((a, b) => a.bytes - b.bytes)[0];
    if (!file || file.bytes > maxBytes) continue;
    const triangles = file.variant === 'light' ? specs.trianglesLight : specs.triangles;
    if (!(triangles > 0 && triangles <= maxTriangles)) continue;
    selected.push({ id: 'cozy-' + slug + '-v1', ...namesFor(model),
      page, source: file.url, license, bytes: file.bytes, triangles });
  }
  // Stable tie-break for broad terms shared by multiple models.
  return selected.sort((a, b) => a.name.length - b.name.length || a.id.localeCompare(b.id, 'en'));
}

// No redirects, no remote paths from user prompts, and bounded even without Content-Length.
async function download({ id, source, bytes }) {
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  assert(response.ok, id + ' download failed with HTTP ' + response.status);
  const result = Buffer.alloc(bytes);
  let length = 0;
  for await (const chunk of response.body) {
    assert(length + chunk.length <= bytes, id + ' exceeds indexed bytes');
    result.set(chunk, length);
    length += chunk.length;
  }
  assert.equal(length, bytes, id);
  return result;
}

const models = values.index ? fromIndex(JSON.parse(await readFile(values.index, 'utf8'))) : previous;
const ids = new Set();
assert(models.length, 'No eligible models.');
for (const pin of models) {
  const { id, name, plural, aliases, plurals, tags, page, source, license, bytes, triangles } = pin;
  const slug = /^cozy-([a-z0-9]+(?:-[a-z0-9]+)*)-v[1-9]\d*$/.exec(id)?.[1];
  assert(slug && id.length <= 64 && !ids.has(id) && !existing.has(page), id);
  ids.add(id);
  existing.add(page);
  assert.equal(license, 'CC0-1.0', id);
  assert(/^https:\/\/grab3d\.com\/models\/[a-z0-9-]+\/[a-z0-9-]+\/$/.test(page) && page.endsWith('/' + slug + '/'), id);
  const url = 'https://grab3d.com/dl/' + slug + '/' + slug;
  assert(source === url + '.glb' || source === url + '-light.glb', id);
  assert(Number.isSafeInteger(bytes) && bytes > 0 && bytes <= maxBytes, id);
  assert(Number.isSafeInteger(triangles) && triangles > 0 && triangles <= maxTriangles, id);
  assert(aliases.includes(name.toLowerCase()) && plurals.includes(plural) &&
    plurals.every(form => aliases.includes(form)) && typeof tags === 'string', id);
}
for (const id of digests.keys()) assert(ids.has(id), 'Import would remove a pinned model: ' + id);

const entry = join(root, 'virtual-cozy-inspector.js');
const bundle = await build({
  root, configFile: false, publicDir: false, logLevel: 'error',
  plugins: [{
    name: 'cozy-inspector',
    resolveId(id) { if (id === entry) return id; },
    load(id) {
      if (id === entry) return "export * as THREE from 'three';" +
        "export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';" +
        "export { readLocalGlb, localGlbResourceURL } from './src/glb.js';";
    },
  }],
  build: { write: false, lib: { entry, formats: ['iife'], name: 'Inspector' } },
});

// Inspect offline in Chromium with the same resource policy and precise world
// bounds as asset-loader.js. One conservative clearance box covers every vertex.
async function inspect(encoded) {
  const { THREE, GLTFLoader, readLocalGlb, localGlbResourceURL } = globalThis.Inspector;
  const buffer = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer;
  readLocalGlb(buffer);
  const manager = new THREE.LoadingManager().setURLModifier(localGlbResourceURL);
  let failed = false;
  manager.onError = () => { failed = true; };
  const { scene } = await new GLTFLoader(manager).parseAsync(buffer, '');
  const size = new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3());
  if (failed || !size.toArray().every(n => Number.isFinite(n) && n > 0)) throw new Error('Invalid model.');
  let triangles = 0;
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const count = (geometry.index ?? geometry.attributes.position).count;
    if (count % 3) throw new Error('Incomplete triangle.');
    triangles += count / 3;
    geometry.dispose();
    for (const material of [mesh.material].flat()) {
      for (const texture of Object.values(material)) if (texture?.isTexture) {
        texture.dispose();
        texture.image?.close?.();
      }
      material.dispose();
    }
  });
  const scale = Math.min(1, 1.35 / size.x, 1.35 / size.z, 2.3 / size.y);
  const [width, height, depth] = size.multiplyScalar(scale).toArray().map(n => Number(n.toFixed(7)));
  const parts = [{ shape: 'box', color: '#ffffff', width, height, depth, x: 0, y: height / 2, z: 0 }];
  return { scale, parts, triangles };
}

const browser = await chromium.launch();
const entries = [];
const directory = out && join(out, 'public/cozy');
try {
  const tab = await browser.newPage({ offline: true });
  await tab.addScriptTag({ content: [bundle].flat()[0].output[0].code });
  if (directory) await mkdir(directory, { recursive: true });
  for (const pin of models) {
    const { id, name, plural, aliases, plurals, tags, page, source, license, bytes } = pin;
    const file = id + '.glb';
    const data = values.download ? await download(pin) :
      await readFile(join(values.input || join(root, 'public/cozy'), file));
    assert.equal(data.length, bytes, id);
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (digests.has(id)) assert.equal(sha256, digests.get(id), 'Changed bytes for ' + id);
    const measured = await tab.evaluate(inspect, data.toString('base64'));
    assert.equal(measured.triangles, pin.triangles, id);
    entries.push({ id, name, plural, aliases, plurals, tags, page, source, license, sha256, bytes, ...measured });
    if (directory) await writeFile(join(directory, file), data);
  }
} finally { await browser.close(); }

const catalog = [
  '// Generated by scripts/import-cozy.mjs from the Grab3D v1 index. IDs pin immutable GLB bytes.',
  'const entries = [',
  ...entries.map(row => '  ' + JSON.stringify(row) + ','),
  '];',
  "export const COZY = entries.map(entry => ({ ...entry, file: 'cozy/' + entry.id + '.glb' }));",
  '',
].join('\n');
if (out) {
  await mkdir(join(out, 'src'), { recursive: true });
  await writeFile(join(out, 'src/cozy-catalog.mjs'), catalog);
} else {
  assert(pins === catalog, 'Catalog differs from measured files. Stage with --out DIR for review.');
  const files = await readdir(values.input || join(root, 'public/cozy'));
  assert.deepEqual(files.filter(f => f.endsWith('.glb')).sort(), entries.map(e => e.id + '.glb').sort());
}
console.log(out ? 'Staged' : 'Verified', entries.length, 'models,', entries.reduce((n, row) => n + row.bytes, 0), 'bytes.');
