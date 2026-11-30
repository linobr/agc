import * as THREE from 'three';
import { analyzeScanRecords, collectScanRecords } from './scan-cleanup.js';

const MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024;

function createSnapshot({ records, triangles }) {
  const ids = new Map(), arrays = [], meshes = [];
  let byteLength = 0;
  function describe(attribute) {
    if (!attribute) return null;
    const data = attribute.isInterleavedBufferAttribute ? attribute.data : attribute;
    const { array } = data;
    if (!ArrayBuffer.isView(array) || attribute.isFloat16BufferAttribute) return null;
    if (!ids.has(array)) {
      byteLength += array.byteLength;
      if (byteLength > MAX_SNAPSHOT_BYTES) return null;
      ids.set(array, arrays.length);
      arrays.push(array);
    }
    return { arrayId: ids.get(array), itemSize: attribute.itemSize, normalized: attribute.normalized,
      stride: data.stride, offset: attribute.offset };
  }
  for (const { geometry, matrix, mesh } of records) {
    const { position, normal } = geometry.attributes;
    const positions = describe(position), normals = describe(normal), index = describe(geometry.index);
    if (!positions || (normal && !normals) || (geometry.index && !index)) return null;
    meshes.push({ positions, normals, index, matrix: matrix.toArray(), missingNormals: !!mesh.userData.agcMissingNormals });
  }
  // Copy before transfer so the renderer and scan variants keep their original data.
  return { arrays: arrays.map(array => array.slice()), meshes, triangles };
}

function runWorker(snapshot, progress, signal) {
  return new Promise((resolve, reject) => {
    let worker, settled = false;
    try { worker = new Worker(new URL('./scan-analysis.worker.js', import.meta.url), { type: 'module' }); }
    catch { resolve(null); return; }

    function settle(callback, value) {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      callback(value);
    }
    function abort() { settle(reject, signal.reason); }

    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        try { progress(data.message); }
        catch (error) { settle(reject, error); }
      } else if (data.type === 'result') {
        settle(resolve, data.report);
      } else if (data.type === 'error') {
        settle(reject, new Error(data.message));
      }
    };
    worker.onerror = event => { event.preventDefault(); settle(resolve, null); };
    worker.onmessageerror = () => settle(resolve, null);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    try { worker.postMessage(snapshot, snapshot.arrays.map(array => array.buffer)); }
    catch { settle(resolve, null); }
  });
}

const readBox = (values, offset = 0) =>
  new THREE.Box3(new THREE.Vector3().fromArray(values, offset), new THREE.Vector3().fromArray(values, offset + 3));

function restoreAnalysis({ records }, { summary, mainId, parts, meshes }) {
  // Each component uses nine numbers in ID order: six bounds, triangles, area, remove.
  const components = [];
  for (let offset = 0; offset < parts.length; offset += 9) {
    components.push({ id: components.length, box: readBox(parts, offset), triangles: parts[offset + 6],
      area: parts[offset + 7], remove: !!parts[offset + 8] });
  }
  let firstComponent = 0;
  for (const [index, { bounds, badNormals, labels, componentCount }] of meshes.entries()) {
    const record = records[index];
    const box = readBox(bounds);
    if (record.geometry.boundingBox) record.geometry.boundingBox.copy(box);
    else record.geometry.boundingBox = box;
    record.badNormals = badNormals;
    record.labels = labels;
    record.components = components.slice(firstComponent, firstComponent + componentCount);
    firstComponent += componentCount;
  }
  return { ...summary, records, components, main: components[mainId] ?? null };
}

export async function analyzeScanInWorker(root, progress = () => {}, signal) {
  signal?.throwIfAborted();
  const source = collectScanRecords(root);
  if (typeof Worker !== 'undefined' && typeof document !== 'undefined' &&
      location.protocol !== 'file:' && !document.getElementById('agcOfflineGame') && !source.unsupported) {
    const snapshot = createSnapshot(source);
    if (snapshot) {
      const report = await runWorker(snapshot, progress, signal);
      signal?.throwIfAborted();
      if (report) return restoreAnalysis(source, report);
    }
  }
  return analyzeScanRecords(source, progress, { signal });
}
