// Offline verification by default. Use --out DIR to stage a reviewed import.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  check: { type: 'boolean' }, input: { type: 'string' }, out: { type: 'string' },
} });
const input = values.input || join(root, 'public/library');
const output = values.out && resolve(values.out);
assert(!(values.check && output), 'Choose --check or --out DIR.');
const pins = JSON.parse(await readFile(new URL('./library-sources.json', import.meta.url), 'utf8'));
const unique = new Set();
const models = [];
for (const pin of pins) {
  const { id, name, plural, aliases, plurals, tags, page, source, license, sha256, maxSpan = 2 } = pin;
  const slug = /^([a-z0-9]+(?:-[a-z0-9]+)*)-v[1-9]\d*$/.exec(id)?.[1];
  assert(slug && !unique.has(id), `Invalid or duplicate model ID: ${id}`);
  unique.add(id);
  assert.equal(license, 'CC0-1.0', id);
  assert(/^https:\/\/grab3d\.com\/models\/[a-z0-9-]+\/[a-z0-9-]+\/$/.test(page) && page.endsWith('/' + slug + '/'), id);
  const url = `https://grab3d.com/dl/${slug}/${slug}`;
  assert(source === url + '.glb' || source === url + '-light.glb', id);
  assert(Array.isArray(aliases) && Array.isArray(plurals) && aliases.every(a => typeof a === 'string' && a.trim()) &&
    aliases.includes(name.toLowerCase()) && plurals.includes(plural) && plurals.every(p => aliases.includes(p)), id);
  assert(tags === undefined || typeof tags === 'string', `Invalid search tags for ${id}`);
  assert(Number.isFinite(maxSpan) && maxSpan > 0 && maxSpan <= 2, `Invalid horizontal span for ${id}`);
  const bytes = await readFile(join(input, id + '.glb'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `SHA-256 mismatch for ${id}`);
  const names = { id, name, plural, aliases, plurals };
  if (tags !== undefined) names.tags = tags;
  models.push({ pin: { ...names, page, source, license, sha256 }, bytes, maxSpan });
}
assert(models.length, 'Empty library manifest.');

// Bundle the same local-only loader as the editor into a blank browser
// page. No server, external textures or network downloads are needed.
const entry = join(root, 'virtual-library-inspector.js');
const bundle = await build({
  root, configFile: false, publicDir: false, logLevel: 'error',
  plugins: [{
    name: 'library-inspector',
    resolveId(id) { if (id === entry) return entry; },
    load(id) {
      if (id === entry) return `export * as THREE from 'three';
        export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
        export { readLocalGlb, localGlbResourceURL } from './src/glb.js';`;
    },
  }],
  build: { write: false, lib: { entry, formats: ['iife'], name: 'Inspector' } },
});

async function inspect({ encoded, maxSpan }) {
  const { THREE: T, GLTFLoader, readLocalGlb, localGlbResourceURL } = globalThis.Inspector;
  const buffer = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer;
  readLocalGlb(buffer);
  const manager = new T.LoadingManager().setURLModifier(localGlbResourceURL);
  manager.onError = () => { throw new Error('A library texture could not be decoded.'); };
  const { scene: model } = await new GLTFLoader(manager).parseAsync(buffer, '');
  const bounds = new T.Box3().setFromObject(model, true);
  const size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3());
  if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0))
    throw new Error('Expected a model with finite, positive dimensions.');
  const scale = Math.min(1, maxSpan / size.x, maxSpan / size.z, 3 / size.y);

  // Include every triangle touching each height band, including faces
  // that span a boundary without any vertex inside that band.
  const heights = [0, .08, .33, .62, 1].map(t => bounds.min.y + size.y * t);
  const bands = heights.slice(1).map((hi, i) => ({ lo: heights[i], hi, box: new T.Box3() }));
  const face = new T.Box3(), vertex = new T.Vector3();
  let triangles = 0;
  const resources = new Set();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes: { position } } = mesh.geometry;
    const count = (index ?? position).count;
    if (count % 3) throw new Error('Invalid triangle count.');
    triangles += count / 3;
    for (let i = 0; i < count; i += 3) {
      face.makeEmpty();
      for (let j = i; j < i + 3; j++)
        face.expandByPoint(vertex.fromBufferAttribute(position, index ? index.getX(j) : j).applyMatrix4(mesh.matrixWorld));
      for (const { lo, hi, box } of bands) if (face.max.y >= lo && face.min.y <= hi) box.union(face);
    }
    resources.add(mesh.geometry);
    for (const material of [mesh.material].flat()) {
      resources.add(material);
      for (const property of Object.values(material)) if (property?.isTexture) resources.add(property);
    }
  });
  const metres = n => Number((n * scale).toFixed(7));
  const parts = bands.filter(({ box }) => !box.isEmpty()).map(({ lo, hi, box: { min, max } }) => ({
    shape: 'box', color: '#ffffff', width: metres(max.x - min.x), depth: metres(max.z - min.z),
    height: metres(hi - lo), x: metres((max.x + min.x) / 2 - center.x),
    y: metres((hi + lo) / 2 - bounds.min.y), z: metres((max.z + min.z) / 2 - center.z),
  }));

  const renderer = globalThis.libraryRenderer ??= new T.WebGLRenderer({
    antialias: true, alpha: true, preserveDrawingBuffer: true,
  });
  renderer.setSize(480, 390);
  const scene = new T.Scene(), group = new T.Group();
  model.position.sub(center);
  group.add(model);
  const key = new T.DirectionalLight(0xfff3dc, 2.14), rim = new T.DirectionalLight(0xf1f6ff, 1.3);
  key.position.set(-3, 7, 4);
  rim.position.set(4, 3, -4);
  scene.add(group, key, new T.HemisphereLight(0xfffdf7, 0xc7def5, 1.9), rim);
  const camera = new T.OrthographicCamera(-1.23, 1.23, 1, -1, .001, 200);
  camera.position.set(-4, 3.15, 8);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const screen = bounds.translate(center.negate()).applyMatrix4(camera.matrixWorldInverse).getSize(new T.Vector3());
  group.scale.setScalar(Math.min(2.25 / screen.x, 1.82 / screen.y));
  renderer.render(scene, camera);
  const png = renderer.domElement.toDataURL().split(',')[1];
  const gl = renderer.getContext(), pixels = new Uint8Array(480 * 390 * 4);
  gl.readPixels(0, 0, 480, 390, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let visible = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 15) visible++;
  if (visible < 200 || !triangles || !parts.length) throw new Error('Empty model or preview.');
  for (const resource of resources) {
    resource.dispose();
    if (resource.isTexture) resource.image?.close?.();
  }
  return { triangles, scale, parts, png };
}

