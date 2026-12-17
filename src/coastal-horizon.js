import { BufferGeometry, Color, DataTexture, Float32BufferAttribute, Group,
  LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping } from 'three';
import { noiseField } from './coastal-air.js';

// A sheltered channel with an open view out to sea. Each row describes a
// shoal (centre and radii in metres), then the individual limestone outcrops
// on it (offset, radius, height). The taller ranges sit behind the headlands.
const shoals = [
  [56, -121, 45, 21, [[-24, 1, 14, 14], [-8, -4, 19, 24], [7, 2, 16, 34], [19, 4, 16, 21], [34, 0, 8, 10]]],
  [-47, -118, 41, 19, [[-26, 0, 18, 20], [-9, 3, 15, 27], [4, -3, 16, 16], [24, 1, 13, 11]]],
  [26, -68, 19, 12, [[-12, 3, 4, 6], [-6, -1, 5, 14], [1, 0, 8, 24], [7, -3, 6, 17], [9, 4, 6, 9], [-2, 4, 3, 11]]],
  [-37, -72, 21, 10, [[-12, -2, 8, 14], [-3, 1, 9, 17], [5, 0, 6, 9], [12, 2, 4, 5], [0, 6, 4, 8]]],
  [55, -53, 9, 8, [[-3, 1, 4, 10], [2, -1, 5, 16]]],
  [-84, -8, 16, 26, [[2, -14, 9, 8], [-3, -6, 10, 23], [1, 2, 12, 19], [1, 15, 6, 11]]],
  [111, 33, 24, 42, [[8, -26, 16, 14], [-3, -6, 16, 29], [5, 10, 14, 20], [0, 27, 11, 9]]],
  [45, 91, 17, 12, [[-7, 1, 7, 12], [1, -1, 8, 19], [10, 0, 5, 7]]],
  [-29, 137, 46, 17, [[-28, 2, 15, 15], [-7, -3, 18, 25], [12, 0, 14, 16], [28, 2, 12, 9]]],
  [-51, 62, 12, 11, [[-4, 0, 7, 17], [4, 1, 5, 11]]],
];

const tau = Math.PI * 2;
const sand = new Color('#efd6ae'), wet = new Color('#a78e6f'), foam = new Color('#bee7dc');
const granite = new Color('#535661'), chalk = new Color('#baab8b'), moss = new Color('#728342');
const jungle = new Color('#174e42'), leaves = new Color('#729344'), tips = new Color('#acc355');

