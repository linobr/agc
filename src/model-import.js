// File-only adapters. Never call a loader's .load() or resolve companion files.
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { readLocalGlb } from './glb.js';

export const MODEL_EXTENSIONS = Object.freeze(['glb', 'gltf', 'obj', 'stl', 'ply', 'off']);
export const convertedName = name => /\.glb$/i.test(name) ? name : name + '.glb';

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_FACES = 600_000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const sizeError = 'Simplify the mesh to 600,000 triangles or fewer, or export a GLB.';
const meshError = 'Choose a mesh with triangle faces. Point clouds and lines are not supported.';
const embeddedError = 'Use a self-contained glTF 2.0 file with embedded buffers and textures, or export a GLB.';

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function align(n) { return Math.ceil(n / 4) * 4; }

// Emit only stable metadata and authored data. No generated names, IDs,
// timestamps or image re-encoding may affect a reopened project's digest.
function pack(json, arrays = []) {
  const length = arrays.reduce((sum, a) => sum + align(a.byteLength), 0);
  const padding = align(json.length) - json.length;
  const output = new Uint8Array(20 + align(json.length) + (length ? 8 + length : 0));
  const view = new DataView(output.buffer);
  const write = (offset, value) => view.setUint32(offset, value, true);
  write(0, 0x46546c67);
  write(4, 2);
  write(8, output.length);
  write(12, align(json.length));
  write(16, 0x4e4f534a);
  output.set(json, 20);
  let offset = 20 + json.length;
  output.fill(32, offset, offset + padding);
  offset += padding;
  if (length) {
    write(offset, length);
    write(offset + 4, 0x004e4942);
    offset += 8;
    for (const array of arrays) {
      output.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offset);
      offset += align(array.byteLength);
    }
  }
  return output.buffer;
}

// Validate the original buffer ranges before joining them into one BIN chunk.
// Preserve transforms, material extensions and image bytes without a fetch.
function embeddedGltf(bytes) {
  const json = readLocalGlb(pack(new Uint8Array(bytes)));
  ensure(json.asset?.version === '2.0' && json.buffers?.length, embeddedError);
  ensure(json.buffers.length <= 4096 && (json.images?.length ?? 0) <= 4096, 'Too many glTF resources.');
  const buffers = new Set(json.buffers);
  const uriOwners = new Set([...buffers, ...(json.images ?? [])]);
  function check(value, depth) {
    if (!value || typeof value !== 'object') return;
    ensure(depth < 64, 'glTF metadata is nested too deeply.');
    if (Object.hasOwn(value, 'uri')) ensure(uriOwners.has(value), embeddedError);
    for (const key in value) check(value[key], depth + 1);
  }
  check(json, 0);
  const parts = [], offsets = [];
  let length = 0;
  const views = json.bufferViews ??= [];
  for (const item of uriOwners) {
    if (item.uri === undefined) {
      ensure(!buffers.has(item) && /^image\/(?:jpeg|png|webp)$/.test(item.mimeType), embeddedError);
      continue;
    }
    const type = !buffers.has(item) ? /^data:image\/(?:jpeg|png|webp);base64,/i
      : /^data:application\/(?:octet-stream|gltf-buffer);base64,/i;
    const data = item.uri.replace(type, '');
    ensure(data.length && data.length < item.uri.length && data.length % 4 === 0 &&
      /^[a-zA-Z0-9+/]+={0,2}$/.test(data), embeddedError);
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
    const byteLength = data.length / 4 * 3 - padding;
    if (buffers.has(item)) {
      ensure(byteLength === item.byteLength, 'Incomplete embedded glTF buffer.');
      offsets.push(length);
    } else {
      item.bufferView = views.push({ buffer: 0, byteOffset: length, byteLength }) - 1;
      item.mimeType = item.uri.slice(5, item.uri.indexOf(';')).toLowerCase();
    }
    const part = new Uint8Array(byteLength);
    for (let offset = 0; offset < data.length; offset += 65536) {
      const block = atob(data.slice(offset, offset + 65536));
      for (let i = 0; i < block.length; i++) part[offset / 4 * 3 + i] = block.charCodeAt(i);
    }
    parts.push(part);
    length += align(byteLength);
    delete item.uri;
  }
  for (const view of views) {
    view.byteOffset = offsets[view.buffer] + (view.byteOffset ?? 0);
    view.buffer = 0;
  }
  json.buffers = [{ byteLength: length }];
  ensure(json.meshes?.some(mesh => mesh.primitives?.some(p => [4, 5, 6].includes(p.mode ?? 4) &&
    json.accessors?.[p.attributes?.POSITION]?.count >= 3)), meshError);
  const result = pack(new TextEncoder().encode(JSON.stringify(json)), parts);
  readLocalGlb(result);
  return result;
}

