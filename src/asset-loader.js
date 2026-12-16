import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetById } from './asset-catalog.mjs';
import { configureCompressedModel } from './library-codecs.js';
import { localGlbResourceURL, readLocalGlb, readCompressedLibraryGlb } from './glb.js';

// Only IDs from this build's finite catalog can enter the cache. Eight is
// the per-prompt limit, not a lifetime limit across edits or projects.
const cache = new Map();
const instances = new WeakMap();

function entries(items) {
  const unique = new Map();
  for (const item of items) {
    if (item.kind !== 'asset') continue;
    const entry = assetById(item.assetId);
    if (!entry) throw new Error('This model is not in the AGC library.');
    unique.set(entry.id, entry);
  }
  return unique.values();
}

export function onlineDownloadsNeeded(items) {
  return [...entries(items)].filter(entry => entry.online && !cache.has(entry.id)).length;
}

async function download(entry, signal, allowOnline) {
  // Paths come exclusively from the shipped catalog, never from a project.
  if (entry.online) {
    if (allowOnline !== true) throw new Error('Allow online models to download ' + entry.name + ' from ' + (entry.provider === 'tevy' ? 'tevy.dev.' : 'GitHub.'));
    const timeout = AbortSignal.timeout(15000);
    signal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  }
  const response = await fetch(entry.online ? entry.source : import.meta.env.BASE_URL + entry.file, {
    method: 'GET', signal, mode: entry.online ? 'cors' : 'same-origin',
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  });
  if (!response.ok || !response.body) throw new Error('Could not load ' + entry.name + ' from the AGC library.');
  const bytes = new Uint8Array(entry.bytes);
  const reader = response.body.getReader();
  let offset = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (offset + value.length > bytes.length) {
      await reader.cancel();
      throw new Error('Unexpected file size for ' + entry.name + '.');
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  return bytes.subarray(0, offset);
}

async function verify(entry, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== entry.bytes)
    throw new Error('Missing or incomplete model file for ' + entry.name + '.');
  if (!globalThis.crypto?.subtle) throw new Error('Open AGC over HTTPS or localhost to verify library models.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== entry.sha256)
    throw new Error('The SHA-256 checksum for ' + entry.name + ' does not match the AGC library.');
}

async function decode(entry, bytes) {
  const compressed = entry.provider === 'tevy';
  if (compressed) readCompressedLibraryGlb(bytes.buffer);
  else readLocalGlb(bytes.buffer);
  const manager = new THREE.LoadingManager().setURLModifier(localGlbResourceURL);
  let missingTexture = false;
  manager.onError = () => { missingTexture = true; };
  const loader = new GLTFLoader(manager);
  if (compressed) configureCompressedModel(loader);
  const { scene } = await loader.parseAsync(bytes.buffer, '');
  const bounds = new THREE.Box3().setFromObject(scene, true);
  if (missingTexture || bounds.isEmpty() || !Number.isFinite(bounds.getSize(new THREE.Vector3()).length()))
    throw new Error('Could not read the model for ' + entry.name + '.');
  // Preserve the transforms authored in the GLB. Only this inner group
  // normalizes the file. The outer group uses the editor's size and yaw.
  const model = new THREE.Group();
  model.add(scene);
  let scale = entry.scale;
  if (compressed) {
    // The provider publishes bounds for LOD0. Keep a coarser mesh inside
    // the same placement envelope even if its bounds differ slightly.
    const { width, height, depth } = entry.parts[0];
    const size = bounds.getSize(new THREE.Vector3());
    scale = Math.min(scale, width / size.x, height / size.y, depth / size.z);
  }
  model.scale.setScalar(scale);
  bounds.getCenter(model.position).setY(bounds.min.y).multiplyScalar(-scale);
  return model;
}

export async function prepareAssets(items, { signal, embedded, allowOnline = false } = {}) {
  signal?.throwIfAborted();
  for (const entry of entries(items)) {
    // Validate offline bytes even on a cache hit. A missing or corrupted
    // embedded model must never be silently replaced by a web request.
    if (embedded !== undefined || !cache.has(entry.id)) {
      const bytes = embedded === undefined ? await download(entry, signal, allowOnline) : new Uint8Array(embedded.get(entry.id));
      await verify(entry, bytes);
      signal?.throwIfAborted();
      if (!cache.has(entry.id)) {
        const record = { bytes };
        record.ready = decode(entry, bytes).then(model => { record.model = model; }, error => {
          cache.delete(entry.id);
          throw error;
        });
        cache.set(entry.id, record);
      }
    }
    await cache.get(entry.id).ready;
    signal?.throwIfAborted();
  }
}

function prepared(id) {
  const record = cache.get(id);
  if (!record?.model) throw new Error('Load the library model before placing it.');
  return record;
}

export function requirePreparedAssets(items) {
  for (const { id } of entries(items)) prepared(id);
}

export function assetBytes(items) {
  const result = new Map();
  for (const { id } of entries(items)) result.set(id, prepared(id).bytes.slice());
  return result;
}

export function makeAsset(assetId, color) {
  const model = prepared(assetId).model.clone();
  const root = new THREE.Group();
  root.name = assetById(assetId).name;
  root.add(model);
  const materials = new Map();
  if (color) {
    const tint = new THREE.Color(color);
    function tinted(source) {
      if (!materials.has(source)) {
        const copy = source.clone();
        copy.color.multiply(tint);
        materials.set(source, copy);
      }
      return materials.get(source);
    }
    model.traverse(node => {
      if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map(tinted) : tinted(node.material);
    });
  }
  instances.set(root, { model, materials });
  return root;
}

// The ordinary scenery disposer owns the review marker. Detach the shared
// geometry and textures first, and release only this instance's tints.
export function detachAsset(root) {
  const instance = instances.get(root);
  if (!instance) return;
  root.remove(instance.model);
  for (const material of instance.materials.values()) material.dispose();
  instances.delete(root);
}

// Release GPU resources when opening a new project. Undo history for the
// previous scene is already cleared by that point. Keep active downloads.
export function releaseUnusedAssets(items) {
  const keep = new Set([...entries(items)].map(entry => entry.id));
  for (const [id, record] of cache) {
    if (!record.model || keep.has(id)) continue;
    const resources = new Set();
    record.model.traverse(node => {
      if (node.geometry) resources.add(node.geometry);
      if (!node.material) return;
      for (const mat of [].concat(node.material)) {
        resources.add(mat);
        for (const value of Object.values(mat)) if (value?.isTexture) resources.add(value);
      }
    });
    for (const value of resources) value.dispose();
    cache.delete(id);
  }
}
