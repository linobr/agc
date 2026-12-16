// Reviewable, build-time CC0 import. No live catalog, URL or hash comes from a project.
//   node scripts/import-tevy.mjs --check                           (offline, default)
//   node scripts/import-tevy.mjs --input RAW_DIR --out STAGE_DIR    (RAW_DIR/<slug>.glb)
//   node scripts/import-tevy.mjs --download --out STAGE_DIR         (pinned originals)
// Review the staged public/tevy and src/tevy-catalog.mjs together. Never reuse an ID
// when changing a shipped GLB. Use the Playwright Chromium version in package-lock.json.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values: { out, input, check, download } } = parseArgs({ options: {
  out: { type: 'string' }, input: { type: 'string' }, check: { type: 'boolean' }, download: { type: 'boolean' },
} });
assert(out ? !check && resolve(out) !== resolve(root) && !!input !== !!download : !input && !download,
  'Use --check alone, or --out STAGE_DIR with either --input RAW_DIR or --download.');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Each reviewed https://tevy.dev/models/<slug> lists CC0-1.0 and three LODs.
// Pin LOD2 originals separately from the generated AGC bytes. Alternative complete
// names drive exact selection. Broader tags are discovery hints only.
const pins = [
  {
    slug: 'wooden-footbridge', version: 1, bytes: 84568, triangles: 136,
    hash: '7cb2f18eccc4976f59540f163660f23e9c963032d60b3cbc7ef437d170a38db2',
    name: 'Wooden Footbridge', aliases: ['footbridge', 'wooden foot bridge', 'holzbrücke', 'holzsteg', 'fußgängerbrücke'],
    plurals: ['wooden footbridges', 'footbridges', 'wooden foot bridges', 'holzbrücken', 'holzstege', 'fußgängerbrücken'],
    tags: 'plank path crossing rural wooden bridge bach steg',
  },
  {
    slug: 'village-house', version: 2, bytes: 99172, triangles: 1600,
    hash: '2ed400d0b6636733dc33887c7ad497cf69fe4f552fe70c6db2578e61af3ef17c',
    name: 'Village House', aliases: ['two storey wooden house', 'two story wooden house', 'wooden house', 'dorfhaus', 'holzhaus'],
    plurals: ['village houses', 'two storey wooden houses', 'two story wooden houses', 'wooden houses', 'dorfhäuser', 'holzhäuser'],
    tags: 'building timber swedish yellow house rural nordic two storey landhaus gelb',
  },
  {
    slug: 'lighthouse', version: 2, bytes: 205640, triangles: 4289,
    hash: 'debb098a37c28037857bc47c55865ef356b91997dba1df7782ef438ac37a11fc',
    name: 'Coastal Lighthouse', aliases: ['lighthouse with cottage', 'küstenleuchtturm', 'leuchtturm mit haus'],
    plurals: ['coastal lighthouses', 'lighthouses with cottages', 'küstenleuchttürme', 'leuchttürme mit haus'],
    tags: 'harbour coast maritime rocky island light beacon tower sea hafen küste meer fels',
  },
  {
    slug: 'young-spruce', version: 1, bytes: 100776, triangles: 532,
    hash: 'e5cff7768bc0debd6173bb5363723d64165e5befee041d5eea79127c862ec164',
    name: 'Young Spruce', aliases: ['young norway spruce', 'spruce sapling', 'young spruce tree', 'junge fichte', 'jungfichte'],
    plurals: ['young spruces', 'young norway spruces', 'spruce saplings', 'young spruce trees', 'junge fichten', 'jungfichten'],
    tags: 'conifer tree forest nature evergreen nadelbaum wald',
  },
  {
    slug: 'red-cottage', version: 2, bytes: 110648, triangles: 932,
    hash: 'e90ff39ebd2f2ea775964ef8c6a31c2d7cf43de3f4ec6161a5dc2747f3dd5480',
    name: 'Red Cottage', aliases: ['falu red cottage', 'rustic cottage', 'rotes landhaus', 'schwedenhaus'],
    plurals: ['red cottages', 'falu red cottages', 'rustic cottages', 'rote landhäuser', 'schwedenhäuser'],
    tags: 'building house stuga cabin farmhouse nordic rural swedish country landhaus rot',
  },
  {
    slug: 'rope-bridge', version: 1, bytes: 57032, triangles: 1676,
    hash: '10301389e46772876ace88adef8aef97b0a650d990d0c4e5f581e803452ed5d4',
    name: 'Jungle Rope Bridge', aliases: ['rope bridge', 'suspension bridge', 'hängebrücke', 'seilbrücke'],
    plurals: ['jungle rope bridges', 'rope bridges', 'suspension bridges', 'hängebrücken', 'seilbrücken'],
    tags: 'adventure wood plank rope crossing gap broken dschungel schlucht',
  },
  {
    slug: 'mossy-rocks', version: 1, bytes: 73592, triangles: 439,
    hash: 'ccf9a55b04577d58f62444fc18cd0560b76630f51ee9b1365b38801b9dca13f5',
    name: 'Mossy Rock Cluster', aliases: ['mossy granite rocks', 'mossy rocks', 'bemooste steine', 'moosfelsen'],
    plurals: ['mossy rock clusters', 'mossy rock groups', 'moosfelsgruppen'],
    tags: 'stones granite forest moss nature lichen moos stein granit felsen',
  },
];