function meshGlb(geometry) {
  const { position, normal, color, uv } = geometry.attributes;
  const count = geometry.index?.count ?? position.count;
  ensure(count >= 3 && count % 3 === 0, meshError);
  ensure(count <= 3 * MAX_FACES, sizeError);
  ensure(position.array.every(Number.isFinite), 'Invalid mesh coordinates.');
  if (geometry.index) ensure(geometry.index.array.every(i => i < position.count), 'Invalid face index.');
  geometry.computeBoundingBox();
  if (!normal || normal.count !== position.count || !normal.array.every(Number.isFinite) ||
      normal.array.every(value => value === 0)) geometry.computeVertexNormals();
  else geometry.normalizeNormals();

  const arrays = [], bufferViews = [], accessors = [];
  let byteLength = 0;
  function append(attribute, type) {
    ensure(attribute.array.every(Number.isFinite) && (type === 'SCALAR' || attribute.count === position.count),
      'Invalid or incomplete mesh attributes.');
    const array = attribute.array;
    const bufferView = arrays.push(array) - 1;
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: array.byteLength });
    byteLength += align(array.byteLength);
    const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint32Array ? 5125 : 5123;
    return accessors.push({ bufferView, componentType, count: attribute.count, type }) - 1;
  }
  const attributes = { POSITION: append(position, 'VEC3'), NORMAL: append(geometry.attributes.normal, 'VEC3') };
  const { min, max } = geometry.boundingBox;
  Object.assign(accessors[0], { min: min.toArray(), max: max.toArray() });
  if (color) attributes.COLOR_0 = append(color, 'VEC3');
  if (uv) attributes.TEXCOORD_0 = append(uv, 'VEC2');
  const primitive = { attributes, material: 0 };
  if (geometry.index) primitive.indices = append(geometry.index, 'SCALAR');
  const metadata = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [primitive] }],
    materials: [{ doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0 } }],
    buffers: [{ byteLength }], bufferViews, accessors,
  };
  const result = pack(new TextEncoder().encode(JSON.stringify(metadata)), arrays);
  readLocalGlb(result);
  return result;
}

function* lines(text) {
  for (const [raw] of text.matchAll(/[^\r\n]+/g)) {
    const line = raw.split('#', 1)[0].trim();
    if (!line) continue;
    ensure(line.length <= 16384, 'Model record is too long.');
    yield line.split(/\s+/);
  }
}

function numeric(value) {
  return value.length <= 64 && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Math.fround(Number(value)));
}

// Normalize OFF and OBJ into one bounded, geometry-only OBJ. Material file
// names, groups and comments never enter the result or reach a file loader.
function objGeometry(text, off) {
  const records = lines(text);
  const source = [];
  const counts = { v: 0, vt: 0, vn: 0 };
  let triangles = 0, vertices = 0, faces = 0, colored = false;
  const invalid = off ? 'Invalid ASCII OFF mesh.' : 'Invalid OBJ mesh.';
  if (off) {
    const [header, ...rest] = records.next().value ?? [];
    ensure(header === 'OFF' || header === 'COFF', invalid);
    [vertices, faces] = (rest.length ? rest : records.next().value ?? []).map(Number);
    ensure(Number.isInteger(vertices) && vertices >= 3 && Number.isInteger(faces) && faces > 0, invalid);
    ensure(vertices <= MAX_FACES && faces <= MAX_FACES, sizeError);
  }
  for (let row of records) {
    if (off) {
      if (counts.v < vertices) row = ['v', ...row.slice(0, 6)];
      else {
        const n = Number(row[0]);
        ensure(faces-- > 0 && Number.isInteger(n) && n >= 3 && n < row.length, invalid);
        const refs = row.slice(1, n + 1);
        ensure(refs.every(v => /^\d+$/.test(v) && Number(v) < vertices), 'Invalid face index.');
        row = ['f', ...refs.map(value => String(Number(value) + 1))];
      }
    }
    const [kind, ...data] = row;
    if (Object.hasOwn(counts, kind)) {
      ensure(++counts[kind] <= MAX_FACES, sizeError);
      ensure(data.every(numeric), invalid);
      if (kind === 'v') {
        ensure([3, 4, 6, 7].includes(data.length), invalid);
        if (counts.v === 1) colored = data.length >= 6;
        ensure(colored === (data.length >= 6), 'Use consistent vertex colors throughout the mesh.');
        const values = data.slice(0, 3);
        if (colored) {
          const rgb = data.slice(3, 6).map(Number);
          ensure(rgb.every(n => n >= 0 && n <= 255), invalid);
          const divisor = rgb.some(n => n > 1) ? 255 : 1;
          values.push(...rgb.map(n => n / divisor));
        }
        source.push('v ' + values.join(' '));
      } else {
        ensure(kind === 'vn' ? data.length === 3 : data.length === 2 || data.length === 3, invalid);
        source.push(row.join(' '));
      }
    } else if (kind === 'f') {
      ensure(data.length >= 3 && data.length <= 256, invalid);
      triangles += data.length - 2;
      ensure(triangles <= MAX_FACES, sizeError);
      for (const ref of data) {
        const parts = ref.split('/');
        ensure(parts.length <= 3 && parts[0], invalid);
        for (const [i, part] of parts.entries()) {
          if (!part) continue;
          const length = [counts.v, counts.vt, counts.vn][i];
          ensure(/^-?\d+$/.test(part) && Number(part) !== 0 && Math.abs(Number(part)) <= length, 'Invalid face index.');
        }
      }
      source.push(row.join(' '));
    } else if (kind === 'mtllib' || kind === 'usemap') {
      ensure(!/[:/\\]/.test(data.join(' ')), 'External material references are not supported.');
    } else ensure(['o', 'g', 's', 'usemtl'].includes(kind), 'Only polygonal OBJ meshes are supported.');
  }
  ensure(triangles && (!off || faces === 0 && vertices === counts.v), meshError);
  return new OBJLoader().parse(source.join('\n')).children[0].geometry;
}

