import { DoubleSide, Matrix3, Vector2, Vector3 } from 'three';
import { readLocalGlb } from './glb.js';

export const MAX_ITEM_BYTES = 8 * 1024 * 1024;
export const MAX_ITEM_TRIANGLES = 40000;
const maxMaterials = 16;
const maxTexture = 768;
const fail = 'Invalid or unsupported AGC item.';
function check(ok, message = fail) {
  if (!ok) throw Error(message);
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, a) => n + a.byteLength, 0));
  let i = 0;
  for (const part of parts) {
    out.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), i);
    i += part.byteLength;
  }
  return out;
}

// The PNG is encoded from a fresh transparent canvas. Keep only pixel data,
// even on browsers that attach colour profiles or device-specific metadata.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});
function pngParts(bytes, writing) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  check(bytes.length >= 45 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a);
  const parts = [bytes.subarray(0, 8)];
  for (let i = 8; i + 12 <= bytes.length;) {
    const size = view.getUint32(i), end = i + 12 + size, type = view.getUint32(i + 4);
    check(end <= bytes.length);
    if (i === 8) {
      check(type === 0x49484452 && size === 13);
      for (const n of [view.getUint32(16),view.getUint32(20)]) check(n > 0 && n <= maxTexture);
      check(bytes[24] === 8 && [2,6].includes(bytes[25]) && !bytes[26] && !bytes[27] && !bytes[28]);
    } else if (type === 0x49454e44) {
      check(parts.length > 2 && !size && end === bytes.length);
    } else if (type !== 0x49444154) {
      check(writing && (bytes[i + 4] & 32)); // Ancillary chunk.
      i = end;
      continue;
    }
    let crc = 0xffffffff;
    for (let k = i + 4; k < end - 4; ++k) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[k]) & 255];
    check((~crc >>> 0) === view.getUint32(end - 4));
    parts.push(bytes.subarray(i, end));
    if (type === 0x49454e44) return parts;
    i = end;
  }
  throw Error(fail);
}

// Work in the original image's pixels. A bounding rectangle alone would copy
// other UV islands (including a table through the bearing hole). Rasterise the
// union of selected triangles at *source texel centres*, never a filtered or
// resized image of the whole scene.
function coverage(uv, w, h, step) {
  const mask = new Uint8Array(w * h);
  let budget = 32 * 1024 * 1024;
  for (let i = 0; i < uv.length; i += 6) {
    const x = uv[i], y = uv[i+1], u = uv[i+2], v = uv[i+3], s = uv[i+4], t = uv[i+5];
    const ax = u - x, ay = v - y, bx = s - x, by = t - y;
    const area = ax * by - ay * bx;
    if (!area) {
      // A constant UV can deliberately select a single colour swatch.
      if (step === 1 && !ax && !ay && !bx && !by)
        mask[Math.min(h-1, Math.floor(y/step)) * w + Math.min(w-1, Math.floor(x/step))] = 1;
      continue;
    }
    const left = Math.floor(Math.min(x,u,s)/step), right = Math.min(w, Math.ceil(Math.max(x,u,s)/step));
    const top = Math.floor(Math.min(y,v,t)/step), bottom = Math.min(h, Math.ceil(Math.max(y,v,t)/step));
    budget -= (right - left) * (bottom - top);
    check(budget >= 0, 'Too many overlapping UVs. Choose a smaller item.');
    for (let j = top; j < bottom; j++) {
      const dy = j * step + .5 - y;
      for (let k = left; k < right; k++) {
        if (mask[j*w+k]) continue;
        const dx = k * step + .5 - x;
        const a = (dx * by - dy * bx) / area, b = (dy * ax - dx * ay) / area;
        if (a >= 0 && b >= 0 && a + b <= 1) mask[j*w+k] = 1;
      }
    }
  }
  check(mask.includes(1), 'No texture pixels fall inside this selection. Adjust the outline.');
  return mask;
}

