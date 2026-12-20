import {
  BoxGeometry, Color, CylinderGeometry, DataTexture, Float32BufferAttribute, Group,
  LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial,
  RepeatWrapping, SRGBColorSpace, TorusGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Each build has its own stream. Project reloads and undo keep the same boards.
function sequence(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Periodic value noise. The power-of-two grids also wrap when growth rings
// bend across the bottom of the tile or a board reverses the grain direction.
function field(width, height, random) {
  const grid = Float32Array.from({ length: width * height }, () => 2 * random() - 1);
  return (u, v) => {
    const x = u * width, y = v * height, i = Math.floor(x), j = Math.floor(y);
    const left = i & (width - 1), right = (i + 1) & (width - 1);
    const low = (j & (height - 1)) * width, high = ((j + 1) & (height - 1)) * width;
    const a = x - i, b = y - j, t = a * a * (3 - 2 * a), f = b * b * (3 - 2 * b);
    return (1 - f) * ((1 - t) * grid[low + left] + t * grid[low + right])
      + f * ((1 - t) * grid[high + left] + t * grid[high + right]);
  };
}

function tile(data, width, height, mobile) {
  const texture = new DataTexture(new Uint8Array(data.buffer), width, height);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = mobile ? 2 : 4;
  texture.needsUpdate = true;
  return texture;
}

// A texel provides sRGB colour, surface height in mm and linear roughness.
// Sample both neighbours across tile edges for continuous tangent normals.
function finish(width, height, metresU, metresV, mobile, pixel) {
  const rgb = new Uint8ClampedArray(width * height * 4);
  const relief = !mobile && new Float32Array(width * height);
  const response = !mobile && new Uint8ClampedArray(rgb.length);
  let mean = 0;
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    const [r, g, b, mm, roughness, metalness = 0] = pixel((x + .5) / width, (y + .5) / height);
    const p = i * 4;
    rgb[p] = r;
    rgb[p + 1] = g;
    rgb[p + 2] = b;
    rgb[p + 3] = 255;
    if (mobile) mean += roughness;
    else {
      relief[i] = mm;
      response[p] = response[p + 3] = 255;
      response[p + 1] = 255 * roughness;
      response[p + 2] = 255 * metalness;
    }
  }
  const map = tile(rgb, width, height, mobile);
  map.colorSpace = SRGBColorSpace;
  if (mobile) return { map, roughness: mean / (width * height) };

  const normal = new Uint8ClampedArray(rgb.length);
  const du = width / (2000 * metresU), dv = height / (2000 * metresV);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    const dx = (relief[x ? i - 1 : i + width - 1] - relief[x + 1 < width ? i + 1 : i - width + 1]) * du;
    const dy = (relief[y ? i - width : i + relief.length - width]
      - relief[y + 1 < height ? i + width : x]) * dv;
    const z = 127.5 / Math.sqrt(1 + dx * dx + dy * dy);
    normal[4 * i] = 127.5 + z * dx;
    normal[4 * i + 1] = 127.5 + z * dy;
    normal[4 * i + 2] = 127.5 + z;
    normal[4 * i + 3] = 255;
  }
  return { map, roughness: 1, roughnessMap: tile(response, width, height, false),
    normalMap: tile(normal, width, height, false) };
}

const tau = Math.PI * 2;
const grainLength = 2.4, grainWidth = .8;

export function timber(mobile) {
  const random = sequence(205), n = mobile ? 256 : 512;
  const warp = field(4, 8, random), weather = field(8, 16, random);
  const streak = field(8, 64, random), splits = field(8, n / 2, random), pores = field(128, n / 2, random);
  const knots = [[.12,.32], [.36,.1], [.51,.57], [.83,.76], [.76,.24]];
  return finish(n, n / 2, grainLength, grainWidth, mobile, (u, v) => {
    let bend = 0, knot = 0;
    for (const [x, y] of knots) {
      const dx = (u - x) * 11, dy = (v - y) * 17;
      const d = dx * dx + dy * dy;
      if (d >= 1) continue;
      bend -= dy * (1 - d) ** 3 * .068;
      knot += .8 * Math.max(0, 1 - 16 * d) + (1 - d) ** 4 * (.2 + .17 * Math.sin(d * 135));
    }
    // Dense latewood stands a little proud as softer fibres weather away.
    const s = v + bend + .012 * warp(u,v) + .005 * Math.sin(tau * (u + 2 * v));
    const ring = Math.max(0, Math.sin(tau * (30 * s + .42 * warp(u, 2 * s)))) ** 4;
    const fibre = streak(u,s), pore = pores(u,s), check = Math.max(0, splits(u,s) - .45) * 2;
    const salt = weather(u,s) * 12 + warp(u,s) * 8;
    const value = 14 * fibre + 11 * pore - 24 * ring - 64 * knot - 52 * check;
    const relief = .6 * fibre + .62 * pore + .62 * ring - 1.9 * check - .85 * knot;
    const rough = .69 + .11 * fibre - .09 * ring + .18 * check - .1 * pore + .004 * salt;
    return [177 + value + salt * .65, 132 + value + salt, 88 + value + salt * 1.4, relief, rough];
  });
}

