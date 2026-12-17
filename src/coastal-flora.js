import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial } from 'three';

const circle = Math.PI * 2;
const greens = [0x377b43, 0x629d41, 0x1d805a, 0x368b5d, 0x98b640];
const petals = [0xfff6d8, 0xffb122, 0xff6941, 0xfff8e8, 0xff4964];
const pollen = new Color(0xffae13), stem = new Color(0x548636);

// Local coordinates on the meadow. The bridge enters at +Z. One indexed
// mesh keeps the details out of scene picking, walk analysis and saves.
export function coastalFlora({ size, props = [], mobile = false }) {
  const group = new Group();
  if (!Number.isFinite(size) || size <= 0) return group;
  const half = size / 2;
  // The largest generated meadow is 12 m wide. A rescaled primitive must
  // not make the number of individual blades grow without a limit.
  const density = Math.min(size, 12);
  const positions = [], colors = [], indices = [];
  // Local seed keeps the planting stable when reopening an offline project.
  let seed = 137;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pick = list => new Color(list[Math.floor(random() * list.length)]);
  const edge = (x, z) => half - Math.max(Math.abs(x), Math.abs(z));
  function fits(x, z, r) {
    return edge(x, z) > r && Math.hypot(x, z) > 1.4 + r &&
      (z < -r || Math.abs(x) > 1.1 + r) &&
      !props.some(p => Math.hypot(p.x - x, p.z - z) < p.radius + r);
  }
  function point(x, y, z, color, light = 1) {
    colors.push(color.r * light, color.g * light, color.b * light);
    positions.push(x, y, z);
    return positions.length / 3 - 1;
  }
  function quad(a, b, c, d) {
    indices.push(a, b, c, b, d, c);
  }

  // Fold both halves of each leaf around a raised midrib. The alternating
  // highlights and dark roots give each tuft depth even without shadows.
  function leaf(x, y, z, angle, length, rise, arch, width, color) {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const n = mobile ? 3 : 5;
    const base = point(x, y, z, color, .23);
    for (let j = 1; j < n; j++) {
      const t = j / n, curve = Math.sin(Math.PI * t);
      const w = width * curve * (.7 + t * .6);
      const h = y + rise * t + arch * curve;
      const u = x + dx * length * t, v = z + dz * length * t;
      const k = point(u + w * dz, h, v - w * dx, color, .22 + .87 * t);
      point(u, h + w * .35, v, color, .48 + .97 * t);
      point(u - w * dz, h + w * .13, v + w * dx, color, .32 + .85 * t);
      if (j === 1) indices.push(base, k + 1, k, base, k + 2, k + 1);
      else {
        quad(k - 3, k - 2, k, k + 1);
        quad(k - 2, k - 1, k + 1, k + 2);
      }
    }
    const tip = point(x + dx * length, y + rise, z + dz * length, color, 1.48);
    indices.push(tip - 3, tip - 2, tip, tip - 2, tip - 1, tip);
  }

  function stalk(x, z, h, r) {
    const a = point(x - r, -.015, z, stem, .4);
    point(x + r, -.015, z, stem, .4);
    point(x, -.015, z + 1.6 * r, stem, .4);
    point(x - r, h, z, stem);
    point(x + r, h, z, stem);
    point(x, h, z + 1.6 * r, stem);
    for (let i = 0; i < 3; i++) {
      const next = a + (i + 1) % 3;
      quad(a + i, next, a + i + 3, next + 3);
    }
  }
  function rosette(x, z, r, flowering) {
    const offset = random() * circle;
    const tone = pick(greens);
    const leaves = mobile ? 10 : 16;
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
  function flower(x, z, h, color) {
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
    if (fits(x, z, .56)) rosette(x, z, .56, side > 0);
  }
  for (let i = 0; i < density * 5; i++) {
    const r = .22 + .38 * random();
    const a = random() * circle;
    const l = (half - r - random() * (half - r) * .63) / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
    const x = l * Math.cos(a), z = l * Math.sin(a);
    if (fits(x, z, r)) rosette(x, z, r, random() < .32);
    for (let j = 0; j < 3; j++) {
      const px = x + random() - .5, pz = z + random() - .5;
      const radius = .032 + .18 * random() ** 2;
      if (fits(px, pz, radius)) pebble(px, pz, radius);
    }
  }
  for (let i = 0; i < density * density * (mobile ? .38 : .67); i++) {
    const x = random() * size - half, z = random() * size - half;
    const color = pick(petals);
    for (let j = 0; j < 5; j++) {
      const px = x + (random() - .5) * .56, pz = z + (random() - .5) * .56;
      if (fits(px, pz, .08)) flower(px, pz, .14 + random() * .19, color);
    }
  }
  for (let i = 0; i < density * density * (mobile ? 4 : 9); i++) {
    const x = random() * size - half, z = random() * size - half;
    if (!fits(x, z, .18)) continue;
    const patch = Math.sin(3 * x + z) * Math.cos(z * 5 - x);
    const green = pick([0x95b444, 0x68a044, 0x79af45, 0xb3be53, 0x679f4f]);
    const height = .15 + random() * .091 + .075 * patch;
    for (let j = 0; j < 6; j++) {
      const a = random() * circle, dx = Math.cos(a), dz = Math.sin(a);
      const bend = .04 + .12 * random(), w = .008 + random() * .015;
      const h = height * (.52 + .48 * random());
      const base = point(x + dz * w, -.019, z - dx * w, green, .22);
      point(x - dz * w, -.019, z + dx * w, green, .22);
      point(x + dx * bend * .3 + dz * w, h * .62, z + dz * bend * .3 - dx * w, green, .89);
      point(x + dx * bend * .3 - dz * w, h * .62, z + dz * bend * .3 + dx * w, green, .89);
      point(x + dx * bend, h, z + dz * bend, green, 1.46);
      quad(base, base + 1, base + 2, base + 3);
      indices.push(base + 2, base + 3, base + 4);
    }
  }
  if (!indices.length) return group;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: .86 });
  const meadow = new Mesh(geometry, material);
  meadow.castShadow = meadow.receiveShadow = true;
  group.add(meadow);
  return group;
}
