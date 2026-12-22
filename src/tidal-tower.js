import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glow } from './coastal-lights.js';
import { noiseField } from './coastal-air.js';
import { sequence } from './coastal-materials.js';

const tau=2*Math.PI;
const iron=0x203343, patina=0x408589, brass=0xf2af59, rust=0x975033;

// Batch all the trim on a rigid part, never across independently moving parts.
function piece(parts,g,color,x,y,z) {
  const shape=g.index ? g.toNonIndexed() : g;
  const c=new T.Color(color), n=shape.attributes.position.count;
  const rgb=new T.Float32BufferAttribute(new Float32Array(n*3),3);
  for (let i=0;i<n;i++) rgb.setXYZ(i,c.r,c.g,c.b);
  shape.setAttribute('color',rgb);
  parts.push(shape.translate(x,y,z));
}
function metal(parts) {
  const mesh=new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({
    vertexColors:true,roughness:.53,metalness:.32
  }));
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

// The glass is visible by day and without the halo. Keep a bright, small
// centre and a warmer dark edge rather than exposing the whole glass to white.
function lens(r,h,sides) {
  const g=new T.CylinderGeometry(r,r,h,sides,8);
  const p=g.attributes.position, colors=new T.Float32BufferAttribute(new Float32Array(p.count*3),3);
  const edge=new T.Color(0xf99737), core=new T.Color(0xfff7b2), c=new T.Color();
  for(let i=0;i<p.count;i++) {
    c.copy(edge).lerp(core,Math.exp(-8*(p.getY(i)/h)**2));
    colors.setXYZ(i,c.r,c.g,c.b);
  }
  g.setAttribute('color',colors);
  return new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
}

export function guideLamp({low,decor}) {
  const stand=new T.Group(), parts=[];
  const drum=(r,b,h,y,color)=>piece(parts,new T.CylinderGeometry(r,b,h,8),color,0,y,0);
  drum(.14,.15,.075,.04,iron);
  drum(.078,.092,.30,.22,0xa36238);
  drum(.112,.098,.054,.324,patina);
  drum(.148,.122,.055,.38,iron);
  for(let i=0;i<4;i++) {
    const a=(i+.5)*tau/4;
    piece(parts,new T.CylinderGeometry(.012,.013,.3,5),iron,Math.sin(a)*.111,.535,Math.cos(a)*.111);
  }
  drum(.155,.16,.032,.683,iron);
  drum(.04,.17,.108,.75,iron);
  drum(.026,.043,.054,.827,brass);
  if(decor&&!low) {
    piece(parts,new T.TorusGeometry(.051,.011,5,14),brass,0,.89,0);
    for(const y of [.224,.249,.274]) drum(.094,.094,.021,y,0xd2a475);
  }
  const glass=lens(.108,.28,8);
  glass.position.y=.535;
  const housing=metal(parts);
  // A deck lamp moves with its plank. Do not bake a stale silhouette into
  // the sun's cached shadow map when the lamp goes overboard.
  housing.castShadow=false;
  stand.add(housing,glass);
  return stand;
}

function paint(quality) {
  const n=quality.mobile?128:256, rgb=new Uint8ClampedArray(n*n*4);
  const relief=new Uint8ClampedArray(rgb.length);
  const noise=noiseField(n,678), rand=sequence(361);
  // A continuous UV wrap on the tapered cylinder. Chips expose the same
  // chalk beneath both red stripes. Gravity streaks line up with the gallery.
  for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const k=j*n+i, h=(j+.5)/n, y=h*3.88+.22;
    const spot=noise[k]-.49, grain=rand()-.5;
    const wet=Math.max(0,1-4.8*h+spot*.78);
    const run=Math.max(0,noise[i]-.57)*Math.max(0,1-3.9*(1-h));
    const red=(y>2.08 && y<2.86 || y>3.70) && grain+.86*spot<.677;
    const f=grain*27+spot*44;
    rgb[k*4]=(red?195+h*18:242)+f-96*wet-68*run;
    rgb[k*4+1]=(red?42+h*32:236)+f-69*wet-173*run;
    rgb[k*4+2]=(red?32+h*14:218)+f-46*wet-192*run;
    rgb[k*4+3]=255;
    relief[k*4]=126+grain*97+spot*108;
    relief[k*4+1]=(red?175:218)-49*wet-37*grain;
    relief[k*4+3]=255;
  }
  function tile(data,color) {
    const t=new T.DataTexture(new Uint8Array(data.buffer),n,n);
    if(color) t.colorSpace=T.SRGBColorSpace;
    t.wrapS=T.RepeatWrapping;
    t.magFilter=T.LinearFilter;
    t.minFilter=T.LinearMipmapLinearFilter;
    t.generateMipmaps=t.needsUpdate=true;
    return t;
  }
  const map=tile(rgb,true);
  if (quality.low) return new T.MeshStandardMaterial({map,roughness:.83});
  // Three's bump sampler uses red. Roughness samples green. Both stay linear.
  const data=tile(relief,false);
  return new T.MeshStandardMaterial({map,roughnessMap:data,bumpMap:data,bumpScale:.013});
}

