import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boardLength, boardName } from './surface-rules.js';
import { timber } from './coastal-bridge.js';
import { sequence } from './coastal-materials.js';
import { glow } from './coastal-lights.js';
import { guideLamp, tidalTower } from './tidal-tower.js';

// All spans share one local grain atlas. The direction of use crosses the
// grain: the frequent footfalls are around u=.5, sea spray reaches both ends.
function deckMaterial(quality,wet) {
  const maps=timber(quality.mobile);
  const {width:w,height:h,data}=maps.map.image;
  const color=new Uint8ClampedArray(data.buffer);
  const rough=maps.roughnessMap?.image.data;
  const random=sequence(3952);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const k=4*(x+w*y);
    const across=Math.abs(2*(x+.5)/w-1);
    const ends=across**4, track=Math.max(0,1-across*across*4)**2;
    const change=track*19-ends*31-(wet?16:0);
    color[k]+=change;
    color[k+1]+=change+ends*7;
    color[k+2]+=change+ends*16;
    if(rough) rough[k+1]=T.MathUtils.clamp(rough[k+1]-36*track-64*ends-(wet?58:0),65,248);
  }
  // Splits taper inward from the sawn ends. A broken salt line catches
  // the light on one lip of the check, even in the low detail colour map.
  for (let j=0;j<33;j++) {
    const row=Math.floor(random()*h), side=random()>.5;
    const length=w*(.022+random()*.09), tilt=random()*5-2.5;
    for (let x=0;x<length;x++) {
      const t=x/length, y=Math.floor(row+t*tilt+Math.sin(x*.15)*.46+h)%h;
      const k=4*((side?w-x-1:x)+y*w), rim=(k+w*4)%color.length;
      for (let c=0;c<3;c++) {
        color[k+c]*=.4+.6*t;
        color[rim+c]+=(1-t)*random()*118;
      }
      if(rough) rough[rim+1]=246;
    }
  }
  if(!rough) maps.roughness=wet?.46:.72;
  return new T.MeshStandardMaterial({...maps,vertexColors:true});
}

// Bake small fittings into each board's geometry, never into the next one.
// This keeps even 30 individually released planks to one draw each.
function boardGeometry(variant,quality,decor) {
  const random=sequence(3781+variant*9557), width=2.38+random()*.018;
  const box=new RoundedBoxGeometry(width,.2,boardLength-.016-random()*.007,1,.016);
  const {position:p,uv,normal}=box.attributes;
  const rgb=new T.Float32BufferAttribute(new Float32Array(p.count*3),3);
  const start=random(), flip=variant%2===0?1:-1, warp=.94+random()*.06;
  const value=.78+random()*.36, bleach=random()*.105;
  for (let i=0;i<p.count;i++) {
    const face=Math.floor(i*6/p.count)>>1;
    const u=face===0?p.getZ(i)/2.4:p.getX(i)/2.4;
    const v=face===1?-p.getZ(i):p.getY(i);
    uv.setXY(i,.5+u*flip*warp,start+v*(variant%3?1:-1));
    const light=(face===0?.52:Math.abs(normal.getComponent(i,face))<.98?1.19:1)*value*(.88+p.getY(i));
    rgb.setXYZ(i,light,light*(1+bleach),light*(1+2*bleach));
  }
  box.setAttribute('color',rgb);
  const parts=[box];
  function fitting(g,x,y,z,color) {
    const geo=g.toNonIndexed(), {position,uv}=geo.attributes;
    const tint=new T.Float32BufferAttribute(new Float32Array(position.count*3),3);
    for (let i=0;i<position.count;i++) {
      uv.setXY(i,.45,.4);
      tint.setXYZ(i,...color);
    }
    geo.setAttribute('color',tint);
    parts.push(geo.translate(x,y,z));
  }
  for (const side of [-1,1]) {
    for (const sign of [-1,1]) {
      const x=side*(.89+.023*random()), z=sign*(.218+.027*random());
      fitting(new T.CylinderGeometry(.023,.031,.014,8),x,.104,z,[.118,.31,.49]);
      if(decor&&!quality.mobile)
        fitting(new T.CylinderGeometry(.037,.044,.006,8),x,.101,z,[.36,.265,.23]);
    }
    if(decor&&!quality.low && variant%3===1 && side===1) {
      fitting(new T.BoxGeometry(.16,.028,.17),1.066,.109,0,[.085,.23,.31]);
      fitting(new T.TorusGeometry(.057,.014,5,12),1.066,.162,0,[.47,.79,.74]);
    }
  }
  return mergeGeometries(parts);
}

