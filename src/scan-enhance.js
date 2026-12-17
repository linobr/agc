import * as THREE from 'three';
import { triangleCount } from './scan-optimize.js';

// Enhancement v1 is a render layer over the selected scan. The original mesh,
// any crops, and their collision data remain the source for subsequent edits.
const CREASE = Math.cos(50 * Math.PI / 180);
const SOFT_EDGE = Math.cos(25 * Math.PI / 180);
const MAX_FAN = 48;
const MAX_BYTES = 192 * 1024 * 1024;
const nextCorner = i => i % 3 === 2 ? i - 2 : i + 1;
const yieldFrame = () => new Promise(resolve => setTimeout(resolve, 0));

async function topology(g, positions, progress) {
  const count = triangleCount(g) * 3;
  const source = new Uint32Array(count);
  const head = new Int32Array(positions.count).fill(-1);
  const next = new Int32Array(count);
  const owner = new Uint32Array(positions.count);
  const groups = new Uint32Array(count);
  const degree = new Uint32Array(positions.count);
  const faces = new Float32Array(count);
  const seen = new Map();
  // Weld exactly for shading only. Attributes are always copied using the
  // original vertex id so neither UV seams nor vertex colours get averaged.
  for (let i = 0; i < positions.count; i++) {
    const key = positions.getX(i) + ',' + positions.getY(i) + ',' + positions.getZ(i);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    owner[i] = first ?? i;
    if (i % 24000 === 23999) { await yieldFrame(); progress('Checking scan seams…'); }
  }
  seen.clear();
  for (const group of g.groups) groups.fill(group.materialIndex, group.start, group.start + group.count);
  for (let i = 0; i < count; i++) {
    const id = g.index ? g.index.getX(i) : i;
    if (id >= positions.count) throw new Error('Invalid scan index.');
    const v = owner[id];
    source[i] = id;
    next[i] = head[v];
    head[v] = i;
    degree[v]++;
  }
  return { source, owner, head, next, groups, degree, faces };
}

async function faceNormals({ source, faces }, positions, progress) {
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  for (let i = 0; i < source.length; i += 3) {
    a.fromBufferAttribute(positions, source[i]);
    b.fromBufferAttribute(positions, source[i + 1]);
    c.fromBufferAttribute(positions, source[i + 2]);
    b.sub(a).cross(c.sub(a)).normalize().toArray(faces, i);
    if (i % 90000 === 89997) { await yieldFrame(); progress('Checking surface angles…'); }
  }
}

