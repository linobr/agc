// A synthetic, open-bottom scan in metres. The two variants differ in
// topology, not just glTF node names. All surfaces share one texture atlas.
import { crc32, deflateSync } from 'node:zlib';
import { ShapeUtils, Vector2 } from 'three';

const tau = 2 * Math.PI;
const tabletop = .740, top = .750;
const radial = (angle, distance) => new Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(distance);
const loop = (n, at) => Array.from({length:n}, (_, i) => at(i * tau / n));
const rectangle = (x,z) => [new Vector2(x,z),new Vector2(-x,z),new Vector2(-x,-z),new Vector2(x,-z)];

function atlas(flipped) {
  // Left half: enamel and brass inset rings. Right half: conspicuous
  // magenta table pixels that must never appear in a standalone export.
  const width=256, height=128, stride=1+width*3;
  const rows=Buffer.alloc(stride*height);
  for (let j=0;j<height;j++) for (let i=0;i<width;i++) {
    const p=new Vector2((i-64)/1200,(j-64)/1200);
    const ring=loop(3,a=>radial(a,.031)).some(c=>Math.abs(p.distanceTo(c)-.009)<.0013);
    const brass=ring || Math.abs(p.length()-.006)<.0014;
    const enamel=flipped ? [18,170,118] : [19,95+Math.floor(i/3),208];
    const table=(i^j)&8 ? [250,21,220] : [216,30,195];
    // A second private patch lies *inside* the spinner's UV bounds,
    // in an unused notch between two lobes. A rectangular crop leaks it.
    const notch=i>=33 && i<=37 && j>=60 && j<=67;
    rows.set(i>=128 || notch ? table : brass ? [250,186,47] : enamel,j*stride+1+i*3);
  }
  function chunk(type,data) {
    const bytes=Buffer.alloc(12+data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(type,4);
    data.copy(bytes,8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
    return bytes;
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height,4);
  header.set([8,2],8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}

function surface() {
  const positions=[],uv=[],indices=[];
  function vertex(p,y,u=.75+p.x*.44,v=.5+p.y) {
    positions.push(p.x,y,p.y);
    uv.push(u,v);
    return positions.length/3-1;
  }
  function face(paths,rings) {
    const ids=rings.flat();
    for (const [a,b,c] of ShapeUtils.triangulateShape(paths[0],paths.slice(1)))
      indices.push(ids[a],ids[c],ids[b]);
  }
  function strip(a,b) {
    for (let i=0;i<a.length;i++) {
      const j=(i+1)%a.length;
      indices.push(a[i],a[j],b[i],a[j],b[j],b[i]);
    }
  }
  return {positions,uv,indices,vertex,face,strip};
}

export function spinnerFixture({joined=false, flipped=false}={}) {
  // Press at x=.010, z=0 in the first scan. The centre of the bearing
  // is an actual 8 mm through-hole, so a tap at the origin hits the table.
  const spinner=surface(), table=joined ? spinner : surface();
  const contours=[
    loop(120,a=>radial(a,.030+.018*Math.cos(3*a))),
    loop(32,a=>radial(a,.004)),
    ...loop(3,a=>loop(32,b=>radial(a,.031).add(radial(b,.007)))),
  ];
  const origin=new Vector2(.040,.020);
  const paths=contours.map(ring=>ring.map(p=>{
    if (!flipped) return p.clone();
    // Turn over about X, rotate 30 degrees around Y and slide on the table.
    const {x,y}=p;
    return new Vector2(x*Math.sqrt(3)/2-y/2,-x/2-y*Math.sqrt(3)/2).add(origin);
  }));
  if (flipped) {
    for (const path of paths) path.reverse();
    for (const ring of contours) ring.reverse();
  }
  const upper=paths.map((path,i)=>path.map((p,j)=>{
    const q=contours[i][j];
    return spinner.vertex(p,top,(64+1200*q.x)/256,(64+1200*q.y)/128);
  }));
  spinner.face(paths,upper);
  const lower=paths.map((path,i)=>{
    const rim=path.map(p=>spinner.vertex(p,tabletop,.482,.5+p.y));
    if (i) spinner.strip(rim,upper[i]);
    else spinner.strip(upper[i],rim);
    return rim;
  });

  const edge=rectangle(.5,.375);
  const corners=edge.map(p=>table.vertex(p,tabletop));
  if (joined) {
    // Connected by shared indices all the way round the spinner. A slim
    // transition in the table plane separates the two atlas regions.
    const surround=paths[0].map(p=>p.clone().lerp(flipped?origin:new Vector2(),-.02));
    const border=surround.map(p=>table.vertex(p,tabletop));
    table.face([edge,surround],[corners,border]);
    table.strip(lower[0],border);
    for(let i=1;i<paths.length;i++) {
      const center=paths[i].reduce((c,p)=>c.add(p),new Vector2()).divideScalar(paths[i].length);
      const disk=paths[i].map(p=>p.clone().lerp(center,.1));
      const inner=disk.map(p=>table.vertex(p,tabletop));
      table.strip(inner,lower[i]);
      table.face([disk],[inner]);
    }
  } else table.face([edge],[corners]);
  // A broad top, slim pedestal and foot keep the same 1:1 Y-up frame.
  let last=corners;
  for(const [w,h,y] of [[.5,.375,.71],[.055,.055,.71],[.055,.055,.025],[.32,.24,.025],[.32,.24,0]]) {
    const next=rectangle(w,h).map(p=>table.vertex(p,y));
    table.strip(last,next);
    last=next;
  }
  const buffer=encode(joined ? [spinner] : [table,spinner],atlas(flipped));
  return {name:'spinner-'+(joined?'connected':'separate')+(flipped?'-flipped':'')+'.glb',mimeType:'model/gltf-binary',buffer};
}

// Synchronous GLB writer for a few small indexed test meshes and one PNG.
function encode(meshes,image) {
  const chunks=[],bufferViews=[],accessors=[];
  let offset=0;
  function append(bytes) {
    const index=bufferViews.push({buffer:0,byteOffset:offset,byteLength:bytes.length})-1;
    const padding=Buffer.alloc((4-bytes.length%4)%4);
    chunks.push(bytes,padding);
    offset+=bytes.length+padding.length;
    return index;
  }
  function data(array,size,type) {
    const bufferView=append(Buffer.from(array.buffer));
    const accessor={bufferView,type,count:array.length/size,componentType:size===1 ? 5123 : 5126};
    if(size===3) {
      const axis=i=>array.filter((_,j)=>j%3===i);
      accessor.min=[0,1,2].map(i=>Math.min(...axis(i)));
      accessor.max=[0,1,2].map(i=>Math.max(...axis(i)));
    }
    return accessors.push(accessor)-1;
  }
  const nodes=meshes.map((_,mesh)=>({mesh}));
  const json={
    asset:{version:'2.0'},scene:0,scenes:[{nodes:nodes.map(n=>n.mesh)}],nodes,
    meshes:meshes.map(m=>({primitives:[{
      attributes:{POSITION:data(new Float32Array(m.positions),3,'VEC3'),TEXCOORD_0:data(new Float32Array(m.uv),2,'VEC2')},
      indices:data(new Uint16Array(m.indices),1,'SCALAR'),material:0,
    }]})),
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:.1,roughnessFactor:.56}}],
    textures:[{source:0}],images:[{mimeType:'image/png',bufferView:append(image)}],
    accessors,bufferViews,buffers:[{byteLength:offset}],
  };
  const text=JSON.stringify(json);
  const padded=Buffer.from(text.padEnd(Math.ceil(text.length/4)*4));
  const header=Buffer.from(new Uint32Array([0x46546c67,2,28+padded.length+offset,padded.length,0x4e4f534a]).buffer);
  return Buffer.concat([header,padded,Buffer.from(new Uint32Array([offset,0x004e4942]).buffer),...chunks]);
}