function matchingBoard(objects,i) {
  const entry=objects.find(o=>o.kind==='primitive' && o.name===boardName(i));
  if(!entry || entry.bodyType!=='static') return;
  const {position,scale,quaternion,children}=entry.root;
  const close=(a,b)=>Math.abs(a-b)<.00001;
  if(!close(position.x,0) || !close(position.y,-.1) || !close(position.z,-2-boardLength*(i+.5))
    || !close(scale.x,2.4) || !close(scale.y,.2) || !close(scale.z,boardLength)
    || Math.abs(quaternion.x)+Math.abs(quaternion.y)+Math.abs(quaternion.z)>.00001
    || children[0]?.material?.color?.getHex()!==(i%2?0xb56d37:0xdf9a4f)) return;
  return entry;
}

// On lighter settings a small additive pool stays clipped to the top face
// of this board. No extra light is evaluated on the rest of the scene.
function lampPool(side) {
  const geometry=new T.PlaneGeometry(2.31,boardLength-.07,22,6).rotateX(-Math.PI/2);
  const p=geometry.attributes.position;
  const c=new T.Float32BufferAttribute(new Float32Array(p.count*3),3);
  for (let i=0;i<p.count;i++) {
    const d=(p.getX(i)-side*.91)**2+p.getZ(i)**2;
    const k=Math.exp(-3.1*d);
    c.setXYZ(i,k,.35*k,.05*k);
  }
  geometry.setAttribute('color',c);
  const pool=new T.Mesh(geometry,new T.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false
  }));
  pool.position.y=.102;
  return pool;
}

export function tidalBridge({rule,objects,tower,quality,decor=true,glowEnabled=true,wet=false,wind=1}) {
  const group=new T.Group(), boards=new Map(), variants=new Map();
  group.name='Breakaway timber';
  const lamps=[], power={value:0};
  const beacon=tower?tidalTower({tower,quality,decor,glowEnabled,wind,power}):null;
  if(beacon) group.add(beacon.group);
  let wood, lamp;
  for(let i=0;i<rule.count;i++) {
    const entry=matchingBoard(objects,i);
    if(!entry) continue; // Leave hand-edited meshes to the normal renderer.
    wood??=deckMaterial(quality,wet);
    const variant=[0,5,2,3,1,4,2,0,3,4,5,1][i%12];
    if(!variants.has(variant)) variants.set(variant,boardGeometry(variant,quality,decor));
    const board=new T.Group(), slab=new T.Mesh(variants.get(variant),wood);
    board.name=entry.name;
    board.position.copy(entry.root.position);
    slab.name='Worn timber';
    slab.receiveShadow=true;
    board.add(slab);
    group.add(board);
    boards.set(entry.id,board);
    const side=i===1?-1:i===Math.floor(rule.count*.61)?1:0;
    if(side) {
      const stand=lamp?lamp.clone():guideLamp(quality);
      lamp=stand;
      stand.name='Guide lamp';
      stand.position.set(side*1.012,.1,0);
      board.add(stand);
      if(glowEnabled) {
        const halo=glow(1.48,.125,power);
        halo.name='Guide halo';
        halo.position.set(side*1.012,.635,0);
        board.add(halo);
      }
      const pool=quality.mobile?lampPool(side):new T.PointLight(0xffae50,1.65,2.56);
      if(pool.isLight) pool.position.set(side*.915,.64,0);
      board.add(pool);
      lamps.push(pool);
    }
  }
  return {group,boards,update(time,{dark,amber}) {
    const strength=Math.min(1,.17+amber*.67+dark);
    power.value=.65*strength;
    for(const lamp of lamps) {
      if(lamp.isLight) lamp.intensity=2.35*strength;
      else lamp.material.opacity=.42*strength;
    }
    beacon?.update(time,strength);
  }};
}