// Operate only on the unambiguous, gently sloping interior of a surface.
// Open edges, extreme points, texture seams and creases stay pinned.
async function refine(g, topology, options, progress) {
  const { source, owner, head, next, degree, faces, groups } = topology;
  const p = g.attributes.position;
  const result = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  const boundary = new Int32Array(p.count).fill(-1);
  const incoming = new Uint8Array(p.count);
  const bounds = new THREE.Box3().setFromBufferAttribute(p);
  const span = bounds.getSize(new THREE.Vector3()).length();
  const gap = Math.min(.02, span * .01);
  const inset = bounds.clone().expandByScalar(-span * 1e-7);
  const center = new THREE.Vector3(), offset = center.clone(), edge = center.clone();
  const normal = center.clone(), ref = center.clone(), n = center.clone();
  const reverse = new Map();
  let moved = 0;
  for (let id = 0; id < p.count; id++) {
    if (id % 6000 === 5999) { await yieldFrame(); progress('Checking borders and small gaps…'); }
    center.fromBufferAttribute(p, id).toArray(result.array, 3 * id);
    const first = head[id];
    if (first === -1 || degree[id] > MAX_FAN) continue;
    reverse.clear();
    normal.set(0, 0, 0);
    offset.set(0, 0, 0);
    ref.fromArray(faces, first - first % 3);
    let safe = true, shortest = Infinity, altitude = Infinity;
    for (let i = first; i !== -1; i = next[i]) {
      const prev = source[nextCorner(nextCorner(i))];
      n.fromArray(faces, i - i % 3);
      if (source[i] !== id || ref.dot(n) < .92 || groups[i] !== groups[first] || reverse.has(prev)) {
        safe = false;
        break;
      }
      reverse.set(prev, i);
      normal.add(n);
      edge.fromBufferAttribute(p, source[nextCorner(i)]).sub(center);
      offset.add(edge);
      shortest = Math.min(shortest, edge.length());
      if (options.smooth) {
        // The altitude guards against long, very thin triangles even when
        // each incident edge is long enough to allow a larger displacement.
        n.fromBufferAttribute(p, prev).sub(center);
        const base = edge.distanceTo(n);
        altitude = Math.min(altitude, base ? edge.cross(n).length() / base : 0);
      }
    }
    if (!safe) continue;
    let open = -1;
    for (let i = first; i !== -1; i = next[i]) {
      const to = source[nextCorner(i)];
      if (reverse.delete(to)) continue;
      if (open !== -1 || owner[to] !== to) { safe = false; break; }
      open = i;
    }
    if (!safe) continue;
    if (open !== -1) {
      if (reverse.size !== 1) continue;
      boundary[id] = open;
      const to = source[nextCorner(open)];
      incoming[to] = Math.min(2, incoming[to] + 1);
    } else if (options.smooth && degree[id] >= 3 && inset.containsPoint(center)) {
      // Unit normals agree on a noisy flat wall but diverge across a ridge.
      // Fade the displacement out before the hard crease cutoff above.
      const alignment = normal.length() / degree[id];
      const strength = THREE.MathUtils.smoothstep(alignment, .985, .998);
      if (!strength) continue;
      // Normal-only displacement avoids sliding colours along a textured wall.
      // Limit movement by both local sampling distance and scan dimensions.
      const limit = Math.min(.002, span * .001, shortest * .06, altitude * .06);
      const delta = strength * THREE.MathUtils.clamp(offset.dot(normal.normalize()) * .35 / degree[id], -limit, limit);
      if (Math.abs(delta) > 1e-8) {
        center.addScaledVector(normal, delta).toArray(result.array, 3 * id);
        moved++;
      }
    }
  }
  const patches = [];
  // Only a complete three-edge loop with matching winding and material.
  // Its edges must border a nearly coplanar surface on every side. Never
  // patch an intentional crop or extrapolate across a UV atlas seam.
  if (options.patch && g.groups.length <= 1) {
    const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
    const uv = g.attributes.uv;
    const closeUV = (x, y) => !uv || Math.hypot(uv.getX(x) - uv.getX(y), uv.getY(x) - uv.getY(y)) < .04;
    const along = v => boundary[v] >= 0 && incoming[v] === 1 ? source[nextCorner(boundary[v])] : -1;
    for (let i = 0; i < boundary.length && patches.length < 3 * 2048; i++) {
      const j = along(i);
      if (j <= i) continue;
      const k = along(j);
      if (k <= i || j === k || along(k) !== i) continue;
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j); c.fromBufferAttribute(p, k);
      if (Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) > gap) continue;
      if (!closeUV(i,j) || !closeUV(j,k) || !closeUV(k,i)) continue;
      normal.subVectors(c, a).cross(b.sub(a)).normalize();
      if ([i,j,k].every(v => normal.dot(n.fromArray(faces, boundary[v] - boundary[v] % 3)) > .96))
        patches.push(i, k, j);
    }
  }
  // If a sliver would invert or collapse, keep the original shape globally.
  if (moved) {
    for (let i = 0; i < source.length; i += 3) {
      center.fromBufferAttribute(result, source[i]);
      edge.fromBufferAttribute(result, source[i+1]).sub(center);
      offset.fromBufferAttribute(result, source[i+2]).sub(center);
      ref.fromArray(faces, i);
      if (ref.lengthSq() && edge.cross(offset).normalize().dot(ref) < .95) { moved = 0; break; }
    }
    if (moved) await faceNormals(topology, result, progress);
  }
  return { positions: moved ? result : p, moved, patches };
}

