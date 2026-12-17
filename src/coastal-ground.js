import * as T from 'three';
import { noiseField } from './coastal-air.js';
import { sequence, trailMaterial, graniteMaterial } from './coastal-materials.js';
import { shoreline, bankRadius } from './coastal-shore.js';

const tau=2*Math.PI;
const clamp = x=>Math.min(1,Math.max(0,x));

// Build down and out from the exact walkable edge. No displacement, extra
// physics bodies or random height offsets on the playable meadow itself.
export function headland({size,level,mobile,software,ultra},dock=false) {
  const half=dock ? 1.6 : size/2;
  const segments=dock||software ? 48 : mobile ? 80 : ultra ? 192 : 144;
  const positions=[], colors=[], uv=[], indices=[];
  const random=sequence(dock?239:819);
  const tint=new T.Color();
  const sand=new T.Color(0xffe5ad),wet=new T.Color(0xb69970);
  const rock=new T.Color(0x9c9696),moss=new T.Color(0x93a452);
  const rings = [0,.068,.19,.37,.54,.79,1,1.35];
  for(let i=0;i<=segments;i++) {
    const a=(i%segments)/segments*tau, sx=Math.sin(a), sz=Math.cos(a);
    const bank=bankRadius(a,half), reach=shoreline(a,half,dock)-bank;
    const beach=dock ? 0 : clamp((reach-.55)*.91)*clamp(.48+.78*Math.sin(4*a+.6));
    const erosion=.19*Math.sin(9*a)+.1*Math.cos(17*a+.8)+.12*Math.sin(24*a+.2);
    const hummock=dock ? 0 : clamp((Math.abs(sx*bank)-1.16)*1.6)*
      (.27+.12*Math.sin(12*a+.9)+.11*Math.sin(29*a)+.06*Math.cos(45*a));
    for(let j=0;j<rings.length;j++) {
      const t=rings[j], rim=Math.sin(clamp(t)*Math.PI);
      const slope=t+rim*(.08+erosion*.3+.08*beach);
      const r=bank+reach*(t+rim*(.16*erosion-.09*beach));
      const h=level*slope+hummock*Math.sin(Math.min(1,t*2.35)*Math.PI);
      positions.push(sx*r,h,sz*r);
      const strand=clamp((t-.62)*3.8);
      tint.copy(rock).multiplyScalar(.86+erosion*.6+.13*Math.cos(11*t+erosion*5));
      if(!dock) {
        tint.lerp(sand,Math.max(beach,clamp(1-t*7)));
        tint.lerp(moss,clamp(1.15-t*3.3+erosion)*clamp(5*hummock));
      }
      tint.lerp(wet,strand*beach).multiplyScalar(1-.48*strand);
      colors.push(tint.r,tint.g,tint.b);
      uv.push(i/segments*Math.ceil(half*4.3),(r-bank-h)*-.47);
      if (j>0&&i>0) {
        const k=i*rings.length+j,b=k-rings.length;
        indices.push(b-1,b,k-1,b,k,k-1);
      }
    }
  }

  // Weathered ledges: families of tilted slabs, angular fragments and
  // water-worn boulders. Bake the transforms into the same terrain draw.
  const stones=[0,1].map(detail=>new T.IcosahedronGeometry(1,detail));
  function stone(a,r,y,width,depth,height,detail,light) {
    const verts=stones[detail].attributes.position, turn=a+random()*.7-.35;
    const s=Math.sin(turn),c=Math.cos(turn), lean=random()*.76-.38;
    const ox=r*Math.sin(a), oz=r*Math.cos(a);
    const tintBase=rock.clone().lerp(wet,random()*.6).multiplyScalar(light);
    const seed=random()*13;
    for(let i=0;i<verts.count;i++) {
      const nx=verts.getX(i),ny=verts.getY(i),nz=verts.getZ(i);
      const chunk=1+.096*Math.sin(nx*3.6+ny*4+seed)*Math.cos(nz*5.4-seed);
      const x=nx*width*chunk, z=nz*depth*chunk, h=height*(Math.max(-.79,Math.min(.78,ny))*chunk+lean*nx);
      const px=ox+x*c+z*s, pz=oz-x*s+z*c;
      // Keep even the tilted tops outside the collision boundary.
      const outside=Math.max(1,(half+.012)/Math.max(Math.abs(px),Math.abs(pz)));
      positions.push(px*outside,y+h,pz*outside);
      tint.copy(tintBase).lerp(moss,clamp((ny-.43)*2.5)*clamp((y+h+.5)*2)*.81);
      tint.multiplyScalar((.79+.2*ny)*(.56+.44*clamp((y+h-level)*1.3)));
      colors.push(tint.r,tint.g,tint.b);
      uv.push((x+z*.38)*.51,(h+z*.41+lean*x+seed)*.46);
      indices.push(positions.length/3-1);
    }
  }
  const families=dock ? 11 : Math.ceil(half*(software?3:5));
  for(let j=0;j<families;j++) {
    const a=tau*(j+.82*random())/families;
    if (!dock && Math.cos(a)>.90) continue;
    const bank=bankRadius(a,half), reach=shoreline(a,half,dock)-bank;
    if (!dock && reach>1.3 && Math.sin(4*a+.6)>.46) continue;
    const extent=dock ? .42 : Math.min(1.4,half*.29)*(.41+random()*.69);
    const depth=Math.min(.62*extent,reach*.86);
    const high=!dock && reach>.8 && Math.cos(a)<.56 && random()<.48;
    const h=high?1.46+random()*.8:.87;
    const y=level*.61;
    stone(a,bank+depth*.88,y,extent,depth,h,software?0:1,.91+random()*.56);
    const pieces=software ? 1 : mobile ? 3 : 6;
    for(let k=0;k<pieces;k++) {
      const b=a+(random()-.5)*extent*2.75/bank;
      const w=(.09+random()**2*.51)*extent;
      const r=shoreline(b,half,dock)+(random()-.52)*w*1.6;
      stone(b,r,level+.08,w,w*.71,w*(.6+random()*.88),0,.79+random()*.55);
    }
  }
  // Staggered strata at the approach break up the rectangular silhouette.
  // Even the widest ledge stays clear of the two-metre deck.
  if (!dock) for (const side of [-1,1]) {
    for(let x=1.48;x<half+.35;x+=.36+random()*.51) {
      const a=side*Math.atan2(x,half), bank=bankRadius(a,half);
      const width=Math.min(x-1.08,.38+random()*.71);
      const depth=Math.min(.86,(shoreline(a,half)-bank)*.57);
      const crest=-.1+.31*Math.sin(x*1.8+side*2)+.32*random();
      stone(a,bank+depth*.83,level*.46,width,depth,crest-level*.58,1,1+random()*.57);
      if (depth>.56) {
        stone(a,bank+depth*1.48,level*.69,width*1.28,depth*.66,.39+.4*random(),1,1+random()*.63);
      }
      for (let k=0;k<3;k++) {
        const b=a+side*random()*.075, w=.12+random()*.38;
        stone(b,shoreline(b,half),level+.03,w,w*.71,w*1.23,0,1+random()*.45);
      }
    }
  }
  stones.forEach(g=>g.dispose());
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Grouted basalt with a compass rose around the active blue portal.
// Keep the icon, portal trigger and native surface height unchanged.
function quay() {
  const n=512, canvas=document.createElement('canvas');
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d'), pattern=noiseField(n,731), rand=sequence(5731);
  const data=ctx.createImageData(n,n);
  for(let j=0;j<n;j++) for(let i=0;i<n;i++){
    const k=i+n*j, row=j>>6, col=(i+48*(row%2))%96;
    const joint=Math.min(col,95-col,j%64,63-j%64);
    const l=125+145*(pattern[k]-.5)+34*(rand()-.5)-60*(joint<1)+22*(joint===1);
    data.data.set([l*.93,l,l*1.02,255],k*4);
  }
  ctx.putImageData(data,0,0);
  ctx.translate(n/2,n/2);
  ctx.strokeStyle='#d9bc82';
  ctx.fillStyle='#edd6a0';
  for(const radius of [132,139,164]){
    ctx.lineWidth=radius===132?5:2;
    ctx.beginPath();
    ctx.arc(0,0,radius,0,Math.PI*2);
    ctx.stroke();
  }
  for(let i=0;i<32;i++){
    ctx.rotate(Math.PI/16);
    ctx.beginPath();
    const w=i%4===3?11:3;
    ctx.moveTo(-w,139);
    ctx.lineTo(0,i%8===7?207:i%4===3?176:153);
    ctx.lineTo(w,139);
    ctx.fill();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=2;
  const geometry=new T.PlaneGeometry(3.2,3.2).rotateX(-Math.PI/2);
  return new T.Mesh(geometry,new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.024,roughness:.79}));
}

export function coastalGround(options) {
  const {size,landing}=options;
  const group=new T.Group(), stone=graniteMaterial(options);
  const lawn=new T.Mesh(new T.PlaneGeometry(size,size).rotateX(-Math.PI/2),trailMaterial(options));
  group.add(lawn,new T.Mesh(headland(options),stone));
  if (landing) {
    const apron=new T.Mesh(headland(options,true),stone);
    apron.position.z=landing;
    const pad=quay();
    pad.position.set(0,0,landing);
    group.add(apron,pad);
  }
  return group;
}
