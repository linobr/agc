// node scripts/render-library.mjs [--check]
// Render the installed model packs. The original catalog has provider PNGs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import { LIBRARY } from '../src/asset-catalog.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'public/previews');
const { values: { check } } = parseArgs({ options: { check: { type: 'boolean' } } });
const models = LIBRARY.filter(entry => /^(?:cozy|kenney)\//.test(entry.file));
const width = 240, height = 195;
const previews = models.map(({ id }) => id + '.webp');
assert(models.length && new Set(previews).size === models.length);
if (!check) await mkdir(out, { recursive: true });

// Bundle in memory so neither rendering nor verification needs a server.
async function renderer() {
  const entry = join(root, 'virtual-catalog-preview.js');
  const bundle = await build({
    root, configFile: false, publicDir: false, logLevel: 'error',
    plugins: [{
      name: 'catalog-preview',
      resolveId(id) { if (id === entry) return entry; },
      load(id) {
        if (id === entry) return [
          "export { Box3, Vector3, Group, Scene, Object3D, OrthographicCamera, WebGLRenderer, HemisphereLight, DirectionalLight, LoadingManager } from 'three';",
          "export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';",
          "export { localGlbResourceURL } from './src/glb.js';",
        ].join('\n');
      },
    }],
    build: { write: false, lib: { entry, formats: ['iife'], name: 'Preview' } },
  });
  return [bundle].flat()[0].output[0].code;
}

function setup({ width, height }) {
  const T = globalThis.Preview;
  const gl = new T.WebGLRenderer({ alpha: true, antialias: true });
  gl.setSize(width * 2, height * 2);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-width / height, width / height, 1, -1, .1, 30);
  camera.position.z = 10;
  const key = new T.DirectionalLight(0xfff6e9, 2.1);
  key.position.set(-4, 6, 4);
  const rim = new T.DirectionalLight(0xe1f3ff, 1.45);
  rim.position.set(4, 3, -2);
  scene.add(key, rim, new T.HemisphereLight(0xfffeff, 0xe4d7cc, 1.65));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.shadowColor = 'rgba(33,49,42,.2)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 3;
  const manager = new T.LoadingManager().setURLModifier(T.localGlbResourceURL);
  const loader = new T.GLTFLoader(manager);
  let failed = false;
  manager.onError = () => { failed = true; };
  globalThis.drawPreview = async ({ encoded, id }) => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const { scene: model } = await loader.parseAsync(bytes.buffer, '');
    if (failed) throw new Error('Texture load failed.');
    const view = new T.Group();
    const pivot = new T.Group();
    pivot.add(model);
    view.add(pivot);
    const pose = new T.Object3D();
    // The road signs, vehicles and some space models face the opposite axis.
    const reverse = /^kenney-(?:city-kit-roads-|toy-car-kit-vehicle-|space-kit-(?:astronaut|alien|craft-|desk-computer|rover))/.test(id);
    pose.lookAt(new T.Vector3(reverse ? -.78 : .78, .72, reverse ? -1.3 : 1.3));
    pivot.quaternion.copy(pose.quaternion).invert();
    // Use actual projected vertices rather than an approximate bounding
    // sphere so both narrow and very flat objects fill the card.
    const bounds = new T.Box3().setFromObject(pivot, true);
    const size = bounds.getSize(new T.Vector3());
    pivot.position.sub(bounds.getCenter(new T.Vector3()));
    view.scale.setScalar(1.68 / Math.max(size.x * height / width, size.y));
    scene.add(view);
    gl.render(scene, camera);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(gl.domElement, 0, 0, width, height);
    scene.remove(view);
    const resources = new Set();
    model.traverse(node => {
      if (!node.isMesh) return;
      resources.add(node.geometry);
      for (const mat of [node.material].flat()) {
        resources.add(mat);
        for (const prop of Object.values(mat)) if (prop?.isTexture) resources.add(prop);
      }
    });
    for (const resource of resources) {
      resource.dispose();
      if (resource.isTexture) resource.image?.close?.();
    }
    return canvas.toDataURL('image/webp', .8).split(',')[1];
  };
}

async function verify({ encoded, width, height }) {
  const image = new Image();
  image.src = 'data:image/webp;base64,' + encoded;
  await image.decode();
  if (image.width !== width || image.height !== height) return false;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  let visible = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 100) visible++;
  return visible > 40 && visible < width * height * .82;
}

const browser = await chromium.launch();
let total = 0;
try {
  const page = await browser.newPage({ offline: true });
  if (!check) {
    await page.addScriptTag({ content: await renderer() });
    await page.evaluate(setup, { width, height });
  }
  for (const [i, { id, file, sha256 }] of models.entries()) {
    assert(/^[a-z0-9-]+$/.test(id) && /^(?:cozy|kenney)\/[a-z0-9-]+\.glb$/.test(file) &&
      file.endsWith('/' + id + '.glb'), id);
    const bytes = await readFile(join(root, 'public', file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, id);
    const target = join(out, previews[i]);
    const encoded = check ? await readFile(target, 'base64') :
      await page.evaluate(data => globalThis.drawPreview(data), { id, encoded: bytes.toString('base64') });
    const preview = Buffer.from(encoded, 'base64');
    assert.equal(preview.toString('ascii', 8, 12), 'WEBP', id);
    assert(await page.evaluate(verify, { encoded, width, height }), 'Empty or invalid ' + id);
    total += preview.length;
    if (!check) await writeFile(target, preview);
    if ((i + 1) % 100 === 0) console.log(i + 1, '/', models.length);
  }
  assert.deepEqual((await readdir(out)).filter(name => name.endsWith('.webp')).sort(), previews.sort());
  console.log(check ? 'Checked' : 'Rendered', models.length, 'thumbnails,', total, 'bytes.');
} finally {
  await browser.close();
}
