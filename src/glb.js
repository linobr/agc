const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const MAX_JSON_BYTES = 32 * 1024 * 1024;
const MAX_DECODED_BYTES = 256 * 1024 * 1024;
const MAX_NODES = 8192;
const MAX_NODE_DEPTH = 128;

const COMPONENT_BYTES = new Map([[5120, 1], [5121, 1], [5122, 2], [5123, 2], [5125, 4], [5126, 4]]);
const COMPONENTS = new Map([["SCALAR", 1], ["VEC2", 2], ["VEC3", 3], ["VEC4", 4], ["MAT2", 4], ["MAT3", 9], ["MAT4", 16]]);
const EXTERNAL_RESOURCE = "GLB must contain its textures and buffers; external file references are unsupported.";

function valid(condition, message) {
  if (!condition) throw new Error(message);
}

function list(value, label) {
  if (value === undefined) return [];
  valid(Array.isArray(value), `Invalid GLB ${label}.`);
  return value;
}

function record(value, label) {
  valid(value && typeof value === "object" && !Array.isArray(value), `Invalid GLB ${label}.`);
}

function index(value, length) {
  return Number.isInteger(value) && value >= 0 && value < length;
}

function byteBudget(total, bytes, label) {
  valid(Number.isSafeInteger(bytes) && bytes > 0 && bytes <= MAX_DECODED_BYTES - total,
    `Invalid GLB ${label} size or decoded data limit exceeded.`);
  return total + bytes;
}

function checkResources(json, binaryLength, meshopt) {
  const compression = 'EXT_meshopt_compression';
  const fallback = new Set();
  const buffers = list(json.buffers, "buffers");
  let bufferBytes = 0;
  for (const [i, buffer] of buffers.entries()) {
    record(buffer, "buffer");
    bufferBytes = byteBudget(bufferBytes, buffer.byteLength, "buffer");
    if (buffer.uri === undefined) {
      // Only checksum-verified library models may have an implicit second
      // buffer. Its contents must be supplied entirely by compressed views.
      if (meshopt && i > 0 && buffer.extensions?.[compression]?.fallback === true &&
          Array.isArray(json.extensionsRequired) && json.extensionsRequired.includes(compression)) {
        fallback.add(i);
      } else valid(i === 0 && buffer.byteLength <= binaryLength, "GLB binary buffer is incomplete.");
    } else {
      valid(typeof buffer.uri === "string" && buffer.uri.startsWith("data:"), EXTERNAL_RESOURCE);
    }
  }

  const views = list(json.bufferViews, "buffer views");
  let viewBytes = 0;
  for (const view of views) {
    record(view, "buffer view");
    if (meshopt) {
      const ext = view.extensions?.[compression];
      if (fallback.has(view.buffer) || ext !== undefined) {
        valid(ext?.buffer === 0 && Number.isSafeInteger(ext.byteOffset ?? 0) && (ext.byteOffset ?? 0) >= 0 &&
          Number.isSafeInteger(ext.byteLength) && ext.byteLength > 0 &&
          ext.byteLength <= buffers[0].byteLength - (ext.byteOffset ?? 0) &&
          Number.isSafeInteger(ext.count) && ext.count > 0 &&
          Number.isSafeInteger(ext.byteStride) && ext.byteStride > 0 && ext.byteStride <= 256 &&
          ext.count * ext.byteStride === view.byteLength, 'Invalid compressed library geometry.');
      }
    }
    viewBytes = byteBudget(viewBytes, view.byteLength, "buffer view");
    const offset = view.byteOffset ?? 0;
    valid(index(view.buffer, buffers.length) && Number.isSafeInteger(offset) && offset >= 0 &&
      view.byteLength <= buffers[view.buffer].byteLength - offset, "GLB buffer view is out of range.");
  }

  for (const image of list(json.images, "images")) {
    record(image, "image");
    if (image.uri !== undefined) {
      valid(typeof image.uri === "string" && image.uri.startsWith("data:"), EXTERNAL_RESOURCE);
    } else {
      valid(index(image.bufferView, views.length), "GLB image buffer view is out of range.");
    }
  }

  // Sparse and zero-filled accessors can allocate more memory than their source views.
  let accessorBytes = 0;
  for (const accessor of list(json.accessors, "accessors")) {
    record(accessor, "accessor");
    valid(Number.isSafeInteger(accessor.count) && accessor.count > 0, "Invalid GLB accessor count.");
    const size = COMPONENT_BYTES.get(accessor.componentType) * COMPONENTS.get(accessor.type);
    accessorBytes = byteBudget(accessorBytes, accessor.count * size, "accessor");
    if (accessor.sparse !== undefined) {
      record(accessor.sparse, "sparse accessor");
      valid(Number.isSafeInteger(accessor.sparse.count) && accessor.sparse.count > 0 &&
        accessor.sparse.count <= accessor.count, "Invalid GLB sparse accessor count.");
    }
  }
}