function variants(words) {
  return [...new Set(words.flatMap(w => [w, w.replaceAll('ü', 'ue').replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe').replaceAll('ß', 'ss')]))];
}

async function original(pin, source) {
  let data;
  if (download) {
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    assert(response.ok, source + ' HTTP ' + response.status);
    data = Buffer.alloc(pin.bytes);
    let offset = 0;
    for await (const chunk of response.body) {
      assert(offset + chunk.length <= data.length, 'Unexpected file size for ' + pin.slug);
      data.set(chunk, offset);
      offset += chunk.length;
    }
    assert.equal(offset, data.length);
  } else {
    data = await readFile(join(input, pin.slug + '.glb'));
  }
  assert.equal(data.length, pin.bytes, pin.slug);
  assert.equal(digest(data), pin.hash, 'Original checksum mismatch for ' + pin.slug);
  return data;
}

// Only local dependencies are visible to the conversion page. AGC itself does
// not need the extra decoders to display or export these seven models.
async function setup(browser) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.route('**/*', route => {
    const { protocol, origin, pathname } = new URL(route.request().url());
    if (protocol === 'blob:') return route.continue();
    if (origin !== 'https://agc.test') return route.abort();
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body:
      '<!DOCTYPE html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>' });
    if (pathname === '/glb.js') return route.fulfill({ path: join(root, 'src/glb.js') });
    if (/^\/three\/(?:build|examples\/jsm)\/[\w./-]+\.(?:js|wasm)$/.test(pathname) && !pathname.includes('..'))
      return route.fulfill({ path: join(root, 'node_modules', pathname) });
    return route.abort();
  });
  await page.goto('https://agc.test/');
  return page;
}

async function inspect({ encoded, preview }) {
  const T = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { readLocalGlb, localGlbResourceURL } = await import('/glb.js');
  const stats = scene => {
    const size = new T.Box3().setFromObject(scene, true).getSize(new T.Vector3()).toArray();
    let triangles = 0, textured = 0;
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      const count = (mesh.geometry.index || mesh.geometry.attributes.position).count;
      if (count % 3) throw new Error('Incomplete triangle.');
      triangles += count / 3;
      if (mesh.material.map) textured++;
    });
    if (!textured || !size.every(n => n > 0 && Number.isFinite(n))) throw new Error('Invalid model.');
    return { triangles, textured, size: size.map(n => Number(n.toFixed(7))) };
  };

  let bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer;
  let before;
  if (!preview) {
    const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    // Force the RGBA fallback even on machines with GPU texture compression.
    const decoder = new KTX2Loader().setTranscoderPath('/three/examples/jsm/libs/basis/')
      .setWorkerLimit(1).detectSupport({ extensions: { has: () => false } });
    try {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(decoder);
      const { scene } = await loader.parseAsync(bytes, '');
      before = stats(scene);
      bytes = await new GLTFExporter().setTextureUtils({ decompress(map) {
        const { data, width, height } = map.mipmaps[0];
        if (map.format !== T.RGBAFormat || data.byteLength !== width * height * 4)
          throw new Error('Expected RGBA pixels.');
        const texture = new T.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height);
        for (const key of ['colorSpace', 'wrapS', 'wrapT', 'flipY']) texture[key] = map[key];
        return texture;
      } }).parseAsync(scene, { binary: true });
      encoded = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob([bytes]));
      });
    } finally { decoder.dispose(); }
  }

  // Use the same restricted loading path as AGC, including all embedded textures.
  readLocalGlb(bytes);
  let failed = false;
  const manager = new T.LoadingManager().setURLModifier(localGlbResourceURL);
  manager.onError = () => { failed = true; };
  const { scene: model } = await new GLTFLoader(manager).parseAsync(bytes, '');
  const after = stats(model);
  if (failed || (before && JSON.stringify(before) !== JSON.stringify(after)))
    throw new Error('Conversion changed geometry or lost textures.');

  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 195;
  const context = canvas.getContext('2d');
  if (!preview) {
    const scene = new T.Scene();
    const gl = new T.WebGLRenderer({ alpha: true, antialias: true });
    gl.setSize(480, 390);
    const aspect = canvas.width / canvas.height;
    const camera = new T.OrthographicCamera(-aspect, aspect, 1, -1, .1, 30);
    camera.position.z = 10;
    const key = new T.DirectionalLight(0xfff6e9, 2.1);
    key.position.set(-4, 6, 4);
    const rim = new T.DirectionalLight(0xe1f3ff, 1.45);
    rim.position.set(4, 3, -2);
    const view = new T.Group();
    const pivot = new T.Group();
    pivot.add(model);
    pivot.lookAt(.78, .72, 1.3);
    pivot.quaternion.invert();
    const bounds = new T.Box3().setFromObject(pivot, true);
    const size = bounds.getSize(new T.Vector3());
    pivot.position.sub(bounds.getCenter(new T.Vector3()));
    view.add(pivot);
    view.scale.setScalar(1.68 / Math.max(size.x / aspect, size.y));
    scene.add(view, key, rim, new T.HemisphereLight(0xfffeff, 0xe4d7cc, 1.65));
    gl.render(scene, camera);
    context.imageSmoothingQuality = 'high';
    context.drawImage(gl.domElement, 0, 0, canvas.width, canvas.height);
    preview = canvas.toDataURL('image/webp', .8).split(',')[1];
    gl.dispose();
    gl.forceContextLoss();
  }
  const image = new Image();
  image.src = 'data:image/webp;base64,' + preview;
  await image.decode();
  if (image.width !== canvas.width || image.height !== canvas.height) throw new Error('Wrong preview dimensions.');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let visible = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 100) visible++;
  if (visible < 40 || visible > canvas.width * canvas.height * .82) throw new Error('Invalid thumbnail.');

  // Conservative placement clearance, centred and grounded by asset-loader.js.
  const [x, y, z] = after.size;
  const scale = Math.min(1, 1.75 / x, 1.75 / z, 3 / y);
  const [width, height, depth] = after.size.map(n => Number((n * scale).toFixed(7)));
  const parts = [{ shape: 'box', color: '#ffffff', width, height, depth, x: 0, y: height / 2, z: 0 }];
  return { encoded, preview, scale, parts, triangles: after.triangles };
}