function ironFinish(mobile) {
  if (mobile) return { roughness:.48, metalness:.52 };
  const random = sequence(604);
  const patina = field(8, 8, random), scratches = field(8, 64, random), pits = field(64, 64, random);
  const maps = finish(64, 64, .09, .06, false, (u, v) => {
    const grain = pits(u,v), rust = Math.max(0, patina(u,v) + .4 * grain);
    const scratch = Math.max(0, scratches(u,v) - .38);
    const value = 212 + 25 * grain + 48 * scratch;
    return [value + 43 * rust, value - 76 * rust, value + 8 - 121 * rust,
      .22 * grain + .2 * rust - .26 * scratch, .44 + .34 * rust - .24 * scratch, .68 - .55 * rust];
  });
  return { ...maps, metalness:1, metalnessMap:maps.roughnessMap };
}

function hemp(mobile) {
  return finish(64, 32, .05, .036, mobile, (u,v) => {
    const twist = tau * (u * 4 - v), strand = Math.cos(twist);
    const fibre = Math.cos(5 * twist + 2 * tau * v);
    const gap = Math.max(0, -strand) ** 4;
    const value = 18 * strand + 8 * fibre - 38 * gap;
    return [218 + value, 185 + value, 135 + value,
      .66 * strand + .13 * fibre - .4 * gap, .86 - .075 * strand - .04 * fibre];
  });
}

function tint(geometry, color) {
  const colors = new Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
  const c = new Color(color);
  for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
  geometry.setAttribute('color', colors);
  return geometry;
}