const browser = await chromium.launch({ args: ['--enable-webgl', '--use-angle=swiftshader', '--use-gl=angle', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({ content: [bundle].flat()[0].output[0].code });
  for (const item of models) {
    const { png, ...dimensions } = await page.evaluate(inspect, { encoded: item.bytes.toString('base64'), maxSpan: item.maxSpan });
    item.entry = { ...item.pin, bytes: item.bytes.length, ...dimensions };
    item.thumb = Buffer.from(png, 'base64');
    console.log(item.pin.id, item.entry.triangles, 'triangles,', item.entry.parts.length, 'boxes');
  }
} finally { await browser.close(); }

// Keep one line per field, including the seven-decimal boxes and aliases.
function format(value, scale) {
  if (Array.isArray(value)) return '[' + value.map(item => format(item, scale)).join(', ') + ']';
  if (value && typeof value === 'object')
    return '{' + Object.entries(value).map(([key, v]) => JSON.stringify(key) + ': ' + format(v, scale)).join(', ') + '}';
  if (typeof value === 'number') {
    if (Object.is(value, -0)) return '-0.0';
    if (value === 0 && scale === 1) return '0';
    if (Number.isInteger(value)) return value.toFixed(1);
    if (Math.abs(value) < .0001) return value.toExponential().replace(/e-(\d)$/, 'e-0$1');
  }
  return JSON.stringify(value);
}
const entries = models.map(({ entry }) => '  {\n' + Object.entries(entry)
  .map(([key, value]) => '    ' + key + ': ' + (Array.isArray(value) ? format(value, entry.scale) : JSON.stringify(value)))
  .join(',\n') + '\n  }');
const catalog = `// Shared by the browser, portable server and project validator. IDs pin immutable GLB bytes.
// Bounds are in metres, centred about X/Z and aligned to the floor after scaling.
const entries = [
${entries.join(',\n')}
];

export const ASSETS = entries.map(entry => ({
  ...entry,
  file: \`library/\${entry.id}.glb\`,
  thumb: \`library/\${entry.id}.png\`,
}));
// Keep the provider schema small. Search and validation use all installed packs.
import { TEVY } from './tevy-catalog.mjs';
import { COZY } from './cozy-catalog.mjs';
import { ONLINE } from './online-catalog.mjs';
import { KENNEY } from './kenney-catalog.mjs';
const packs = [...COZY, ...KENNEY].map(entry => ({ ...entry, thumb: 'previews/' + entry.id + '.webp' }));
export const LIBRARY = Object.freeze([...ASSETS, ...packs, ...TEVY]);
export const ALL_MODELS = Object.freeze([...LIBRARY, ...ONLINE]);
const catalog = new Map(ALL_MODELS.map(entry => [entry.id, entry]));
if (catalog.size !== ALL_MODELS.length) throw new Error('Duplicate library model ID.');
export function assetById(id) {
  return catalog.get(id);
}
`;
if (output) {
  await mkdir(join(output, 'src'), { recursive: true });
  await mkdir(join(output, 'public/library'), { recursive: true });
  for (const { pin, bytes, thumb } of models) {
    const path = join(output, 'public/library', pin.id);
    await writeFile(path + '.glb', bytes);
    await writeFile(path + '.png', thumb);
  }
  await writeFile(join(output, 'src/asset-catalog.mjs'), catalog);
  console.log('Staged', models.length, 'models in', output);
} else {
  const current = await readFile(join(root, 'src/asset-catalog.mjs'), 'utf8');
  assert(current === catalog, 'Catalog does not match the measured models. Run with --out DIR and compare the files.');
  for (const { pin, thumb } of models)
    assert(thumb.equals(await readFile(join(root, 'public/library', pin.id + '.png'))), 'Preview mismatch: ' + pin.id);
  console.log('Verified', models.length, 'library entries.');
}