function checkHierarchy(json) {
  const nodes = list(json.nodes, "nodes");
  valid(nodes.length <= MAX_NODES, "GLB node limit exceeded.");
  const hasParent = new Uint8Array(nodes.length);
  const children = nodes.map(node => {
    record(node, "node");
    const ids = list(node.children, "node children");
    for (const child of ids) {
      valid(index(child, nodes.length), "GLB child node is out of range.");
      valid(!hasParent[child], "GLB nodes must have at most one parent.");
      hasParent[child] = 1;
    }
    return ids;
  });

  const stack = [];
  for (let i = 0; i < nodes.length; i++) {
    if (!hasParent[i]) stack.push([i, 1]);
  }
  let visited = 0;
  while (stack.length) {
    const [id, depth] = stack.pop();
    valid(depth <= MAX_NODE_DEPTH, "GLB node nesting limit exceeded.");
    visited++;
    for (const child of children[id]) stack.push([child, depth + 1]);
  }
  valid(visited === nodes.length, "GLB node hierarchy contains a cycle.");

  for (const scene of list(json.scenes, "scenes")) {
    record(scene, "scene");
    const roots = new Set();
    for (const root of list(scene.nodes, "scene roots")) {
      valid(index(root, nodes.length) && !hasParent[root] && !roots.has(root), "Invalid GLB scene root.");
      roots.add(root);
    }
  }
}

export function readLocalGlb(bytes) {
  return inspectGlb(bytes, false);
}

export function readCompressedLibraryGlb(bytes) {
  return inspectGlb(bytes, true);
}

function inspectGlb(bytes, meshopt) {
  const view = new DataView(bytes);
  valid(view.byteLength >= 20 && view.getUint32(0, true) === 0x46546c67 &&
    view.getUint32(4, true) === 2 && view.getUint32(8, true) === view.byteLength &&
    view.getUint32(16, true) === JSON_CHUNK, "Expected a complete binary GLB version 2 file.");

  let json;
  let binaryLength;
  for (let offset = 12; offset < view.byteLength;) {
    valid(view.byteLength - offset >= 8, "Incomplete GLB chunk header.");
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    offset += 8;
    valid(length % 4 === 0 && length <= view.byteLength - offset, "Invalid GLB chunk length.");
    if (type === JSON_CHUNK) {
      valid(offset === 20 && length <= MAX_JSON_BYTES, "Invalid or oversized GLB JSON chunk.");
      json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, offset, length)));
    } else if (type === BIN_CHUNK) {
      valid(binaryLength === undefined, "GLB contains more than one binary chunk.");
      binaryLength = length;
    }
    offset += length;
  }

  record(json, "metadata");
  checkResources(json, binaryLength ?? 0, meshopt);
  checkHierarchy(json);
  return json;
}

export function localGlbResourceURL(url) {
  // The loader creates its own blob URLs for images in the binary chunk.
  valid(url.startsWith("data:") || url.startsWith("blob:"), EXTERNAL_RESOURCE);
  return url;
}
