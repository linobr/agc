import * as T from 'three';
import { weathering } from './coastal-horizon.js';
import { noiseField } from './coastal-air.js';

function randomSequence() {
  let state = 5731;
  return () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
}

const clamp = x => Math.max(0,Math.min(1,x));

// Paint at world scale, including weathered patches at the edge of the
// footpath. No scan pixels, project textures or external image resources.
function meadowMaterial(size, mobile, props) {
  const n = mobile ? 512 : 1024, step = size/n;
  const data = new Uint8ClampedArray(n*n*4);
  const rand = randomSequence(), pattern = noiseField(256,236);
  for (let j=0; j<n; j++) {
    const z = (j+.5)*step - size/2;
    const middle = .18*Math.sin(z*1.23);
    for (let i=0; i<n; i++) {
      const x = (i+.5)*step - size/2, k = (j*n+i)*4;
      const broad = pattern[Math.floor(j*256/n)*256+Math.floor(i*256/n)]-.5;
      const mottled = pattern[(j&255)*256+(i&255)]-.5;
      const grain = rand()-.5;
      const fade = broad*.96 + mottled*.6 + grain*.16;
      const verge = size/2 - Math.max(Math.abs(x),Math.abs(z));
      const path = Math.min(Math.hypot(x, z)-1.21,Math.hypot(x-middle,Math.min(0,z))-.84);
      const grass = clamp(.4+Math.min(3.1*(path+fade),4.3*(verge-.29+fade)));
      const tint = broad*107+mottled*94+grain*42;
      // Deepen the earth at the roots, with sparse worn hollows in the sand.
      const sand = (1-grass)*(1+tint*.0025);
      data[k] = sand*216+grass*(107+tint*1.16);
      data[k+1] = sand*183+grass*(146+tint*.92);
      data[k+2] = sand*128+grass*(57+tint*.56);
      data[k+3] = 255;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width=canvas.height=n;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(data,n,n),0,0);
  // Handfuls of pale pebbles and their occlusion marks.
  for(let i=0; i<n*1.7; i++){
    const x = (rand()+rand()-1)*1.38, z = (rand()-.21)*size*.68;
    if (z<-.7 && Math.hypot(x,z)>1.3) continue;
    const r = (.003+.047*Math.pow(rand(),4))/step;
    ctx.beginPath();
    ctx.ellipse(n/2+x/step,n/2+z/step,r,r*(.4+.45*rand()),rand()*Math.PI,0,Math.PI*2);
    ctx.fillStyle = rand()>.5?'#ead9ac':'#bb966c';
    ctx.shadowOffsetY = r*.43;
    ctx.shadowColor = '#58351f95';
    ctx.fill();
  }
  ctx.shadowColor = 'transparent';
  for (const prop of props) {
    const x=n/2+prop.x/step, z=n/2+prop.z/step, r=Math.min(1.3,prop.radius+.24)/step;
    const shade=ctx.createRadialGradient(x,z,0,x,z,r);
    shade.addColorStop(0,'#221607aa');
    shade.addColorStop(.5,'#36292044');
    shade.addColorStop(1,'#36292000');
    ctx.fillStyle=shade;
    ctx.fillRect(x-r,z-r,2*r,2*r);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = mobile ? 2 : 4;
  return new T.MeshStandardMaterial({map,roughness:.93, bumpMap:map, bumpScale:.017});
}

function skirting(size, height, dock, stone, software) {
  const rock = new T.IcosahedronGeometry(1,software ? 0 : 1);
  const rand = randomSequence(), half=size/2;
  const positions=[], colors=[], indices=[], uv=[];
  const color = new T.Color();
  function vertex(x,y,z,base,light) {
    positions.push(x,y,z);
    uv.push((x+z*.85)*.38, (y+.32*x-.21*z)*.42);
    color.setHex(base).multiplyScalar(light);
    colors.push(color.r,color.g,color.b);
  }
  // Vary the sea cliff below the walkable edge, never its actual height.
  const steps = Math.ceil(size * 5);
  for(let side=0; side<4; side++){
    const angle=side*Math.PI*.5, c=Math.round(Math.cos(angle)), s=Math.round(Math.sin(angle));
    for(let i=0; i<=steps; i++){
      const t=size*i/steps-half, edge=half+Math.min(1,(half-Math.abs(t))*3)*(.12+rand()*.28);
      const x=t*c,z=-t*s;
      const k=positions.length/3;
      vertex(x+s*half,0,z+c*half,0xccab7d,.9);
      vertex(x+s*edge,-.13-rand()*.15,z+c*edge,0x988268,.89);
      vertex(x+s*half,height-.4,z+c*half,0x564f47,.8);
      if(i)indices.push(k-3,k-2,k,k,k-2,k+1,k-2,k-1,k+1,k+1,k-1,k+2);
    }
    const a=rock.attributes.position;
    for(let i=0; i<steps; i++){
      const t=(i+rand())/steps*size-half;
      if((side===(dock?2:0))&&Math.abs(t)<1.24) continue;
      const small=i%3===0;
      const depth=small?.18+rand()*.24:.29+rand()*.49;
      const h=small?.25+rand()*.39:.55+rand()*.48;
      const base=small?height+.04:-h-.04+rand()*.16;
      const width=small?.17+rand()*.33:.39+rand()*.53;
      const u=half+(small?.5+rand()*.64:.02+rand()*.18);
      const tone=[0x999392,0xcdbaa1,0x958f81,0xcabda2,0x88837a][i%5];
      for(let j=0;j<a.count;j++){
        const x=t+width*a.getX(j)+.13*a.getY(j);
        const y=base+h*a.getY(j);
        const z=u+depth*a.getZ(j)+.085*Math.sin(a.getX(j)*12+a.getY(j)*6);
        const wet=clamp((y-height-.11)*3);
        const moss=y>-.17&&i%3===1;
        indices.push(positions.length/3);
        vertex(x*c+z*s,y,z*c-x*s,moss?0x759138:tone,(.51+.49*wet)*(.85+.26*a.getY(j)));
      }
    }
  }
  rock.dispose();
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,roughness:.93,side:T.DoubleSide,map:stone,bumpMap:stone,bumpScale:.043}));
}

// Grouted basalt with a compass rose around the active blue portal.
// Keep the icon, portal trigger and native surface height unchanged.
function quay() {
  const n=512, canvas=document.createElement('canvas');
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d'), pattern=noiseField(n,731), rand=randomSequence();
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

export function coastalGround({size,level,mobile,landing,props,software}) {
  const group=new T.Group(), stone=weathering();
  const lawn=new T.Mesh(new T.PlaneGeometry(size,size).rotateX(-Math.PI/2),meadowMaterial(size,mobile,props));
  group.add(lawn,skirting(size,level,false,stone,software));
  if (landing) {
    const apron=skirting(3.2,level,true,stone,software);
    apron.position.z=landing;
    const pad=quay();
    pad.position.set(0,0,landing);
    group.add(apron,pad);
  }
  return group;
}