const directory = join(out || root, 'public/tevy');
const catalogFile = 'src/tevy-catalog.mjs';
const existing = await readFile(join(root, catalogFile), 'utf8').catch(error => {
  if (!out || error.code !== 'ENOENT') throw error;
});
const previous = existing ? (await import('../src/tevy-catalog.mjs')).TEVY : [];
const rows = [];
const browser = await chromium.launch();
try {
  const page = await setup(browser);
  if (out) await mkdir(directory, { recursive: true });
  for (const pin of pins) {
    const { slug, version, name, tags } = pin;
    assert(/^[a-z0-9-]+$/.test(slug));
    const id = 'tevy-' + slug + '-v1';
    const url = 'https://tevy.dev/models/' + slug;
    const source = url + '/v' + version + '/lod2.glb';
    const path = join(directory, id);
    const raw = out ? await original(pin, source) : await readFile(path + '.glb');
    const thumb = out ? null : await readFile(path + '.webp', 'base64');
    const { encoded, preview, scale, parts, triangles } = await page.evaluate(inspect, {
      encoded: raw.toString('base64'), preview: thumb,
    });
    const model = Buffer.from(encoded, 'base64');
    const image = Buffer.from(preview, 'base64');
    const sha256 = digest(model);
    const old = previous.find(row => row.id === id);
    if (old) assert.equal(sha256, old.sha256, 'Changed bytes for ' + id);
    assert.equal(triangles, pin.triangles, id);
    assert(model.length <= 1_150_000 && image.toString('ascii', 8, 12) === 'WEBP', id);
    const plurals = variants(pin.plurals);
    const aliases = variants([name.toLowerCase(), ...pin.aliases, ...plurals]);
    rows.push({ id, name, plural: plurals[0], aliases, plurals, tags, page: url, source,
      license: 'CC0-1.0', sha256, bytes: model.length, triangles, scale, parts, thumbSha256: digest(image) });
    if (out) {
      await writeFile(path + '.glb', model);
      await writeFile(path + '.webp', image);
    }
  }
} finally { await browser.close(); }
assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
assert(previous.every(old => rows.some(row => row.id === old.id)), 'A pinned ID is missing.');
const catalog = [
  '// Generated by scripts/import-tevy.mjs. Checksums are for self-contained AGC files.',
  'const entries = [',
  ...rows.map(row => '  ' + JSON.stringify(row) + ','),
  '];',
  "export const TEVY = entries.map(entry => ({",
  "  ...entry, file: 'tevy/' + entry.id + '.glb', thumb: 'tevy/' + entry.id + '.webp',",
  '}));',
  '',
].join('\n');
if (out) {
  await mkdir(join(out, 'src'), { recursive: true });
  await writeFile(join(out, catalogFile), catalog);
} else {
  assert.equal(catalog, existing, 'Catalog differs from the verified files.');
  const files = (await readdir(directory)).filter(file => /\.(glb|webp)$/.test(file));
  assert.deepEqual(files.sort(), rows.flatMap(row => [row.id + '.glb', row.id + '.webp']).sort());
}
console.log(out ? 'Staged' : 'Verified', rows.length, 'tevy models,', rows.reduce((n, r) => n + r.bytes, 0), 'bytes.');
