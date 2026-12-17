import { BufferGeometry, Color, DataTexture, Float32BufferAttribute, Group,
  LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping } from 'three';
import { noiseField } from './coastal-air.js';

// Each headland is a cross-section of coast, traced from left to right as
// seen from the island. The last column is a skyline sampled at equal spacing.
// Overlapping distant ranges and lower cliffs frame the open channel.
const headlands = [
  // x, z, half-width, depth, elevation, skyline
  [61,-118,47,16,32, [0,.18,.21,.37,.39,.43,.49,.78,.94,.92,1,.93,.69,.62,.59,.69,.65,.53,.29,.15,0]],
  [39,-73,24,10,17, [0,.09,.11,.16,.34,.38,.32,.54,.54,.61,.53,.49,.47,.75,.91,.87,1,.94,.51,.47,.27,.29,.11,0]],
  [-94,-106,41,14,21, [0,.19,.52,.63,.9,1,.88,.71,.73,.64,.38,.43,.29,.31,.1,0]],
  [-55,-60,21,10,12, [0,.37,.41,.85,1,.9,.97,.57,.51,.43,.48,.23,.24,.19,.08,0]],
  [84,-19,26,11,20, [0,.12,.41,.57,.54,.79,1,.9,.81,.74,.51,.54,.28,.27,0]],
  [108,61,39,15,27, [0,.29,.38,.68,.84,.74,.79,.97,1,.82,.67,.33,.47,.35,.18,.12,0]],
  [12,121,47,18,22, [0,.35,.31,.43,.57,.39,.24,.19,.27,.55,.77,.83,1,.91,.63,.52,.5,.38,.24,0]],
  [-37,69,22,9,15, [0,.1,.17,.2,.44,.42,.7,.98,.84,.87,1,.58,.21,0]],
  [-92,4,35,12,21, [0,.33,.42,.37,.57,.61,.58,.91,.97,1,.9,.67,.45,.5,.22,.23,.18,0]],
];

