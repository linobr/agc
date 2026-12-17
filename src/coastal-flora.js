import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Int16BufferAttribute, Mesh, MeshStandardMaterial, Vector4 } from 'three';

const circle = Math.PI * 2;
const greens = [0x266c4a, 0x548835, 0x16745c, 0x37804b, 0x8da942];
const petals = [0xfff6d8, 0xffbd35, 0xff7447, 0xfff8e8, 0xf7525c];
const pollen = new Color(0xffae13), stem = new Color(0x548636);
const clover = new Color(0x478045), oat = new Color(0xdcb562), grass = new Color(0x8ea93a);

// Resolve two travelling waves into spatial coefficients at planting time.
// Only four numbers change per frame, including on the software renderer.
function breezeMaterial(group) {
  const breeze = new Vector4(0, 0, 0, 0);
  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: .86 });
  material.onBeforeCompile = shader => {
    shader.uniforms.floraGust = { value: breeze };
    shader.vertexShader = `
      uniform vec4 floraGust;
      attribute vec4 floraBend;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec2 sway = vec2(.94, -.32) * dot(floraBend.xy, floraGust.xy)
                + vec2(.53, .83) * dot(floraBend.zw, floraGust.zw);
      transformed.xz += sway;
      transformed.y -= dot(sway, sway) / max(.06, 2. * position.y);
    `);
  };
  group.userData.update = (time, wind) => {
    if (!(time > 0 && wind > 0)) return breeze.setScalar(0);
    const gust = time * 1.93, ripple = time * 4.27;
    breeze.set(Math.sin(gust), Math.cos(gust), Math.sin(ripple), Math.cos(ripple))
      .multiplyScalar(Math.min(1, wind) * Math.min(1, time * 2));
  };
  return material;
}

