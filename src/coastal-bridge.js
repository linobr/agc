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

function tile(width, height, pixel, mobile) {
  const data = new Uint8ClampedArray(width * height * 4);
  let i = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = pixel(x / width, y / height);
    data[i++] = r;
    data[i++] = g;
    data[i++] = b;
    data[i++] = 255;
  }
  const texture = new DataTexture(new Uint8Array(data.buffer), width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = mobile ? 2 : 4;
  texture.needsUpdate = true;
  return texture;
}

const tau = Math.PI * 2;

// A tile covers 2.4 m by 0.8 m. Deflect the growth rings around elliptical
// knots, then pick out the dark latewood and worn fibres between the rings.
function timber(mobile) {
  const noise = sequence(205);
  const knots = [[.12,.32], [.36,.1], [.51,.57], [.83,.76], [.76,.24]];
  const n = mobile ? 256 : 512;
  return tile(n, n / 2, (u, v) => {
    let bend = 0, knot = 0;
    for (const [x, y] of knots) {
      const dx = (u - x) * 11, dy = (v - y) * 17;
      const d = dx * dx + dy * dy;
      if (d >= 1) continue;
      bend -= dy * (1 - d) ** 3 * .068;
      knot += 60 * Math.max(0, 1 - 16 * d) + (1 - d) ** 4 * (14 + 13 * Math.sin(d * 135));
    }
    const s = v + bend + .011 * Math.sin(tau * (u + v * 2)) + .003 * Math.sin(tau * (3 * u - v * 4));
    const grain = Math.sin(tau * (33 * s + .6 * Math.sin(tau * (s * 7 + .6 * Math.sin(tau * u)))));
    const fibre = Math.sin(tau * (89 * s + .16 * Math.sin(8 * tau * u)));
    const fleck = noise() - .5;
    const bleach = 12 * Math.sin(tau * (s * 8 + .16 * Math.cos(tau * u))) + 9 * Math.sin(s * tau * 3);
    const value = bleach + 6 * fibre + 15 * fleck - 31 * Math.max(0, grain) ** 6 - knot;
    return [187 + value, 130 + value, 80 + value + bleach * .28];
  }, mobile);
}

function hemp(mobile) {
  return tile(64, 32, (u,v) => {
    const twist = tau * (u * 4 - v);
    const value = 18 * Math.cos(twist) + 6 * Math.cos(6 * twist) - 35 * Math.max(0, -Math.cos(twist)) ** 4;
    return [221 + value, 183 + value, 124 + value];
  }, mobile);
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
export function coastalBridge({ pieces, mobile = false }) {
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
      uv.setXY(i, u + flip * position.getComponent(i, along) / 2.4, v + position.getComponent(i, across) / .8);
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
    for (let j = 0; j < turns; j++) {
      const g = new TorusGeometry(.011, .0058, mobile ? 4 : 5, sides).rotateZ(Math.PI / sides);
      const { position, uv } = g.attributes;
      const offset = (j - (turns - 1) / 2) * .011;
      for (let i = 0; i < position.count; i++) {
        const a = position.getX(i), b = position.getY(i);
        position.setXYZ(i, a + Math.sign(a) * (width / 2 - .006),
          b + Math.sign(b) * (depth / 2 - .006), position.getZ(i) + offset);
        uv.setX(i, uv.getX(i) * (post ? 9 : 6) + j * .14);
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
    const map = timber(mobile);
    batch('Weathered timber', wood, { map, vertexColors:true, roughness:.78,
      ...(!mobile && { bumpMap:map, bumpScale:.004 }) });
  }
  if (iron.length) batch('Iron fittings', iron, { vertexColors:true, roughness:.48, metalness:.52 });
  if (rope.length) batch('Hemp lashings', rope, { map:hemp(mobile), roughness:.93 });
  return group;
}