async function shade(g, topology, { positions, patches }, progress) {
  const { source, owner, groups, head, next, degree, faces } = topology;
  const count = source.length;
  const normals = new Float32Array(count * 3);
  const origins = new Uint32Array(count);
  const indices = new Uint32Array(count + patches.length);
  const firstUse = new Int32Array(positions.count).fill(-1);
  const normal = new THREE.Vector3(), ref = normal.clone(), n = normal.clone();
  let vertices = 0;
  for (let i = 0; i < count; i++) {
    const id = source[i], v = owner[id];
    ref.fromArray(faces, i - i % 3);
    normal.set(0, 0, 0);
    // Non-manifold fans with extreme valence deliberately stay faceted.
    if (degree[v] <= MAX_FAN) {
      for (let j = head[v]; j !== -1; j = next[j]) {
        n.fromArray(faces, j - j % 3);
        if (groups[i] === groups[j]) {
          const alignment = ref.dot(n);
          if (alignment >= SOFT_EDGE) normal.add(n);
          else if (alignment > CREASE)
            normal.addScaledVector(n, THREE.MathUtils.smoothstep(alignment, CREASE, SOFT_EDGE));
        }
      }
    }
    if (!normal.lengthSq()) normal.copy(ref);
    if (!normal.lengthSq()) normal.set(0, 1, 0);
    normal.normalize();
    let dest = firstUse[id];
    // A hard edge may require an additional vertex, never a moved UV.
    if (dest < 0 || normal.dot(n.fromArray(normals, 3 * dest)) < .999999) {
      dest = vertices++;
      if (firstUse[id] === -1) firstUse[id] = dest;
      origins[dest] = id;
      normal.toArray(normals, 3 * dest);
    }
    indices[i] = dest;
    if (i % 24000 === 23999) { await yieldFrame(); progress('Smoothing light across the scan…'); }
  }
  patches.forEach((id, i) => { indices[count + i] = firstUse[id]; });
  const result = new THREE.BufferGeometry();
  result.setIndex(new THREE.BufferAttribute(indices, 1));
  result.setAttribute('normal', new THREE.BufferAttribute(normals.slice(0, 3 * vertices), 3));
  for (const [key, attr] of Object.entries({ ...g.attributes, position: positions })) {
    if (key === 'normal') continue;
    const size = attr.itemSize, values = new Float32Array(vertices * size);
    for (let i = 0; i < vertices; i++) {
      for (let k = 0; k < size; k++) values[i * size + k] = attr.getComponent(origins[i], k);
    }
    result.setAttribute(key, new THREE.BufferAttribute(values, size));
  }
  for (const group of g.groups) result.addGroup(group.start, group.count + patches.length, group.materialIndex);
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

// Limit both transient topology storage and the maximum expanded vertex data.
// Recheck even when opening a saved recipe or running an offline export.
export function checkEnhancementBudget(geometries) {
  let bytes = 0;
  for (const g of geometries) {
    const corners = triangleCount(g) * 3;
    const stride = Object.values(g.attributes).reduce((s,a) => s + a.itemSize, 0);
    bytes += corners * (64 + 4 * stride) + g.attributes.position.count * 100;
  }
  if (bytes > MAX_BYTES) throw new Error('Enhancement needs a smaller mesh. Build Optimized first or crop the scan.');
}

// Compare scales at the same UV. Avoid lateral taps into neighbouring islands.
// Mipmaps can themselves straddle seams, so reject strong colour or alpha jumps.
function detailShader(shader) {
  const map = THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', `
    {
      const vec3 luma = vec3(.2126, .7152, .0722);
      vec4 midMip = texture2D( map, vMapUv, 1.0 );
      vec4 coarseMip = texture2D( map, vMapUv, 2.0 );
      vec3 softer = midMip.rgb;
      vec3 rgb = sampledDiffuseColor.rgb;
      float peak = max(rgb.r, max(rgb.g, rgb.b));
      float value = max(.04, dot(rgb, luma));
      vec4 delta = max(abs(sampledDiffuseColor - midMip), abs(sampledDiffuseColor - coarseMip));
      float edge = max(delta.r, max(delta.g, delta.b)) / max(.05, peak);
      float safe = (1.0 - smoothstep(.14, .36, edge)) * (1.0 - smoothstep(.005, .05, delta.a));

      // Boost consistent contrast across scales. Soften only weak, isolated grain.
      float fine = dot(rgb - softer, luma);
      float broad = dot(softer - coarseMip.rgb, luma);
      float agreement = smoothstep(.2, .55, sign(fine) * broad / max(abs(fine), .001));
      float grain = 1.0 - smoothstep(.052, .15, abs(fine) / value);
      float detail = clamp(mix(-.36 * grain, .24, agreement) * fine / value, -.035, .035);
      float room = max(0.0, 1.0 - peak);
      sampledDiffuseColor.rgb *= 1.0 + min(room, .09 * room + safe * detail);
      diffuseColor *= sampledDiffuseColor;
    }`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', map);
}

export async function createVisual(scan, progress = () => {}) {
  const { cleanup, analysis, derived, optimized } = scan;
  const base = cleanup.mode === 'optimized' ? optimized : cleanup.mode === 'cleaned' ? derived : null;
  const geometries = base?.geometries ?? analysis.records.map(r => r.geometry);
  const enhanced = cleanup.enhance;
  const repaired = !!(base && cleanup.auto && analysis.records.some(r => r.badNormals));
  if (!enhanced && !repaired) return null;
  if (enhanced) {
    if (analysis.limited) throw new Error('Enhancement requires a static, supported scan within the analysis limit.');
    checkEnhancementBudget(geometries);
  }
  const copies = new Map(), layers = [];
  const collision = enhanced ? new THREE.Group() : null;
  if (collision) collision.matrixAutoUpdate = false;
  let moved = 0, filled = 0, triangles = 0, textured = 0;
  function material(m) {
    if (!m || copies.has(m)) return copies.get(m);
    const copy = m.clone();
    if ('flatShading' in copy) copy.flatShading = false;
    if (enhanced?.detail && m.map && !m.map.isVideoTexture && (m.isMeshStandardMaterial || m.isMeshBasicMaterial)) {
      copy.onBeforeCompile = detailShader;
      textured++;
    }
    copies.set(m, copy);
    return copy;
  }
  // Texture objects are shared with the source material. Dispose clones only.
  function dispose() {
    for (const layer of layers) if (layer.owned) layer.geometry.dispose();
    for (const copy of copies.values()) copy.dispose();
  }
  try {
    for (const [i, g] of geometries.entries()) {
      const r = analysis.records[i];
      const layer = { geometry: g, material: r.material };
      layers.push(layer);
      if (enhanced) {
        const fallback = new THREE.Mesh(g, r.material);
        fallback.matrixAutoUpdate = false;
        fallback.matrix.copy(r.matrix);
        collision.add(fallback);
        if (!triangleCount(g)) continue;
        if (i % 32 === 0) { await yieldFrame(); progress('Preparing a separate render mesh…'); }
        const links = await topology(g, g.attributes.position, progress);
        await faceNormals(links, g.attributes.position, progress);
        const patch = enhanced.patch && !(base && (cleanup.crop || cleanup.crops.length));
        const changes = enhanced.smooth || patch ? await refine(g, links, { ...enhanced, patch }, progress)
          : { positions: g.attributes.position, patches: [], moved: 0 };
        moved += changes.moved;
        filled += changes.patches.length / 3;
        layer.geometry = await shade(g, links, changes, progress);
        layer.owned = true;
      }
      if (enhanced || r.badNormals)
        layer.material = Array.isArray(r.material) ? r.material.map(material) : material(r.material);
      triangles += triangleCount(layer.geometry);
    }
    return { layers, collision, dispose, moved, filled, textured, triangles };
  } catch (error) { dispose(); throw error; }
}
