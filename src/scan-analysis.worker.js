import * as THREE from 'three';
import { analyzeScanRecords } from './scan-cleanup.js';

self.onmessage = async ({ data: { arrays, meshes, triangles } }) => {
  function restoreAttribute({ arrayId, itemSize, normalized, stride, offset }) {
    const array = arrays[arrayId];
    if (stride) return new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(array, stride), itemSize, offset, normalized);
    return new THREE.BufferAttribute(array, itemSize, normalized);
  }
  try {
    const records = meshes.map(({ positions, normals, index, matrix, missingNormals }) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', restoreAttribute(positions));
      if (normals) geometry.setAttribute('normal', restoreAttribute(normals));
      if (index) geometry.setIndex(restoreAttribute(index));
      return { geometry, mesh: { userData: { agcMissingNormals: missingNormals } },
        matrix: new THREE.Matrix4().fromArray(matrix), components: [], badNormals: false };
    });
    const { components, main, records: analyzed, ...summary } = await analyzeScanRecords(
      { records, triangles, unsupported: false }, message => self.postMessage({ type: 'progress', message }),
    );
    const parts = new Float64Array(components.length * 9);
    for (const { id, box, triangles, area, remove } of components) {
      const offset = id * 9;
      box.min.toArray(parts, offset);
      box.max.toArray(parts, offset + 3);
      parts[offset + 6] = triangles;
      parts[offset + 7] = area;
      parts[offset + 8] = Number(remove);
    }
    const transfers = [parts.buffer];
    const results = analyzed.map(({ geometry, badNormals, labels, components }) => {
      const bounds = [...geometry.boundingBox.min.toArray(), ...geometry.boundingBox.max.toArray()];
      if (labels) transfers.push(labels.buffer);
      return { bounds, badNormals, labels, componentCount: components.length };
    });
    self.postMessage({ type: 'result', report: { summary, mainId: main?.id ?? -1, parts, meshes: results } }, transfers);
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
};
