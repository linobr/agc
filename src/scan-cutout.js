import {
  DoubleSide, Mesh, MeshBasicMaterial, MeshDepthMaterial, OrthographicCamera, RGBDepthPacking,
  Color, Scene, SRGBColorSpace, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { cutoutGLB, selectSurface, surfaceGeometry } from './scan-cutout-mesh.js';
import { localEditor } from './scan-views.js';
import { browserCutoutWeights, cutoutPath } from './browser-cutout.js';

const resolution = 512;
const localOnly = 'Open this project in AGC Local with the optional vision models installed, then reload to extract items.';
const finite = p => p?.isVector3 && [p.x, p.y, p.z].every(Number.isFinite);
let busy = false;

async function segment(canvas, weights, signal) {
  const path = location.origin + '/agc/' + (weights ? cutoutPath.slice(0,-1) : 'vision/segmentation');
  // Use the working file path loader on both runtimes. The browser blob
  // contains only verified weights and is revoked when the task is closed.
  const modelAssetPath = weights ? URL.createObjectURL(new Blob([weights])) : path+'/magic_touch.tflite';
  let segmenter, result;
  try {
    // Both editors serve identical hash-pinned scripts from their own origin.
    const { FilesetResolver, InteractiveSegmenter } = await import(/* @vite-ignore */ path + '/vision_bundle.mjs');
    signal?.throwIfAborted();
    const files = await FilesetResolver.forVisionTasks(path);
    segmenter = await InteractiveSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath, delegate: 'CPU' },
      outputCategoryMask: true, outputConfidenceMasks: false,
    });
    signal?.throwIfAborted();
    result = segmenter.segment(canvas, { keypoint: { x: .5, y: .5 } });
    const mask = result.categoryMask;
    if (mask.width !== resolution || mask.height !== resolution) throw Error('Invalid dimensions');
    // The runtime owns the original pixels and releases them on close().
    return mask.getAsUint8Array().slice();
  } catch {
    signal?.throwIfAborted();
    if (segmenter) throw Error('Selection failed. Try a clearer, front-facing view of the object.');
    throw Error(weights ? 'Item extraction could not start. Check your connection and WebGL support.' : localOnly);
  } finally {
    if (weights) URL.revokeObjectURL(modelAssetPath);
    result?.close();
    segmenter?.close();
  }
}