// Local coordinates on the meadow. The bridge enters at +Z. One indexed
// mesh keeps the details out of scene picking, walk analysis and saves.
export function coastalFlora({ size, props = [], mobile = false, software = false }) {
  const group = new Group();
  if (!Number.isFinite(size) || size <= 0) return group;
  const compact = mobile || software;
  const half = size / 2;
  // The largest generated meadow is 12 m wide. A rescaled primitive must
  // not make the number of individual blades grow without a limit.
  const density = Math.min(size, 12);
  const positions = [], colors = [], indices = [], bends = [];
  // Local seed keeps the planting stable when reopening an offline project.
  let seed = 137;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pick = list => new Color(list[Math.floor(random() * list.length)]);
  // Reserve the full wind envelope. Shorter blades fill the fringes instead
  // of ending in a straight line at the footpath or a model boundary.
  function space(x, z) {
    let room = Math.min(half - Math.max(Math.abs(x), Math.abs(z)),
      Math.hypot(x, z) - 1.4, Math.hypot(x, Math.min(z, 0)) - 1.1);
    for (const p of props) room = Math.min(room, Math.hypot(p.x - x, p.z - z) - p.radius);
    return room;
  }
  const phase = new Vector4();
  let inverseHeight = 0;
  function plant(x, z, height, amplitude) {
    const wave = 1.52 * x - .7 * z + .35 * Math.sin(2 * z + x);
    const flutter = 3.6 * x + 4.4 * z;
    phase.set(.75 * Math.cos(wave), -.75 * Math.sin(wave), .25 * Math.cos(flutter), -.25 * Math.sin(flutter))
      .multiplyScalar(32767 * amplitude);
    inverseHeight = 1 / height;
  }
  function point(x, y, z, color, light = 1) {
    const t = Math.min(1, Math.max(0, y * inverseHeight));
    const weight = t * (.35 + .65 * t);
    bends.push(phase.x * weight, phase.y * weight, phase.z * weight, phase.w * weight);
    colors.push(color.r * light, color.g * light, color.b * light);
    positions.push(x, y, z);
    return positions.length / 3 - 1;
  }
  function quad(a, b, c, d) {
    indices.push(a, b, c, b, d, c);
  }

  // Fold both halves of each leaf around a raised midrib. The alternating
  // highlights and dark roots give each tuft depth even without shadows.
  function leaf(x, y, z, angle, length, rise, arch, width, color, n = compact ? 3 : 5) {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const tilt = Math.sin(angle * 3) * .31;
    const base = point(x, y, z, color, .23);
    for (let j = 1; j < n; j++) {
      const t = j / n, curve = Math.sin(Math.PI * t);
      const w = width * curve * (.7 + t * .6);
      const h = y + rise * t + arch * curve;
      const u = x + dx * length * t, v = z + dz * length * t;
      const k = point(u + w * dz, h + w * tilt, v - w * dx, color, .22 + .87 * t);
      point(u, h + w * .35, v, color, .48 + .97 * t);
      point(u - w * dz, h + w * (.13 - tilt), v + w * dx, color, .32 + .85 * t);
      if (j === 1) indices.push(base, k + 1, k, base, k + 2, k + 1);
      else {
        quad(k - 3, k - 2, k, k + 1);
        quad(k - 2, k - 1, k + 1, k + 2);
      }
    }
    const tip = point(x + dx * length, y + rise, z + dz * length, color, 1.48);
    indices.push(tip - 3, tip - 2, tip, tip - 2, tip - 1, tip);
  }

  function stalk(x, z, h, r, dx = 0, dz = 0) {
    const a = point(x - r, -.015, z, stem, .4);
    point(x + r, -.015, z, stem, .4);
    point(x, -.015, z + 1.6 * r, stem, .4);
    point(x + dx - r, h, z + dz, stem);
    point(x + dx + r, h, z + dz, stem);
    point(x + dx, h, z + dz + 1.6 * r, stem);
    for (let i = 0; i < 3; i++) {
      const next = a + (i + 1) % 3;
      quad(a + i, next, a + i + 3, next + 3);
    }
  }
  function rosette(x, z, r, flowering) {
    plant(x, z, r, r * .082);
    const offset = random() * circle;
    const tone = pick(greens);
    const leaves = compact ? 10 : 16;
    for (let i = 0; i < leaves; i++) {
      const t = i / leaves;
      const a = offset + i * 2.4;
      const reach = r * (.98 - .73 * t) * (.77 + random() * .23);
      const h = r * (.09 + .9 * t) * (.76 + random() * .24);
      const color = tone.clone().lerp(pick(greens), .38).multiplyScalar(.65 + t * .56);
      leaf(x, -.022, z, a, reach, h, r * (.18 + random() * .15), r * (.072 + random() * .12), color);
    }
    if (!flowering) return;
    // Alternating torch-like bracts above the leaves.
    stalk(x, z, r * 1.27, r * .015);
    const scarlet = new Color(0xf72f25);
    for (let i = 0; i < 6; i++) {
      leaf(x, r * (.91 + i * .07), z, offset + i * 3, r * (.29 - i * .041),
        r * (.14 + i * .025), -.04 * r, .067 * r, scarlet.clone().lerp(pollen, i * .18));
    }
  }
  // Arching stems carry opposite leaf pairs. Offset each crown and vary
  // the young growth so neighbouring shrubs don't share one silhouette.
  function shrub(x, z, r) {
    const offset = random() * circle;
    const shade = pick(greens);
    plant(x, z, r, r * .075);
    for (let i = 0; i < (compact ? 4 : 7); i++) {
      const a = offset + i * 2.4;
      const reach = r * (.23 + random() * .31);
      const dx = reach * Math.cos(a), dz = reach * Math.sin(a);
      const height = 1.14 * r - .66 * reach;
      stalk(x, z, height, .011 * r, dx, dz);
      for (let j = 0; j < 4; j++) {
        const t = .4 + j * .2;
        const spread = r * (.36 - .045 * j);
        const tone = shade.clone().lerp(grass, .06 + .47 * t * t);
        for (const side of [-1, 1]) {
          leaf(x + dx * t, height * t, z + dz * t, a + side * (1.32 - j * .24),
            spread, spread * (.16 + .58 * random()), spread * .21, spread * .36, tone, 2);
        }
      }
    }
  }
  function flower(x, z, h, color) {
    plant(x, z, h, h * .095);
    stalk(x, z, h, .004);
    const offset = random() * circle, r = .032 + random() * .04;
    const center = point(x, h, z, pollen);
    for (let i = 0; i < 5; i++) {
      const a = offset + i * circle / 5, u = r * Math.cos(a), v = r * Math.sin(a);
      const y = h + v * .58 + r * .22;
      const k = point(x + u * .62 + v * .4, y, z + v * .62 - u * .4, color);
      point(x + u, y + .013, z + v, color, 1.3);
      point(x + u * .62 - v * .4, y, z + v * .62 + u * .4, color, .85);
      indices.push(center, k + 2, k + 1, center, k + 1, k);
    }
  }
  function pebble(x, z, r) {
    inverseHeight = 0;
    const stone = pick([0xb6ac91, 0xbda583, 0x938f7e, 0xcfbe97]);
    const peak = point(x + r * .16, r * (.38 + .28 * random()), z, stone, 1.17);
    const start = random() * circle;
    for (let i = 0; i < 6; i++) {
      const a = start + i * circle / 6, l = r * (.8 + random() * .2);
      const u = l * Math.cos(a), v = l * Math.sin(a) * .73;
      const k = point(x + u, -.02, z + v, stone, .28);
      point(x + u * .78, r * (.16 + random() * .2), z + v * .78, stone, .93);
      const next = i === 5 ? peak + 1 : k + 2;
      quad(next, k, next + 1, k + 1);
      indices.push(next + 1, k + 1, peak);
    }
  }

  // Frame the bridge mouth, then grow irregular clusters round the coast.
  for (const side of [-1, 1]) {
    const x = side * 1.89, z = half - (side < 0 ? .85 : 1.04);
    const radius = Math.min(.56, space(x, z) * .9);
    if (radius > .2) rosette(x, z, radius, side > 0);
  }
  for (let i = 0; i < density * (software ? 3 : 4.4); i++) {
    const r = .22 + .41 * random();
    const a = random() * circle;
    const l = (half - r - random() * (half - r) * .63) / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
    const x = l * Math.cos(a), z = l * Math.sin(a);
    const radius = Math.min(r, space(x, z) * .9);
    if (radius > .2) {
      if (random() < .42) shrub(x, z, radius);
      else rosette(x, z, radius, random() < .32);
    }
    for (let j = 0; j < (compact ? 2 : 3); j++) {
      const px = x + random() - .5, pz = z + random() - .5;
      const radius = .032 + .18 * random() ** 2;
      if (space(px, pz) > radius) pebble(px, pz, radius);
    }
  }
  for (let i = 0; i < density * density * (software ? .24 : mobile ? .36 : .56); i++) {
    const x = random() * size - half, z = random() * size - half;
    const color = pick(petals);
    for (let j = 0; j < 5; j++) {
      const px = x + (random() - .5) * .56, pz = z + (random() - .5) * .56;
      if (space(px, pz) > .107) flower(px, pz, .18 + random() * .18, color);
    }
  }
  // Stratified sampling fills bald spots. Colour and height follow the
  // same broad moisture bands, with straw tips in the drier grass.
  const rows = Math.ceil(density * (software ? 2.3 : mobile ? 3.1 : 4));
  for (let i = 0; i < rows * rows; i++) {
    const x = (i % rows + random()) * size / rows - half;
    const z = (Math.floor(i / rows) + random()) * size / rows - half;
    const r = Math.min(.21, space(x, z));
    if (r < .046) continue;
    const moisture = .5 + .25 * Math.sin(2.43 * x + z + Math.sin(z))
      + .25 * Math.cos(2.15 * z - .31 * x + Math.sin(1.3 * x));
    const dry = Math.max(0, .8 - moisture - random() * .34);
    const green = grass.clone().lerp(clover, moisture).lerp(oat, dry * dry);
    const height = (.09 + .15 * moisture + random() * .071) * (.26 + 3.52 * r);
    plant(x, z, height, .15 * r);
    const angle = random() * circle;
    for (let j = 0; j < (compact ? 4 : 5); j++) {
      const a = angle + j * 2.4, dx = Math.cos(a), dz = Math.sin(a);
      const bend = r * (.26 + .26 * random()), w = r * (.054 + .071 * random());
      const offset = r * (random() * .43 - .19);
      const u = x + dx * offset, v = z + dz * offset;
      const h = height * (.54 + .46 * random());
      const base = point(u + dz * w, -.013, v - dx * w, green, .28);
      point(u - dz * w, -.013, v + dx * w, green, .28);
      // Most blades are a single triangle. Bend a few taller ones over
      // each patch to break up its silhouette at eye level.
      if (j < (compact ? 1 : 2)) {
        point(u + dx * bend * .3 + dz * w, h * .62, v + dz * bend * .3 - dx * w, green, .83);
        point(u + dx * bend * .3 - dz * w, h * .62, v + dz * bend * .3 + dx * w, green, .83);
        quad(base, base + 1, base + 2, base + 3);
      }
      const tip = point(u + dx * bend, h, v + dz * bend, green, 1.22 + dry * .65);
      indices.push(tip - 2, tip - 1, tip);
    }
  }
  if (!indices.length) return group;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('floraBend', new Int16BufferAttribute(bends, 4, true));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += .06;
  const meadow = new Mesh(geometry, breezeMaterial(group));
  meadow.castShadow = meadow.receiveShadow = true;
  group.add(meadow);
  return group;
}