function pennant(wind) {
  const breeze=Math.min(Math.abs(wind),1), side=Math.sign(wind)||1;
  const cloth=new T.PlaneGeometry(1,.44,8,1);
  const p=cloth.attributes.position;
  const flag=new T.Mesh(cloth,new T.MeshStandardMaterial({
    color:0xff4621,roughness:.88,side:T.DoubleSide
  }));
  flag.position.y=6.39;
  let last;
  function wave(t) {
    if (last===t) return;
    last=t;
    for(let i=0;i<p.count;i++) {
      const u=cloth.attributes.uv.getX(i), v=cloth.attributes.uv.getY(i);
      const a=u*7-t*4.4;
      p.setXYZ(i,side*u*(.35+.73*breeze),
        (v-.5)*(.45-.38*u)-(.63-.525*breeze)*u+.037*breeze*u*Math.sin(a),
        .147*breeze*u*Math.cos(a));
    }
    p.needsUpdate=true;
    cloth.computeVertexNormals();
  }
  wave(0);
  return {flag,wave};
}

export function tidalTower({tower,quality,decor,wind,glowEnabled,power}) {
  const group=new T.Group(), parts=[], windows=[];
  group.name='Tidal lighthouse';
  group.position.fromArray(tower.position);
  group.rotation.y=tower.yaw;
  group.scale.setScalar(tower.scale/1.4);
  const n=quality.mobile?16:32;
  const drum=(top,bottom,h,y,color,sides=n)=>
    piece(parts,new T.CylinderGeometry(top,bottom,h,sides),color,0,y,0);
  const band=(r,t,y,color)=>
    piece(parts,new T.TorusGeometry(r,t,5,n).rotateX(Math.PI/2),color,0,y,0);
  const box=(w,h,d,x,y,z,c)=>piece(parts,new T.BoxGeometry(w,h,d),c,x,y,z);
  const plaster=new T.Mesh(new T.CylinderGeometry(.77,1.128,3.88,n,1,true,Math.PI),paint(quality));
  plaster.position.y=2.16;
  plaster.name='Salt-worn plaster';
  plaster.castShadow=plaster.receiveShadow=true;
  group.add(plaster);
  drum(1.139,1.194,.24,.12,0x475663);
  band(1.134,.025,.245,patina);
  // The player is 1.8 m high. Keep the sill behind the goal's near face.
  box(1.02,2,.205,0,1,1.012,iron);
  box(.855,1.9,.05,0,.95,1.135,0x275664);
  box(1.09,.097,.33,0,2.018,1.026,rust);
  box(.11,.047,.073,.3,.92,1.177,brass);
  if(decor) for (const y of [.25,.83,1.84]) box(.83,.037,.026,0,y,1.156,0x18343f);
  function porthole(angle,y,r,size) {
    const x=r*Math.sin(angle),z=r*Math.cos(angle);
    const seat=new T.CylinderGeometry(size+.039,size+.039,.133,16).rotateX(Math.PI/2).rotateY(angle);
    piece(parts,seat,iron,(r-.08)*Math.sin(angle),y,(r-.08)*Math.cos(angle));
    piece(parts,new T.TorusGeometry(size,.038,6,16).rotateY(angle),brass,x,y,z);
    piece(windows,new T.CircleGeometry(size,16).rotateY(angle),0xffc572,x,y,z);
    const cross=(w,h)=>piece(parts,new T.BoxGeometry(w,h,.035).rotateY(angle),iron,x,y,z);
    cross(.025,2*size);cross(2*size,.025);
  }
  porthole(0,1.43,1.181,.192);
  porthole(0,3.27,.886,.188);
  if(decor && !quality.low) for(const side of [-1,1]) {
    porthole(side*1.23,1.11,1.083,.151);
    porthole(side*1.56,3.27,.886,.158);
  }
  group.add(new T.Mesh(mergeGeometries(windows),new T.MeshBasicMaterial({vertexColors:true})));
  drum(.98,.77,.17,4.13,0x34424c);
  drum(1.166,1.166,.13,4.265,iron);
  band(1.16,.028,4.32,patina);
  drum(.632,.717,.157,4.402,brass);
  const light=lens(.555,.915,12);
  light.position.y=4.93;
  group.add(light);
  for(let i=0;i<12;i++) {
    const x=Math.sin(i*tau/12), z=Math.cos(i*tau/12);
    piece(parts,new T.CylinderGeometry(.024,.029,.946,6),iron,x*.57,4.93,z*.57);
    piece(parts,new T.CylinderGeometry(.019,.025,.833,5),iron,x*1.086,4.74,z*1.086);
    if(decor && !quality.mobile)
      piece(parts,new T.CylinderGeometry(.027,.036,.074,6),i%3?patina:rust,x*1.086,4.353,z*1.086);
  }
  band(1.086,.023,5.15,brass);
  band(1.086,.017,4.717,iron);
  drum(.751,.78,.108,5.44,iron);
  drum(.114,.839,.492,5.728,0x99402d,12);
  band(.765,.029,5.483,patina);
  drum(.053,.135,.196,6.054,brass);
  const cloth=decor?pennant(wind):null;
  if(cloth) {
    drum(.015,.019,.72,6.302,iron,8);
    group.add(cloth.flag);
  }
  group.add(metal(parts));
  if(glowEnabled) {
    const halo=glow(3.9,.589,power);
    halo.name='Beacon halo';
    halo.position.copy(light.position);
    group.add(halo);
  }
  const pool=quality.low?null:new T.PointLight(0xffb351,1.85,3.25);
  if(pool) {
    pool.position.set(0,1.67,1.56);
    group.add(pool);
  }
  return {group,update(time,strength) {
    cloth?.wave(time);
    if(pool) pool.intensity=2.65*strength;
  }};
}
