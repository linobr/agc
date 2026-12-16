import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';

const retry = 'Could not separate this item. Choose a clear spot near the middle of a flat, visible object.';

// Depth uses one unit per camera width. Keep only the component that actually
// contains the requested surface. A second shelf behind it must stay private.
export function selectSurface(labels, depth, width) {
  const total = width * width;
  if (labels.length !== total || depth.length !== total) throw Error(retry);
  const seed = Math.floor(width / 2) * (width + 1);
  if (!Number.isFinite(depth[seed]) || Math.abs(depth[seed] - .5) > .035) throw Error(retry);
  // Magic Touch may return the background if the input is ambiguous.
  if ([0, width - 1, total - width, total - 1].filter(i => labels[i] === labels[seed]).length >= 3)
    throw Error(retry);
  const mask = new Uint8Array(total);
  const queue = new Int32Array(total);
  mask[seed] = 1;
  queue[0] = seed;
  let count = 1;
  for (let n = 0; n < count; ++n) {
    const i = queue[n];
    // A cut at any frame edge is likely a background or incomplete item.
    if (i < width || i >= total - width || i % width === 0 || i % width === width - 1) throw Error(retry);
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (mask[j] || labels[j] !== labels[seed] || !Number.isFinite(depth[j])) continue;
      if (Math.abs(depth[j] - depth[seed]) > .25 || Math.abs(depth[j] - depth[i]) > .012) continue;
      mask[j] = 1;
      queue[count++] = j;
    }
  }
  if (count < total * .004 || count > total * .56) throw Error(retry);
  return mask;
}

// Resample the *visible* surface, not the entire stack of triangles beneath
// a mask. A fixed grid bounds the item size even on a many-million-face scan.
// UVs refer only to the masked PNG. Camera +Z points towards the viewer.
export function surfaceGeometry(mask, depth, width, span, rotation) {
  const positions = [], uvs = [], indices = [];
  const point = new Vector3();
  const grid = new Int32Array(mask.length).fill(-1);
  const stride = 3;
  function vertex(i) {
    if (grid[i] >= 0) return grid[i];
    const u = (i % width + .5) / width, v = (Math.floor(i / width) + .5) / width;
    point.set(u - .5, .5 - v, .5 - depth[i]).multiplyScalar(span).applyQuaternion(rotation);
    positions.push(point.x, point.y, point.z);
    uvs.push(u, v);
    grid[i] = uvs.length / 2 - 1;
    return grid[i];
  }
  function face(a, b, c) {
    if (!mask[a] || !mask[b] || !mask[c]) return;
    const range = Math.max(depth[a], depth[b], depth[c]) - Math.min(depth[a], depth[b], depth[c]);
    if (range > .024) return;
    indices.push(vertex(a), vertex(b), vertex(c));
  }
  for (let y = 0; y + stride < width; y += stride) {
    for (let x = 0; x + stride < width; x += stride) {
      const a = y * width + x, b = a + stride, c = a + stride * width, d = c + stride;
      // Keep three-corner cells along the silhouette, whichever diagonal fits.
      if (mask[a] && mask[d] && !(mask[b] && mask[c])) {
        face(a, c, d); face(a, d, b);
      } else {
        face(a, c, b); face(b, c, d);
      }
    }
  }
  if (indices.length < 3 * 32) throw Error(retry);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.center();
  geometry.computeVertexNormals();
  return geometry;
}

// The object owns only its sampled geometry and the exact PNG reviewed in
// the preview. Never serialize source nodes, texture atlases or scene extras.
export function cutoutGLB(geometry, preview) {
  const views = [], parts = [];
  let size = 0;
  const append = (part, target) => {
    const bytes = part.size ?? part.byteLength;
    const index = views.push({ buffer: 0, byteOffset: size, byteLength: bytes, target }) - 1;
    const padding = (4 - bytes % 4) % 4;
    parts.push(part, new Uint8Array(padding));
    size += bytes + padding;
    return index;
  };
  const { position, normal, uv } = geometry.attributes;
  const indices = geometry.index;
  const { min, max } = geometry.boundingBox;
  const json = {
    asset: { version: '2.0', generator: 'AGC' }, scene: 0,
    scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Scanned item' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    accessors: [
      { bufferView: append(position.array, 34962), componentType: 5126, count: position.count,
        type: 'VEC3', min: min.toArray(), max: max.toArray() },
      { bufferView: append(normal.array, 34962), componentType: 5126, count: normal.count, type: 'VEC3' },
      { bufferView: append(uv.array, 34962), componentType: 5126, count: uv.count, type: 'VEC2' },
      { bufferView: append(indices.array, 34963), componentType: indices.array.BYTES_PER_ELEMENT === 2 ? 5123 : 5125,
        count: indices.count, type: 'SCALAR' },
    ],
    materials: [{
      pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: .85 },
      doubleSided: true, alphaMode: 'MASK',
    }],
    textures: [{ source: 0 }], images: [{ bufferView: append(preview), mimeType: 'image/png' }],
    bufferViews: views, buffers: [{ byteLength: size }],
  };
  const header = JSON.stringify(json);
  const padded = header.padEnd(Math.ceil(header.length / 4) * 4);
  return new Blob([
    new Uint32Array([0x46546c67, 2, 28 + padded.length + size, padded.length, 0x4e4f534a]),
    padded, new Uint32Array([size, 0x004e4942]), ...parts,
  ], { type: 'model/gltf-binary' });
}