async function objectTexture(map, uv) {
  const image = map.image;
  const width = image?.width, height = image?.height;
  check(!map.isCompressedTexture && !map.channel &&
    [width,height].every(v => Number.isInteger(v) && v > 0 && v <= 8192),
    'Choose a scan with a readable base colour map up to 8192 pixels per side on UV 0.');
  const matrix = map.matrixAutoUpdate
    ? new Matrix3().setUvTransform(map.offset.x, map.offset.y, map.repeat.x, map.repeat.y,
      map.rotation, map.center.x, map.center.y)
    : map.matrix;
  const point = new Vector2();
  let x0 = width-1, y0 = height-1, x1 = 1, y1 = 1;
  for (let i = 0; i < uv.length; i += 2) {
    point.fromArray(uv, i).applyMatrix3(matrix);
    if (map.flipY) point.y = 1 - point.y;
    check(point.x >= -1e-6 && point.x <= 1.000001 && point.y >= -1e-6 && point.y <= 1.000001,
      'Tiled UVs outside the scan atlas are not supported. Choose an item inside one texture tile.');
    const x = uv[i] = Math.max(0, Math.min(width, point.x * width));
    const y = uv[i+1] = Math.max(0, Math.min(height, point.y * height));
    x0 = Math.min(x0, Math.floor(x)); x1 = Math.max(x1, Math.ceil(x));
    y0 = Math.min(y0, Math.floor(y)); y1 = Math.max(y1, Math.ceil(y));
  }
  x1 = Math.max(x0+1,x1); y1 = Math.max(y0+1,y1);
  const step = Math.ceil(Math.max(x1-x0,y1-y0) / maxTexture);
  const w = Math.ceil((x1-x0)/step), h = Math.ceil((y1-y0)/step);
  for (let i = 0; i < uv.length; i += 2) {
    uv[i] -= x0;
    uv[i+1] -= y0;
  }
  const mask = coverage(uv,w,h,step);
  for (let i = 0; i < uv.length; i += 2) {
    uv[i] /= w * step;
    uv[i+1] /= h * step;
  }

  // Read unscaled strips to bound temporary storage even for sparse UVs.
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently:true });
  check(ctx, 'Texture canvas unavailable. Close other scenes and retry.');
  const pixels = ctx.createImageData(w,h), data = pixels.data;
  const rgba = new Uint32Array(data.buffer);
  const stride = x1-x0;
  canvas.width = stride;
  canvas.height = 128;
  if (image.data) check(image.data instanceof Uint8Array && image.data.length === width*height*4);
  let strip = image.data, first = -128;
  for (let j = 0; j < h; ++j) {
    const row = y0 + j * step;
    if (!image.data && row >= first + 128) {
      first = row;
      const count = Math.min(128,y1-row);
      ctx.globalCompositeOperation = 'copy';
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, x0,row,stride,count, 0,0,stride,count);
      strip = ctx.getImageData(0,0,stride,count).data;
    }
    const start = image.data ? row * width + x0 : (row-first) * stride;
    for (let k = 0; k < w; ++k) {
      const src = (start + k * step)*4, dst = j*w+k;
      if (mask[dst] && strip[src+3]) data.set(strip.subarray(src,src+4), dst*4);
    }
  }
  // One texel of seam padding comes only from the masked object itself.
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) continue;
    const x = i % w;
    if (x && mask[i-1]) rgba[i] = rgba[i-1];
    else if (x < w-1 && mask[i+1]) rgba[i] = rgba[i+1];
    else if (mask[i-w]) rgba[i] = rgba[i-w];
    else if (mask[i+w]) rgba[i] = rgba[i+w];
  }
  canvas.width = w; canvas.height = h;
  ctx.putImageData(pixels,0,0);
  const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
  canvas.width = canvas.height = 0;
  check(blob, 'Could not encode the object texture.');
  return join(pngParts(new Uint8Array(await blob.arrayBuffer()),true));
}

const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;