function stlGeometry(bytes) {
  const binary = new DataView(bytes);
  if (bytes.byteLength >= 84) {
    const faces = binary.getUint32(80, true);
    if (84 + 50 * faces === bytes.byteLength) {
      ensure(faces > 0, meshError);
      ensure(faces <= MAX_FACES, sizeError);
      return new STLLoader().parse(bytes);
    }
  }
  const invalid = 'Invalid or truncated STL mesh.';
  const text = decoder.decode(bytes).trim().toLowerCase();
  ensure(text.startsWith('solid') && !text.includes('\0'), invalid);
  // Validate facet structure and sizes before the loader expands triangles.
  const expected = 'facet normal # # # outer loop vertex # # # vertex # # # vertex # # # endloop endfacet'.split(' ');
  let open = false, step = 0, faces = 0, solids = 0;
  for (const [word] of text.matchAll(/\S+/g)) {
    if (!step && (word === 'solid' || word === 'endsolid')) {
      ensure(open === (word === 'endsolid'), invalid);
      open = !open;
      if (open) ensure(++solids <= 8192, sizeError);
    } else if (step || word === 'facet') {
      ensure(open && (expected[step] === '#' ? numeric(word) : word === expected[step]), invalid);
      if (++step === expected.length) {
        ensure(++faces <= MAX_FACES, sizeError);
        step = 0;
      }
    } else ensure(!/(?:solid|facet|vertex|loop)/.test(word), invalid);
  }
  ensure(!step && !open && faces, invalid);
  const geometry = new STLLoader().parse(text);
  ensure(geometry.attributes.position.count === faces * 3, invalid);
  return geometry;
}

const plyBytes = new Map([
  ['char', 1], ['uchar', 1], ['int8', 1], ['uint8', 1],
  ['short', 2], ['ushort', 2], ['int16', 2], ['uint16', 2],
  ['int', 4], ['uint', 4], ['int32', 4], ['uint32', 4], ['float', 4], ['float32', 4],
  ['double', 8], ['float64', 8],
]);

