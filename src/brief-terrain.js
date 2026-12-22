import { surfaceFrom, drawSurface } from './surface-rules.js';
import { crossingFrom } from './route-layout.js';
// This recipe is also used to reopen a generated landscape without asking for
// a second file. Keep v1 byte-stable. Other models always use the GLB picker.
const palettes = {
  island:   [0x75b450,0xedc07c,0x786041,0x47884c],
  forest:   [0x488254,0xc39867,0x4c4841,0x256453],
  desert:   [0xe4af61,0xf3cf92,0xa8492f,0xce6e3d],
  mountain: [0x9ab0af,0x65767d,0x455169,0xe1eff4],
};
export function terrainFile(name) {
  const fork = crossingFrom(name);
  const surface=surfaceFrom(name);
  const match = surface ? [name,'island','0'] : fork ? [name, name.split('-')[2], '34'] : /^agc-v[12]-(island|forest|desert|mountain)-(22|34)\.glb$/.exec(name);
  if (!match) return;
  const [,world,span] = match, length = Number(span);
  const [grass,road,earth,ridge] = palettes[world];
  const position = [], color = [], normal = [];
  function triangle(a,b,c,tint,shade) {
    const [x,y,z] = b.map((n,i)=>n-a[i]), [u,v,w] = c.map((n,i)=>n-a[i]);
    const n = [y*w-z*v,z*u-x*w,x*v-y*u], magnitude = Math.sqrt(n.reduce((s,t)=>s+t*t,0));
    const rgb = [16,8,0].map(k=>(((tint>>k)&255)/255)**2 * shade);
    for (const p of [a,b,c]) {
      position.push(...p);
      normal.push(...n.map(f=>f/magnitude));
      color.push(...rgb);
    }
  }
  // A level trail and two irregular ridgelines. Keep the approach clear on
  // both sides so the player can leave the trail or dodge the obstacles.
  let last;
  const coast = world === 'island';
  if (surface) drawSurface(surface,triangle);
  else for (let i=0;i<=length+3;i++) {
    const z=3-i;
    const wing = s => {
      const t = (i*71+43*s+79)%29/29;
      if (fork || name.startsWith('agc-v2-')) {
        // Interpolate neighbouring ridge crests over several metres. Keep
        // integer phase inputs so browsers reproduce the same terrain bytes.
        const step=world==='mountain'?5:world==='desert'?8:4;
        const k=Math.floor(i/step), fraction=(i%step)/step;
        const peak=n=>((n*n*37+19*n+113+11*s*n+41*s)%97)/97;
        const crest=peak(k)+(peak(k+1)-peak(k))*fraction*fraction*(3-2*fraction);
        const height=coast?-.4:world==='mountain'?1.4+crest*5:world==='forest'?.45+crest:1+crest*2;
        const width=1.35+t*.22;
        return [[s*width,0,z],[s*(5.1+crest*.75),0,z],[s*(6.3+t),height,z],[s*(8+t),-2,z]];
      }
      const h = coast ? -.4 : (.55+t*2.1)*(world==='mountain'?2.6:1);
      return [[s*1.46,0,z],[s*(5.1+t*.75),0,z],[s*(6.3+t),h,z],[s*(7+t),-2,z]];
    };
    if (fork) {
      if (z < fork.entry && z > fork.exit) { last = null; continue; }
      // Paint diverging lanes into the collision mesh, with a single
      // shared trail beyond the crossing. A narrow neck supports the gate.
      const taper = Math.max(0,Math.min(1,Math.min(-z-1, z+19)/4));
      const width = 1-Math.max(0, Math.min(1,(-z-25)/3))*.78;
      const edge = sign => wing(sign).slice(1).map(([x,y,z])=>[x*width,y*width,z]);
      const tracks = fork.branches.map(b=>({x:b.x*taper,kind:b.kind})).sort((a,b)=>a.x-b.x);
      const middle = (tracks[0].x+tracks[1].x)/2;
      const row = [...edge(-1).reverse(),[tracks[0].x-1,0,z],
        [middle-.05-taper*1.28,0,z],[middle+.05+taper*1.28,0,z],
        [tracks[1].x+1,0,z],...edge(1)];
      const lane = i => !taper ? road : tracks[i].kind==='bridge' ? 0xf1b854 : 0x5ed6ca;
      const tints=[earth,ridge,grass,lane(0),taper?grass:road,lane(1),grass,ridge,earth];
      if (last) for (let j=0;j<tints.length;j++) {
        const light=.88+((i*47+j*23)%13)*.01;
        triangle(last[j],last[j+1],row[j],tints[j],light);
        triangle(row[j],last[j+1],row[j+1],tints[j],light+.03);
      }
      last=row;
      continue;
    }
    const row = [...wing(-1).reverse(),...wing(1)];
    if (last) for (let j=0;j<7;j++) {
      const tint = [earth,ridge,grass,road,grass,ridge,earth][j];
      const l = .84 + ((i*47+j*23)%13)*.012;
      triangle(last[j],last[j+1],row[j],tint,l);
      triangle(row[j],last[j+1],row[j+1],tint,l+.025);
    }
    last=row;
  }
  const count = position.length/3, stride = count*12;
  const bounds = fn => [0,1,2].map(i=>fn(...position.filter((_,k)=>k%3===i)));
  const json = JSON.stringify({
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,COLOR_0:2}}]}],
    buffers:[{byteLength:3*stride}],
    bufferViews:[0,1,2].map(i=>({buffer:0,byteOffset:i*stride,byteLength:stride})),
    accessors:[0,1,2].map(i=>({bufferView:i,componentType:5126,count,type:'VEC3',
      ...(i===0&&{min:bounds(Math.min),max:bounds(Math.max)})})),
  });
  const ascii = new TextEncoder().encode(json.padEnd(Math.ceil(json.length/4)*4));
  const size = 28+ascii.length+3*stride;
  return new File([new Uint32Array([0x46546c67,2,size,ascii.length,0x4e4f534a]),ascii,
    new Uint32Array([3*stride,0x004e4942]), ...[position,normal,color].map(a=>new Float32Array(a))],
    name,{type:'model/gltf-binary'});
}