const tau = Math.PI * 2;
const sand = new Color('#ffe0a7'), wet = new Color('#a78e6f'), foam = new Color('#c5efe5');
const basalt = new Color('#414350'), limestone = new Color('#e1c79e'), bark = new Color('#6e4827');
const jungle = new Color('#103e32'), leaves = new Color('#4d9234'), tips = new Color('#b8c944');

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
    const fleck = at(x*5,y*5), grain = at(x,y);
    const fault = at(4*x + 7*grain, y);
    const ledge = tau*(10*y/size + grain*.66 + fleck*.09);
    const seam = Math.max(0, Math.sin(ledge))**10;
    const crack = Math.max(0, 1-20*Math.abs(fault-.45));
    const light = 211 + 225*(fault-.5) + 144*(fleck-.5) - seam*58 - crack*61;
    const lichen = Math.max(0, Math.min(1, (grain + .24*fleck - .74)*7));
    data[i] = light * (1-.35*lichen);
    data[i+1] = light * (1-.13*lichen);
    data[i+2] = light * (1-.39*lichen);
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
  function band(lower, upper, n) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faces.push(lower+i, upper+i, upper+j, lower+i, upper+j, lower+j);
    }
  }
  function cap(ring, peak, n) {
    for (let i = 0; i < n; i++) faces.push(ring+i, peak, ring+(i+1)%n);
  }

  // Wind-shaped canopies and the smaller wave-cut rocks share a low-poly
  // hull. Roots come directly from the corresponding terrace or beach.
  function tuft(root, radius, random, rock = false) {
    const x = vertices[3*root], y = vertices[3*root+1], z = vertices[3*root+2];
    const start = vertices.length / 3, n = mobile ? 4 : 5;
    const hue = random(), phase = random()*tau;
    const tiers = mobile || rock ? 1 : 2;
    for (let tier = 0; tier < tiers; tier++) {
      const t = rock ? .91 : tiers === 1 ? .48 : tier;
      for (let i = 0; i < n; i++) {
        const a = tau * i / n + phase + tier * .35;
        const r = radius * (.65 + random() * .43);
        if (rock) tint.copy(basalt).lerp(limestone, .08 + random()*.54);
        else tint.copy(jungle).lerp(leaves, hue * (.36 + .66*t));
        vertex(x + r*Math.cos(a), y + radius*(t*.84 - .46 + random()*.17),
          z + r*Math.sin(a), tint, .38 + t*.8);
      }
    }
    if (tiers > 1) band(start, start+n, n);
    cap(start+(tiers-1)*n, vertex(x + radius*.44*Math.cos(phase), y + radius*(.72+.4*random()),
      z + radius*.44*Math.sin(phase), rock ? tint : tint.lerp(tips, .24)), n);
    const base = rock ? root : vertex(x, y-.72*radius, z, jungle);
    for (let i = 0; i < n; i++) faces.push(start+i, start+(i+1)%n, base);
  }

  function palm(root, random) {
    const x = vertices[3*root], y = vertices[3*root+1], z = vertices[3*root+2];
    const h = 2.8 + random()*2.3, dx = h*(random()-.45)*.55;
    const top = vertex(x+dx,y+h,z,jungle);
    const ring = vertices.length/3;
    for (let i = 0; i < 4; i++) {
      const a = tau*i/4;
      vertex(x+.14*Math.cos(a),y-.15,z+.14*Math.sin(a),bark);
    }
    cap(ring,top,4);
    for (let i = 0; i < 8; i++) {
      const a = i*tau/8 + random()*.45, c = Math.cos(a), s = Math.sin(a);
      const length = h*(.35 + random()*.18), rise = h*(.03 + random()*.17);
      const left = vertex(x+dx+.5*c*length+.23*s,y+h+rise,z+.5*s*length-.23*c,jungle);
      const right = vertex(x+dx+.5*c*length-.23*s,y+h+rise,z+.5*s*length+.23*c,leaves);
      const tip = vertex(x+dx+c*length,y+h+rise-.2*h,z+s*length,leaves);
      const keel = vertex(x+dx+.5*c*length,y+h+rise-.26,z+.5*s*length,jungle);
      faces.push(top,right,left, right,tip,left, top,left,keel, top,keel,right,
        left,tip,keel, right,keel,tip);
    }
  }

  headlands.forEach(([x,z,width,depth,height,profile], id) => {
    const range = Math.hypot(x,z), far = range > 110;
    const steps = Math.ceil(width*(mobile ? .8 : 1.54));
    const random = seed(98123 + id*8041), phase = random()*tau;
    const roots = [];
    // u runs along the cliffs, d measures depth towards the player. Project
    // the texture into the exposed rock face rather than straight down.
    function point(u,y,d,colour,shade = 1) {
      const i = vertex(x - (z*u+x*d)/range, y, z + (x*u-z*d)/range, colour, shade);
      uv[2*i] = (u + .07*y + .07*d)/9;
      uv[2*i+1] = (y - .25*d)/11;
      return i;
    }
    let previous;
    for (let i = 0; i <= steps; i++) {
      const t = i/steps, u = width*(2*t-1), w = Math.sin(Math.PI*t)**.45;
      const sample = t*(profile.length-1), k = Math.min(Math.floor(sample),profile.length-2);
      const ridge = profile[k] + (sample-k)*(profile[k+1]-profile[k]);
      const channel = Math.cos(phase+u*.48), fold = Math.sin(u*1.43-phase);
      const noise = .54*channel + .26*fold + .2*Math.sin(u*3.78+phase);
      const h = height*ridge*(.98+.08*noise);
      const end = (i === 0 || i === steps) ? -1.8 : 0;
      const front = depth*w*(.8 + .34*noise);
      const beach = w*(.18 + 4.9*(.5-.5*Math.cos(u*.27+phase))**2);
      const shelf = .48 + .18*Math.cos(u*.18-phase);
      const lip = .5 + .5*Math.sin(phase+u*.31);
      const shade = .85 + .34*noise;
      const column = vertices.length/3;
      point(u,-.48+end,front+beach+1,wet);
      point(u,.12+end,front+beach,sand,1.14);
      const dune = point(u,.34+.1*beach+end,front,beach > .32 ? sand : basalt);
      point(u,.91+end,front-.49,jungle,.65);
      const foot = point(u,.98+h*.09+end,front-1.23,leaves,shade);
      const wall = front*.74 - 1.44;
      const elevation = f => end+1+h*f;
      const stone = f => tint.copy(basalt).lerp(limestone, .38+.31*noise+f*.18+random()*.12);
      point(u,elevation(.17),wall,stone(0),.57);
      point(u,elevation(shelf-.06),wall+.41*fold,stone(1));
      const ledge = point(u,elevation(shelf),wall-.35,lip > .48 ? jungle : stone(.52));
      const terrace = wall - .52 - w*lip*depth*.5;
      point(u,elevation(shelf+.04),terrace,stone(.23),.49);
      point(u,elevation(.78),terrace+.47*channel,stone(.73));
      point(u,elevation(.93),terrace-.45+.5*fold,stone(1));
      point(u,elevation(.96),terrace-.71,jungle,.67);
      const crest = point(u,elevation(1),terrace-1.25,leaves,shade);
      point(u,elevation(.73),-depth*w*.66-3,jungle);
      point(u,-.65,-depth*w-4,basalt);
      if (i) {
        const count = column-previous;
        for (let j = 0; j < count-1; j++) {
          const a = previous+j, b = column+j;
          faces.push(a,b,a+1, b,b+1,a+1);
        }
      }
      previous = column;
      if (i && i < steps) roots.push({crest,ledge,foot,dune,beach,lip,u,shore:front+beach});
    }
    roots.forEach(({crest,ledge,foot,dune,beach,lip,u,shore},i) => {
      if (random() < .88) tuft(crest,.62+random()*(far ? .76 : 1.12),random);
      if (lip > .53 && random() < .73) tuft(ledge,.46+random()*.96,random);
      if (random() < (far ? .23 : .71)) tuft(foot,.58+random()*1.12,random);
      if (far) return;
      if (beach > 2 && random() < .34) palm(dune,random);
      if (random() < .19) tuft(point(u,-.38,shore+random()*3,basalt),.67+random()*1.52,random,true);
      // Breakers fade into the water between rock pools and sand bars.
      if (i && random() < .57) {
        const prev = roots[i-1];
        const f = point(prev.u,.052,prev.shore+.4,foam);
        point(u,.066,shore+.4,foam);
        point(prev.u,.063,prev.shore+.53+random()*.41,foam);
        point(u,.076,shore+.59+random()*.51,foam);
        faces.push(f,f+2,f+1, f+1,f+2,f+3);
      }
    });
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