// Visual replacement only. All surfaces and fittings stay inside the
// existing box colliders. The bridge runs along the island's local Z axis.
export function coastalBridge({ pieces, mobile = false, finish = 'wood' }) {
  const group = new Group(), wood = [], iron = [], rope = [];
  const random = sequence(57);
  const posts = pieces.filter(p => p.name === 'Post');

  function board(center, size, axis, radius, shade = 1) {
    const g = new RoundedBoxGeometry(...size, 1, radius);
    const { position, normal, uv } = g.attributes;
    const colors = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
    const u = random(), v = random(), flip = random() < .5 ? 1 : -1;
    const value = shade * (.78 + random() * .32), wear = random() * .14;
    for (let i = 0; i < position.count; i++) {
      // Use metres along the beam, including on its narrow vertical faces.
      const face = Math.floor(i * 6 / position.count) >> 1;
      const along = face === axis ? (axis + 1) % 3 : axis;
      const across = 3 - along - face;
      uv.setXY(i, u + flip * position.getComponent(i, along) / grainLength,
        v + position.getComponent(i, across) / grainWidth);
      const edge = Math.abs(normal.getComponent(i, face)) < .99;
      const light = value * (face === axis ? .67 : edge ? 1.15 : 1) * (1 + .21 * position.getY(i) / size[1]);
      colors.setXYZ(i, light, light * (1 + wear), light * (1 + 2 * wear));
    }
    g.setAttribute('color', colors);
    wood.push(g.translate(...center));
  }

  function bolt(x, y, z, horizontal = false) {
    const g = new CylinderGeometry(.012, .016, .007, mobile ? 6 : 8).toNonIndexed();
    if (horizontal) g.rotateZ(Math.PI / 2);
    iron.push(tint(g, 0x5c5550).translate(x,y,z));
  }

  function lashing(x, y, z, width, depth, post, turns) {
    // Stretch each loop on the four straight runs only. The strands retain
    // their circular section and the corners sit snugly around the beam.
    const sides = mobile ? 8 : 12;
    // Use the stretched centreline for an even twist density on corners and
    // straight runs. Whole repeats keep the last strand joined to the first.
    const arc = [0];
    let lastX, lastY;
    for (let i = 0; i <= sides; i++) {
      const angle = (i + .5) * tau / sides;
      const a = Math.cos(angle), b = Math.sin(angle);
      const px = .011 * a + Math.sign(a) * (width / 2 - .006);
      const py = .011 * b + Math.sign(b) * (depth / 2 - .006);
      if (i) arc.push(arc[i - 1] + Math.hypot(px - lastX, py - lastY));
      lastX = px;
      lastY = py;
    }
    const density = Math.max(1, Math.round(arc[sides] / .05)) / arc[sides];
    for (let j = 0; j < turns; j++) {
      const g = new TorusGeometry(.011, .0058, mobile ? 4 : 5, sides).rotateZ(Math.PI / sides);
      const { position, uv } = g.attributes;
      const offset = (j - (turns - 1) / 2) * .011;
      for (let i = 0; i < position.count; i++) {
        const a = position.getX(i), b = position.getY(i);
        position.setXYZ(i, a + Math.sign(a) * (width / 2 - .006),
          b + Math.sign(b) * (depth / 2 - .006), position.getZ(i) + offset);
        uv.setX(i, arc[i % (sides + 1)] * density + j * .14);
      }
      if (post) g.rotateX(-Math.PI / 2);
      rope.push(g.translate(x,y,z));
    }
  }

  for (const {name, position:[x,y,z], scale:[w,h,d]} of pieces) {
    if (name === 'Bridge deck' || name === 'Pier deck') {
      // Generated spans are at most 12 m. Keep subdivision bounded for
      // stretched decks, too.
      const top = y + h / 2, count = Math.min(72, Math.max(1, Math.round(d / .19)));
      // A recessed dark bed under the seams gives the boards contact shade
      // even when shadows are disabled on lower-power devices.
      board([x, top - .096, z], [w - .035, .022, d], 2, .005, .16);
      for (const side of [-1, 0, 1])
        board([x + side * w * .38, y - .046, z], [.135, h - .092, d], 2, .007, .58);
      let a = z - d / 2;
      for (let i = 1; i <= count; i++) {
        const b = z - d / 2 + i * d / count + (i === count ? 0 : .02 * (random() - .5));
        const centre = (a + b) / 2, height = top - .0038 - random() * .002;
        board([x, height - .041, centre], [w - random() * .02, .082, b - a - .005], 0, .005);
        for (const side of [-1,1])
          bolt(x + side * w * .38, height, centre + .017 * (random() - .5));
        a = b;
      }
    } else if (name === 'Post') {
      const cap = y + h / 2, foot = y - h / 2;
      board([x, y, z], [w - .022, h, d - .022], 1, .009, .62);
      for (const [at, thickness] of [[foot + .11,.07],[cap - .044,.029]]) {
        const band = mobile ? new BoxGeometry(w - .009, thickness, d - .009).toNonIndexed()
          : new RoundedBoxGeometry(w - .009, thickness, d - .009, 1, .003);
        iron.push(tint(band, 0x454649).translate(x,at,z));
        bolt(x - Math.sign(x) * (w / 2 - .004), at, z, true);
      }
      lashing(x, cap - .205, z, w - .022, d - .022, true, 5);
    } else if (name === 'Rail') {
      const joints = posts.filter(p => Math.abs(p.position[0] - x) < .01 &&
        Math.abs(p.position[2] - z) < d / 2).map(p => p.position[2]).sort((a,b) => a - b);
      if (joints.length < 2) board([x,y,z], [w,h,d], 2, .008);
      for (let i = 1; i < joints.length; i++) {
        const a = joints[i - 1], b = joints[i];
        if (b - a < .12) continue;
        board([x,y,(a+b)/2], [w - .022,h - .022,b-a-.1], 2, .008, .92);
        if (y > .5 && b - a > .25) for (const wrap of [a+.09,b-.09])
          lashing(x, y, wrap, w - .022, h - .022, false, 3);
      }
    }
  }
  function batch(name, geometries, options) {
    const mesh = new Mesh(mergeGeometries(geometries), new MeshStandardMaterial(options));
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (wood.length) {
    const surface=finish==='stone'?{color:0x858c98,roughness:.9}:
      finish==='metal'?{color:0x91acbf,metalness:.62,roughness:.36}:{vertexColors:true,...timber(mobile)};
    batch(finish==='wood'?'Weathered timber':finish, wood, surface);
  }
  if (iron.length) batch('Iron fittings', iron, { vertexColors:true, ...ironFinish(mobile) });
  if (rope.length) batch('Hemp lashings', rope, hemp(mobile));
  return group;
}