// Three's PLY loader trusts the declared row/list counts and ignores larger
// polygons. Check both the schema and the body first to avoid partial scans.
function plyGeometry(bytes) {
  const invalid = 'Invalid or unsupported PLY. Use a triangle or quad mesh with vertex properties.';
  const prefix = new TextDecoder('latin1').decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 8192)));
  const header = prefix.match(/^ply(\r?\n)[\s\S]*?\nend_header\1/)?.[0];
  ensure(header && header.indexOf('end_header') === header.lastIndexOf('end_header') && /^[\x20-\x7e\t\r\n]+$/.test(header), invalid);
  const records = header.trim().split(/\r?\n/).slice(1, -1).map(line => line.trim().split(/\s+/))
    .filter(([key]) => key !== 'comment' && key !== 'obj_info');
  const [format, encoding, version] = records.shift() ?? [];
  ensure(format === 'format' && version === '1.0' && ['ascii', 'binary_little_endian', 'binary_big_endian'].includes(encoding), invalid);
  const element = kind => {
    const [keyword, type, n] = records.shift() ?? [];
    ensure(keyword === 'element' && type === kind && /^\d+$/.test(n) && Number(n) > 0, kind === 'face' ? meshError : invalid);
    ensure(Number(n) <= MAX_FACES, sizeError);
    return Number(n);
  };
  const vertices = element('vertex');
  const names = new Set();
  let stride = 0;
  while (records[0]?.[0] === 'property') {
    const [, type, name, extra] = records.shift();
    ensure(name && !extra && !Object.hasOwn(Object.prototype, name) && !names.has(name) && plyBytes.has(type), invalid);
    stride += plyBytes.get(type);
    names.add(name);
  }
  ensure(['x','y','z'].every(key => names.has(key)) && names.size <= 32, invalid);
  const faces = element('face');
  const [property, list, sizeType, indexType, name, extra] = records.shift() ?? [];
  ensure(!records.length && !extra && property === 'property' && list === 'list' &&
    ['uchar', 'uint8'].includes(sizeType) && /^(?:u?int(?:32)?|u?short|u?int16|uchar|uint8)$/.test(indexType) &&
    ['vertex_indices', 'vertex_index'].includes(name), invalid);

  let triangles = 0;
  function addFace(size) {
    ensure(size === 3 || size === 4, invalid);
    triangles += size - 2;
    ensure(triangles <= MAX_FACES, sizeError);
  }
  if (encoding === 'ascii') {
    ensure(vertices * names.size + 5 * faces <= 6_000_000, 'PLY text has too many fields. Export binary PLY or GLB.');
    const body = decoder.decode(new Uint8Array(bytes, header.length));
    ensure(!body.includes('#'), invalid);
    const data = lines(body);
    for (let i = 0; i < vertices; i++) {
      const row = data.next().value;
      ensure(row?.length === names.size && row.every(numeric), invalid);
    }
    for (let i = 0; i < faces; i++) {
      const row = data.next().value;
      ensure(row && row.every(value => /^\d+$/.test(value)) && row.length === Number(row[0]) + 1, invalid);
      addFace(Number(row[0]));
      ensure(row.slice(1).every(n => Number(n) < vertices), 'Invalid face index.');
    }
    ensure(data.next().done, invalid);
  } else {
    const data = new DataView(bytes);
    let offset = header.length + vertices * stride;
    for (let i = 0; i < faces; i++) {
      ensure(offset < bytes.byteLength, invalid);
      const size = data.getUint8(offset++);
      addFace(size);
      const width = plyBytes.get(indexType);
      ensure(offset + size * width <= bytes.byteLength, invalid);
      const little = encoding === 'binary_little_endian';
      for (let j = 0; j < size; j++, offset += width) {
        const index = width === 1 ? data.getUint8(offset)
          : width === 2 ? data.getUint16(offset, little) : data.getUint32(offset, little);
        ensure(index < vertices && (indexType.startsWith('u') || index < 2 ** (8 * width - 1)), 'Invalid face index.');
      }
    }
    ensure(offset === bytes.byteLength, invalid);
  }
  const geometry = new PLYLoader().parse(bytes);
  ensure(geometry.attributes.position.count === vertices && geometry.index?.count === triangles * 3, invalid);
  return geometry;
}

export async function convertModel(file) {
  const extension = file?.name?.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  ensure(MODEL_EXTENSIONS.includes(extension), 'Choose a GLB, embedded glTF, OBJ, STL, PLY or OFF mesh.');
  if (extension === 'glb') return file;
  ensure(file.size > 0 && file.size <= MAX_BYTES, 'Choose a nonempty file up to 32 MiB, or export a GLB.');
  const bytes = await file.arrayBuffer();
  ensure(bytes.byteLength === file.size, 'Incomplete model file.');
  let result;
  try {
    if (extension === 'gltf') result = embeddedGltf(bytes);
    else {
      const geometry = extension === 'stl' ? stlGeometry(bytes)
        : extension === 'ply' ? plyGeometry(bytes) : objGeometry(decoder.decode(bytes), extension === 'off');
      try { result = meshGlb(geometry); }
      finally { geometry.dispose(); }
    }
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError || error instanceof TypeError)
      throw new Error('Invalid or incomplete ' + extension.toUpperCase() + ' mesh. Try exporting a GLB.');
    throw error;
  }
  return new File([result], convertedName(file.name), { type: 'model/gltf-binary', lastModified: file.lastModified });
}