export function renderSurface(root, point, axis, span, { renderer: shared, frame, source, width: resolution = 512 } = {}) {
  const camera = new OrthographicCamera(-span/2, span/2, span/2, -span/2, span * .1, span * 1.1);
  camera.position.copy(axis).multiplyScalar(span * .6);
  if (Math.abs(axis.y) > .9) camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const scene = new Scene(), materials = new Map();
  const renderer = shared || new WebGLRenderer({ alpha: true });
  const oldTarget = renderer.getRenderTarget(), oldColor = renderer.getClearColor(new Color()), oldAlpha = renderer.getClearAlpha();
  const colorTarget = shared && new WebGLRenderTarget(resolution, resolution, { colorSpace: SRGBColorSpace });
  const target = new WebGLRenderTarget(resolution, resolution);
  function material(original) {
    if (!materials.has(original)) {
      const props = {
        side: DoubleSide, map: original.map || null, alphaMap: original.alphaMap || null,
        alphaTest: original.alphaTest || (original.transparent ? .5 : 0), visible: original.visible && original.opacity > .01,
      };
      materials.set(original, {
        color: new MeshBasicMaterial({ ...props, vertexColors: original.vertexColors, color: original.color ?? 0xffffff }),
        depth: new MeshDepthMaterial({ ...props, depthPacking: RGBDepthPacking }),
      });
    }
    return materials.get(original);
  }
  try {
    root.updateWorldMatrix(true, true);
    // Gameplay copies always read the original source layers. A later crop
    // or visual smoothing pass must not replace a saved item on reopen.
    const records = source && new Map(source.map(r => [r.mesh,r]));
    const proxies = [];
    root.traverseVisible(o => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh || o.isSkinnedMesh || o.morphTargetInfluences?.length)
        throw Error('Choose a static scan to extract an item.');
      const record = records?.get(o);
      const layer = record?.material || o.material;
      const pass = key => Array.isArray(layer)
        ? layer.map(m => material(m)[key]) : material(layer)[key];
      const proxy = new Mesh(record?.geometry || o.geometry, pass('color'));
      proxy.matrixAutoUpdate = false;
      if (record) proxy.matrix.multiplyMatrices(frame, record.matrix);
      else proxy.matrix.makeTranslation(-point.x, -point.y, -point.z).multiply(o.matrixWorld);
      scene.add(proxy);
      proxies.push({ proxy, depth: pass('depth') });
    });
    if (!proxies.length) throw Error('Choose a visible scan to extract an item.');
    if (shared) renderer.setRenderTarget(colorTarget);
    else renderer.setSize(resolution, resolution, false);
    renderer.setClearColor(0xe8edea, 1);
    renderer.render(scene, camera);
    let canvas, pixels;
    if (shared) {
      const raw = new Uint8Array(resolution * resolution * 4), stride = 4 * resolution;
      renderer.readRenderTargetPixels(colorTarget, 0, 0, resolution, resolution, raw);
      pixels = new Uint8Array(raw.length);
      for (let y=0;y<resolution;y++) pixels.set(raw.subarray(y*stride,(y+1)*stride), (resolution-y-1)*stride);
    } else {
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = resolution;
      canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
    }
    for (const { proxy, depth } of proxies) proxy.material = depth;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0xffffff, 1);
    renderer.render(scene, camera);
    const bytes = new Uint8Array(resolution * resolution * 4);
    renderer.readRenderTargetPixels(target, 0, 0, resolution, resolution, bytes);
    const depth = new Float32Array(resolution * resolution);
    for (let i = 0; i < depth.length; ++i) {
      // WebGL readback starts at the bottom. Unpack Three's RGBDepthPacking.
      const j = ((resolution - 1 - Math.floor(i / resolution)) * resolution + i % resolution) * 4;
      depth[i] = (bytes[j] + (bytes[j + 1] + bytes[j + 2] / 255) / 256) / 256;
    }
    return { canvas, pixels, depth, rotation: camera.quaternion };
  } finally {
    for (const { color, depth } of materials.values()) { color.dispose(); depth.dispose(); }
    renderer.setRenderTarget(oldTarget);
    renderer.setClearColor(oldColor, oldAlpha);
    colorTarget?.dispose();
    target.dispose();
    if (!shared) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }
}

// diameter and point are in editor world units. Supply unitsPerMeter to undo
// an automatic game-world scale before exporting a real-world size GLB.
export async function extractScanItem({ root, point, diameter, normal, unitsPerMeter = 1, signal, browser = false }) {
  signal?.throwIfAborted();
  if (!browser && !localEditor()) throw Error(localOnly);
  if (busy) throw Error('Wait for the current item to finish.');
  if (!root?.isObject3D || !finite(point) || !Number.isFinite(diameter) || diameter < 1e-5 || diameter > 1e5 ||
      !Number.isFinite(unitsPerMeter) || unitsPerMeter < 1e-5 || unitsPerMeter > 1e5)
    throw Error('Choose a scan item with a valid position and size.');
  const axis = finite(normal) && normal.lengthSq() > .01 ? normal.clone().normalize() : new Vector3(0, 1, 0);
  const span = diameter * 1.8;
  busy = true;
  try {
    const weights = browser ? await browserCutoutWeights(signal) : null;
    signal?.throwIfAborted();
    const { canvas, depth, rotation } = renderSurface(root, point, axis, span);
    const labels = await segment(canvas, weights, signal);
    signal?.throwIfAborted();
    const mask = selectSurface(labels, depth, resolution);
    const context = canvas.getContext('2d');
    const image = context.getImageData(0, 0, resolution, resolution);
    // Zero all four channels. Invisible pixels must carry no source colours.
    const pixels = new Uint32Array(image.data.buffer, image.data.byteOffset, mask.length);
    for (let i = 0; i < mask.length; ++i) if (!mask[i]) pixels[i] = 0;
    context.putImageData(image, 0, 0);
    const preview = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    signal?.throwIfAborted();
    if (!preview) throw Error('Could not render this item.');
    const geometry = surfaceGeometry(mask, depth, resolution, span / unitsPerMeter, rotation);
    try {
      return { preview, mask, triangles: geometry.index.count / 3, blob: cutoutGLB(geometry, preview) };
    } finally {
      geometry.dispose();
    }
  } finally {
    busy = false;
  }
}