// Rebuild one fixed, inert profile for both writing and validation. No source
// names, extras, transforms, unreferenced buffer ranges or extension objects.
const generated = 'Item with generated underside', aligned = 'Item with aligned underside';
function layout(parts, name) {
  check(name === undefined || name === generated || name === aligned);
  const views = [], accessors = [], materials = [], textures = [], images = [], primitives = [], data = [];
  let offset = 0, vertices = 0;
  function view(bytes) {
    const padding = (4 - bytes.byteLength % 4) % 4;
    const id = views.push({buffer:0,byteOffset:offset,byteLength:bytes.byteLength}) - 1;
    data.push(bytes, new Uint8Array(padding));
    offset += bytes.byteLength + padding;
    return id;
  }
  for (const {position, normal, uv, color, image, factor, metal, rough, both, mode, cutoff} of parts) {
    const count = position.length/3;
    vertices += count;
    check(count > 0 && count%3 === 0 && vertices <= MAX_ITEM_TRIANGLES*3);
    const attributes = {};
    function attribute(name, array, size, bounds) {
      check(array.length === size * count);
      attributes[name] = accessors.push({bufferView:view(array),componentType:5126,count,type:'VEC'+size,...bounds})-1;
    }
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    for (let i = 0; i < position.length; ++i) {
      const x = position[i], axis = i%3;
      check(Math.abs(x) <= 1e4);
      min[axis] = Math.min(min[axis], x);
      max[axis] = Math.max(max[axis], x);
      if (!axis) check(Math.abs(Math.hypot(normal[i],normal[i+1],normal[i+2])-1)<.001);
    }
    attribute('POSITION',position,3,{min,max});
    attribute('NORMAL',normal,3);
    const pbr = {baseColorFactor:factor,metallicFactor:metal,roughnessFactor:rough};
    check(Array.isArray(factor) && factor.length === 4 && factor.every(unit) && unit(metal) && unit(rough));
    check(typeof both === 'boolean' && ['MASK','BLEND','OPAQUE'].includes(mode) && (mode==='MASK' ? unit(cutoff) : cutoff===undefined));
    if (image) {
      check(uv?.every(unit));
      attribute('TEXCOORD_0',uv,2);
      const source = images.push({bufferView:view(image),mimeType:'image/png'})-1;
      pbr.baseColorTexture = {index:textures.push({source,sampler:0})-1};
    }
    if (color) {
      check(color.every(unit));
      attribute('COLOR_0',color,4);
    }
    primitives.push({attributes,material:materials.length});
    materials.push({pbrMetallicRoughness:pbr,doubleSided:both,alphaMode:mode,alphaCutoff:cutoff});
  }
  const json = {
    asset:{version:'2.0',generator:'AGC Item'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name}],
    meshes:[{primitives}],materials,accessors,bufferViews:views,buffers:[{byteLength:offset}],
  };
  if (images.length) Object.assign(json, {
    samplers:[{magFilter:9729,minFilter:9729,wrapS:33071,wrapT:33071}],textures,images,
  });
  const text = JSON.stringify(json);
  const header = new TextEncoder().encode(text.padEnd(Math.ceil(text.length/4)*4));
  const length = 28 + header.length + offset;
  check(length <= MAX_ITEM_BYTES, 'This item exceeds 8 MiB. Select a smaller part.');
  return {header,length,offset,data};
}

