// Keep every original byte of BIN and append new, aligned colour textures.
// Never dereference a URI or reinterpret a geometry buffer as image data.
export const maxSource = 128 * 1024 * 1024;
const maxOutput = 250 * 1024 * 1024;
const jsonLimit = 8 * 1024 * 1024;
const png = [137,80,78,71,13,10,26,10];

export function matchesImage(data, format) {
  return data instanceof Uint8Array && (format === 'png'
    ? png.every((v,i) => v === data[i])
    : format === 'jpeg' && data[0] === 255 && data[1] === 216 && data[2] === 255);
}
const integer = n => Number.isSafeInteger(n) && n >= 0;
const align = n => Math.ceil(n / 4) * 4;

function parse(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 32 || bytes.length > maxSource)
    throw Error('Expected a GLB 2 file up to 128 MiB.');
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const read = offset => view.getUint32(offset,true);
  if (read(0) !== 0x46546c67 || read(4) !== 2 || read(8) !== bytes.length || read(16) !== 0x4e4f534a)
    throw Error('Expected a GLB 2 file up to 128 MiB.');
  const length = read(12), end = 20 + length;
  if (length > jsonLimit || length % 4 || end + 8 > bytes.length ||
      read(end+4) !== 0x004e4942 || read(end) !== bytes.length-end-8)
    throw Error('Expected one JSON and one BIN chunk.');
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(bytes.subarray(20,end)));
  const bin = bytes.subarray(end+8);
  if (doc?.asset?.version !== '2.0' || !Array.isArray(doc.buffers) || doc.buffers.length !== 1 ||
      doc.buffers[0]?.uri !== undefined || !integer(doc.buffers[0]?.byteLength) ||
      align(doc.buffers[0].byteLength) !== bin.length || !Array.isArray(doc.bufferViews) ||
      !Array.isArray(doc.materials) || !Array.isArray(doc.textures) || !Array.isArray(doc.images) ||
      doc.images.some(i => !i || i.uri !== undefined)) throw Error('Use a self-contained, textured GLB.');
  return { doc, bin };
}

function imageBytes(doc, bin, source) {
  const image = doc.images[source], v = doc.bufferViews[image?.bufferView];
  const start = v?.byteOffset ?? 0, size = v?.byteLength;
  if (!integer(image?.bufferView) || v?.buffer !== 0 || !integer(start) || !integer(size) ||
      start + size > doc.buffers[0].byteLength || size > 32 * 1024 * 1024 ||
      v.byteStride !== undefined || v.extensions !== undefined)
    throw Error('Invalid, compressed or oversized image buffer.');
  const data = bin.subarray(start,start+size);
  const format = image.mimeType === 'image/png' ? 'png' : image.mimeType === 'image/jpeg' ? 'jpeg' : null;
  if (!matchesImage(data,format)) throw Error('Only embedded PNG and JPEG colour textures are supported.');
  return { data, format };
}

// The callback receives a read-only view into the GLB. Pass that view
// directly as a request body. Its .buffer would include the entire scene.
export async function enhanceGLB(bytes, upscale, preflight) {
  const { doc, bin } = parse(bytes);
  const maps = new Map();
  for (const material of doc.materials) {
    const info = material?.pbrMetallicRoughness?.baseColorTexture;
    if (!info) continue;
    const texture = doc.textures[info.index];
    if (!integer(info.index) || !integer(texture?.source) || texture.extensions !== undefined)
      throw Error('Only standard base-colour textures can be enhanced.');
    if (!maps.has(texture.source)) maps.set(texture.source, []);
    maps.get(texture.source).push(info);
  }
  if (!maps.size || maps.size > 8) throw Error('Expected 1–8 embedded base-colour images.');
  // Read all references against the original array lengths. A malformed
  // source index must never resolve to a freshly appended image or view.
  const images = [...maps].map(([source,uses]) => ({
    source, uses, ...imageBytes(doc, bin, source),
  }));
  await preflight?.(images);
  let size = bin.length;
  const chunks = [bin];
  const textures = new Map();
  for (const {source, uses, data, format} of images) {
    const result = await upscale(data, format);
    if (!matchesImage(result,format)) throw Error('The enhanced image has an unexpected format.');
    const padded = align(result.length);
    if (size + padded > maxOutput) throw Error('Enhanced GLB exceeds the game import limit.');
    chunks.push(result);
    const bufferView = doc.bufferViews.push({buffer:0, byteOffset:size, byteLength:result.length}) - 1;
    size += padded;
    // An image or sampler may be shared with a normal or roughness map.
    // Redirect only base-colour references to the new texture.
    const image = doc.images.push({ ...doc.images[source], bufferView }) - 1;
    for (const info of uses) {
      if (!textures.has(info.index)) {
        const index = doc.textures.push({ ...doc.textures[info.index], source:image }) - 1;
        textures.set(info.index, index);
      }
      info.index = textures.get(info.index);
    }
  }
  doc.buffers[0].byteLength = size;
  const text = new TextEncoder().encode(JSON.stringify(doc));
  const jsonLength = align(text.length);
  const length = 28 + jsonLength + size;
  if (jsonLength > jsonLimit || length > maxOutput) throw Error('Enhanced GLB exceeds the output limits.');
  const output = new Uint8Array(length);
  const view = new DataView(output.buffer);
  [0x46546c67, 2, length, jsonLength, 0x4e4f534a].forEach((v,i) => view.setUint32(i*4,v,true));
  output.set(text,20);
  output.fill(32,20+text.length,20+jsonLength);
  view.setUint32(20+jsonLength,size,true);
  view.setUint32(24+jsonLength,0x004e4942,true);
  let cursor = 28+jsonLength;
  for (const chunk of chunks) {
    output.set(chunk,cursor);
    cursor += align(chunk.length);
  }
  return output;
}