// Reuse the same silhouettes across quality levels and project reloads.
function seed(value) {
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

// Layered limestone with fern-covered cracks and rain gullies. Bake the
// detail into a repeating texture once, including mipmaps for the far shore.
export function weathering() {
  const size = 128, relief = noiseField(size, 9184), data = new Uint8ClampedArray(size*size*4);
  const at = (x,z) => relief[(x & 127) + (z & 127) * size];
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i = (y*size+x)*4;
    const fleck = at(x*5,y*5), ridge = at(x*3,y) + .35*(fleck-.5);
    const ledge = 2*Math.PI*(y/8 + at(x,y)*1.35 + fleck*.26);
    const crevice = Math.max(0, Math.sin(ledge))**8;
    const light = 202 + 405*(ridge-.5) + 134*(fleck-.5) - crevice*34;
    const lichen = Math.max(0, Math.min(1, (at(x,y) + .3*fleck - .68)*8));
    data[i] = light * (1-.55*lichen);
    data[i+1] = light * (1-.16*lichen);
    data[i+2] = light * (1-.64*lichen);
    data[i+3] = 255;
  }
  const map = new DataTexture(new Uint8Array(data.buffer),size,size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

export function coastalHorizon({ mobile = false } = {}) {
  const vertices = [], colours = [], faces = [], uv = [];
  const tint = new Color();
  function vertex(x, y, z, colour, shade = 1) {
    colours.push(colour.r * shade, colour.g * shade, colour.b * shade);
    uv.push(x/14, z/14);
    vertices.push(x, y, z);
    return vertices.length / 3 - 1;
  }
  // Rings run from the waterline upwards. Share the last and first column
  // at the seam so the sunlight wraps around the cliffs.
  function band(lower, upper, n) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faces.push(lower+i, upper+i, upper+j, lower+i, upper+j, lower+j);
    }
  }
  function cap(ring, peak, n) {
    for (let i = 0; i < n; i++) faces.push(ring+i, peak, ring+(i+1)%n);
  }

  // Small, uneven crowns grow directly from a vertex on an exposed ledge.
  function crown(root, radius, random) {
    const x = vertices[3*root], y = vertices[3*root+1], z = vertices[3*root+2];
    const start = vertices.length / 3, n = mobile ? 4 : 6;
    const hue = random(), lean = random() - .5;
    for (let tier = 0; tier < 2; tier++) {
      for (let i = 0; i < n; i++) {
        const a = tau * i / n + lean + tier * .35;
        const r = radius * (.65 + random() * .35);
        tint.copy(jungle).lerp(leaves, hue * (.35 + .58 * tier));
        vertex(x + r*Math.cos(a), y + radius*(tier*.82 - .38 + random()*.27),
          z + r*Math.sin(a), tint, .46 + tier*.56);
      }
    }
    band(start, start+n, n);
    cap(start+n, vertex(x + radius*lean, y + radius*1.12, z, tint.lerp(tips, .16)), n);
    const underside = vertex(x, y - radius*.6, z, jungle);
    for (let i = 0; i < n; i++) faces.push(start+i, start+(i+1)%n, underside);
  }

  function outcrop(x, z, radius, height, id, far) {
    const random = seed(id);
    const reef = height < 4;
    const n = reef ? 7 : far ? (mobile ? 10 : 16) : (mobile ? 14 : 26);
    const phase = random() * tau, lean = (random() - .5) * .86;
    const range = Math.hypot(x,z);
    // Project across the exposed cliff face. A single world-space
    // direction would stretch the weathering on opposing headlands.
    function cliffVertex(px,py,pz,colour,shade) {
      const index = vertex(px,py,pz,colour,shade);
      uv[2*index] = (px*z - pz*x)/(range*10);
      uv[2*index+1] = (py + .15*(px*x+pz*z)/range)/12;
      return index;
    }
    const roots = [];
    const levels = reef ? [0,.45,.82] : mobile || far ? [0,.19,.45,.71,.87,.96] :
      [0,.16,.36,.55,.69,.78,.87,.94,.98];
    let last;
    for (const t of levels) {
      const ring = vertices.length / 3;
      for (let i = 0; i < n; i++) {
        const a = phase + i * tau / n + .12 * t;
        const flute = Math.sin(7*a + phase) * .55 + Math.cos(11*a - t) * .45;
        const ridge = .1*Math.sin(3*a + phase) + .075*Math.cos(5*a - t) + .14*flute;
        // Erosion cuts steep fluted walls into nearby peaks. The older,
        // more distant mountains slope away into the haze.
        const taper = far ? 1 - .81*t : 1 - .24*t - .32*t**6 - .14*Math.min(t*4,1) +
          .055*Math.sin(13*t + phase + .7*Math.cos(2*a));
        const r = radius * taper * (1 + ridge + .09*(random() - .5));
        const h = t ? height*t * (.90 + .072*Math.sin(a*3+t) + random()*.066) : -.65;
        const mineral = .5 + .24*flute + .26*Math.sin(3*a + phase + t);
        tint.copy(granite).lerp(chalk, mineral);
        const ledge = t > .68 + .19*Math.cos(3*a+phase) || (t < .26 && t > 0);
        if (!reef && (ledge || far)) tint.copy(jungle).lerp(leaves, .14 + .7*mineral);
        else tint.lerp(moss, Math.max(0, .26 + .4*flute));
        const index = cliffVertex(x + r*Math.cos(a) + lean*t*radius, h,
          z + r*Math.sin(a)*.84, tint, t ? .6 + .88*random() : .32);
        if (!far && ledge && (t >= .87 || t < .25) && random() < (mobile ? .17 : .26))
          roots.push(index);
      }
      if (last !== undefined) band(last, ring, n);
      last = ring;
    }
    cap(last, cliffVertex(x + lean*radius, height, z, reef ? granite : leaves), n);
    for (const root of roots) crown(root, Math.min(1.2, radius*.19) * (.58 + random()*.6), random);
  }

  shoals.forEach(([x,z,width,depth,peaks], id) => {
    const random = seed(98123 + id*8041);
    const phase = random()*tau, far = Math.hypot(x,z) > 108;
    const n = mobile ? 30 : 54;
    const shore = a => 1 + .065*Math.sin(4*a+phase) + .042*Math.cos(9*a-phase);
    const layers = [[1.05,-.45,wet],[1,.14,sand],[.85,.57,sand],[.76,.92,jungle],[.54,1.54,leaves]];
    let last;
    for (const [r,y,colour] of layers) {
      const ring = vertices.length/3;
      for (let i = 0; i < n; i++) {
        const a = tau*i/n, s = shore(a)*r;
        vertex(x + width*s*Math.cos(a), y * (.83 + random()*.34), z + depth*s*Math.sin(a), colour);
      }
      if (last !== undefined) band(last,ring,n);
      last = ring;
    }
    cap(last,vertex(x,1.85,z,jungle),n);
    // Short streaks of breakers interrupted by reefs, rather than a full
    // solid outline around each island.
    for (let i = 0; i < n; i++) {
      const a = tau*i/n;
      if (Math.sin(3*a+phase) + random() < .35) continue;
      const b = a + tau/n, f = vertices.length/3;
      for (const angle of [a,b]) {
        const s = shore(angle)+.034;
        for (const d of [0,.15 + random()*.42]) {
          vertex(x + (width*s+d)*Math.cos(angle), .055 + d*.03,
            z + (depth*s+d)*Math.sin(angle), foam, .76 + random()*.24);
        }
      }
      faces.push(f, f+2, f+1, f+1, f+2, f+3);
    }
    for (let k = 0; k < (far ? 0 : 7); k++) {
      const a = phase + k*2.4, s = shore(a) + random()*.27;
      const r = .45 + random()*1.22;
      outcrop(x+width*s*Math.cos(a),z+depth*s*Math.sin(a),r,r*(.6+random()),9107+id*71+k,true);
    }
    peaks.forEach(([dx,dz,r,h],k)=>outcrop(x+dx,z+dz,r,h,5378+id*14541+k*2339,far));
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices,3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours,3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv,2));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const group = new Group();
  group.name = 'Outer islands';
  group.add(new Mesh(geometry, new MeshStandardMaterial({vertexColors:true,roughness:1,map:weathering()})));
  return group;
}