// A selection is already transformed into metres relative to its chosen
// pivot. Expand only the triangles that are drawn, grouped by their material.
export async function encodeItemGLB(mesh) {
  const geometry = mesh.geometry;
  const {position, normal, uv, color} = geometry.attributes;
  check(!geometry.index && position?.itemSize === 3 && position.count % 3 === 0,
    'Expected a triangle selection.');
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const {start, count} = geometry.drawRange;
  const groups = Array.isArray(mesh.material) && geometry.groups.length
    ? geometry.groups : [{start:0,count:position.count,materialIndex:0}];
  let total = 0;
  const batches = new Map();
  for (const group of groups) {
    const a = Math.max(group.start,start), b = Math.min(group.start+group.count,start+count,position.count);
    if (b <= a) continue;
    const m = materials[group.materialIndex];
    check(m && a%3===0 && b%3===0 && a>=0);
    if (m.visible === false) continue;
    total += b-a;
    check(total <= MAX_ITEM_TRIANGLES*3, 'Choose an item with up to 40,000 triangles.');
    if (!batches.has(m)) batches.set(m,[]);
    check(batches.size <= maxMaterials, 'An item supports up to 16 materials.');
    const indices = batches.get(m);
    for (let i = a; i < b; ++i) indices.push(i);
  }
  check(total, 'Select some visible triangles first.');
  const parts = [];
  for (const [m, indices] of batches) {
    const size = indices.length;
    const p = new Float32Array(size*3), n = new Float32Array(size*3);
    const coords = m.map && new Float32Array(size*2);
    const tint = m.vertexColors && color && new Float32Array(size*4);
    if (coords) check(uv?.itemSize === 2, 'This texture needs the original UV coordinates.');
    const v = new Vector3(), a = new Vector3(), b = new Vector3();
    for (let k = 0; k < size; k++) {
      const i = indices[k];
      v.fromBufferAttribute(position,i).toArray(p,k*3);
      if (coords) coords.set([uv.getX(i),uv.getY(i)],k*2);
      if (tint) tint.set([color.getX(i),color.getY(i),color.getZ(i),color.itemSize===4?color.getW(i):1],k*4);
      if (normal) v.fromBufferAttribute(normal,i).normalize().toArray(n,k*3);
    }
    for (let k = 0; k < n.length; k += 3) {
      if (n[k] || n[k+1] || n[k+2]) continue;
      const j = k - (k%9);
      v.fromArray(p,j);
      a.fromArray(p,j+3).sub(v).cross(b.fromArray(p,j+6).sub(v)).normalize();
      if (!a.lengthSq()) a.set(0,1,0);
      a.toArray(n,k);
    }
    parts.push({
      position:p,normal:n,uv:coords,color:tint,
      image:coords ? await objectTexture(m.map,coords) : null,
      factor:[...m.color.toArray(),m.opacity],metal:m.metalness??0,rough:m.roughness??1,
      both:m.side===DoubleSide,mode:m.alphaTest?'MASK':m.transparent?'BLEND':'OPAQUE',
      cutoff:m.alphaTest||undefined,
    });
  }
  const kind = mesh.userData.underside?.mode;
  const {header,length,offset,data} = layout(parts,kind==='generated'?generated:kind==='aligned'?aligned:undefined);
  return join([new Uint32Array([0x46546c67,2,length,header.length,0x4e4f534a]),header,
    new Uint32Array([offset,0x004e4942]),...data]);
}

// Accept only our own canonical layout, including exact attribute lengths,
// bounded PNGs, alignment padding and the absence of all external references.
export function validateItemGLB(input) {
  check((input instanceof Uint8Array || input instanceof ArrayBuffer) &&
    input.byteLength >= 28 && input.byteLength <= MAX_ITEM_BYTES);
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) :
    input.byteOffset || input.byteLength !== input.buffer.byteLength ? new Uint8Array(input) : input;
  const view = new DataView(bytes.buffer);
  const size = view.getUint32(12,true), start = 28+size;
  check(size <= 65536 && start <= bytes.length && view.getUint32(start-4,true) === 0x004e4942 &&
    view.getUint32(start-8,true) === bytes.length-start);
  const json = readLocalGlb(bytes.buffer);
  const primitives = json.meshes?.[0]?.primitives;
  check(Array.isArray(primitives) && primitives.length && primitives.length <= maxMaterials);
  let offset = 0;
  function consume(id, image = false) {
    const span = json.bufferViews?.[id];
    check(span && span.byteOffset === offset);
    const length = span.byteLength;
    const begin = start + offset;
    offset += length;
    while (offset%4) check(bytes[start + offset++] === 0);
    if (!image) {
      check(length%4 === 0);
      return new Float32Array(bytes.buffer,begin,length/4);
    }
    const png = bytes.subarray(begin,begin+length);
    pngParts(png,false);
    return png;
  }
  function attribute(index) {
    return consume(json.accessors?.[index]?.bufferView);
  }
  const parts = primitives.map(({attributes,material}) => {
    const m = json.materials?.[material];
    const pbr = m?.pbrMetallicRoughness;
    check(attributes && pbr);
    const p = attribute(attributes.POSITION), n = attribute(attributes.NORMAL);
    const texture = json.textures?.[pbr.baseColorTexture?.index];
    return {
      position:p,normal:n,
      uv:texture && attribute(attributes.TEXCOORD_0),
      image:texture && consume(json.images?.[texture.source]?.bufferView,true),
      color:attributes.COLOR_0===undefined ? null : attribute(attributes.COLOR_0),
      factor:pbr.baseColorFactor,metal:pbr.metallicFactor,rough:pbr.roughnessFactor,
      both:m.doubleSided,mode:m.alphaMode,cutoff:m.alphaCutoff,
    };
  });
  const canonical = layout(parts,json.nodes[0]?.name);
  check(canonical.length === bytes.length && canonical.header.length === size &&
    canonical.header.every((byte,i) => byte === bytes[i+20]));
  return json;
}
