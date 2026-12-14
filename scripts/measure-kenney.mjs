import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { build } from 'vite';

export async function measureModels(models, root) {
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
}
