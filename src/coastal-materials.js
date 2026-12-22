import * as T from 'three';
import { noiseField } from './coastal-air.js';

export function sequence(seed) {
  return () => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 4294967296;
}
const clamp = t => Math.max(0, Math.min(1,t));
const byte = t => Math.round(Math.min(255,Math.max(t,0)));
const blend = (a,b,t) => a+(b-a)*t;

// Heights are in metres. A sand grain and a ridge of rock should not have
// the same relief merely because they occupy one texel in their own maps.
export function surface(n, metres, tile, {mobile,software,ultra}, paint) {
  const rgba = new Uint8ClampedArray(n*n*4);
  const elevation = new Float32Array(n*n);
  const roughness = new Uint8Array(n*n);
  paint(rgba,elevation,roughness);
  function texture(data, color=false) {
    const t = new T.DataTexture(data,n,n);
    if (color) t.colorSpace = T.SRGBColorSpace;
    if (tile) t.wrapS = t.wrapT = T.RepeatWrapping;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = software ? 1 : mobile ? 2 : ultra ? 8 : 4;
    t.needsUpdate = true;
    return t;
  }
  const pixels = new Uint8Array(rgba.buffer);
  const options = {map:texture(pixels,true),roughness:.91};
  if (software) return new T.MeshStandardMaterial(options);
  const normal = new Uint8Array(n*n*4), orm = new Uint8Array(n*n*4);
  for(let y=0;y<n;y++) {
    const down = (y ? y-1 : tile ? n-1 : 0)*n;
    const up = (y<n-1 ? y+1 : tile ? 0 : n-1)*n;
    for(let x=0;x<n;x++) {
      const i=y*n+x;
      const a=elevation[x ? i-1 : tile ? i+n-1 : i];
      const b=elevation[x<n-1 ? i+1 : tile ? i-n+1 : i];
      const c=elevation[down+x],d=elevation[up+x];
      const dx=(a-b)*n/(2*metres), dy=(c-d)*n/(2*metres);
      const inv=127/Math.hypot(dx,dy,1);
      normal[i*4]=byte(128+dx*inv);
      normal[i*4+1]=byte(128+dy*inv);
      normal[i*4+2]=byte(128+inv);
      normal[i*4+3]=255;
      const hollow=Math.max(0,(a+b+c+d)*.25-elevation[i]);
      orm[i*4]=byte(255*(1-Math.min(.42,hollow*n/metres)));
      orm[i*4+1]=roughness[i];
      orm[i*4+3]=255;
    }
  }
  options.normalMap=texture(normal);
  options.roughnessMap=options.aoMap=texture(orm);
  options.roughness=1;
  return new T.MeshStandardMaterial(options);
}

// A single grounded atlas avoids a stack of overlapping transparent decals.
// UV.y increases toward -Z. The bridge meets the lawn at positive Z.
export function trailMaterial(options) {
  const {size,props,mobile,software}=options;
  const n=software ? 256 : mobile ? 512 : 1024;
  const random=sequence(237), field=noiseField(256,399);
  return surface(n,size,false,options,(rgba,height,rough)=>{
    const step=size/n;
    for(let j=0;j<n;j++) {
      const z=size/2-(j+.5)*step;
      const middle=.18*Math.sin(z*1.23)+.08*Math.cos(3*z);
      const width=.73+.08*Math.cos(z*1.6)+.13*clamp(z-size/2+1.2);
      for(let i=0;i<n;i++) {
        const x=(i+.5)*step-size/2, k=j*n+i;
        const broad=field[Math.floor(j*256/n)*256+Math.floor(i*256/n)]-.49;
        const patch=field[(j&255)*256+(i&255)]-.47;
        const dust=random()-.5;
        const fade=broad*.89+patch*.69+dust*.16;
        const edge=size/2-Math.max(Math.abs(x),Math.abs(z));
        const path=Math.min(Math.hypot(x,z)-1.18,Math.hypot(x-middle,Math.min(0,z))-width);
        const verge=Math.min(path+fade,edge-.17+fade*.85);
        const grass=clamp(.39+3.1*verge);
        const dirt=1-clamp(Math.abs(verge+.025)*4.5);
        const fleck=broad*89+patch*95+dust*52;
        const sand=216+fleck*.66;
        rgba[4*k]=blend(sand,87+fleck,grass)-dirt*32;
        rgba[4*k+1]=blend(sand*.84,122+fleck*.92,grass)-dirt*34;
        rgba[4*k+2]=blend(sand*.59,48+fleck*.46,grass)-dirt*19;
        rgba[4*k+3]=255;
        height[k]=patch*.012+(.0017+.004*grass)*dust+grass*.008;
        rough[k]=byte(208+grass*23+dust*16);
      }
    }
    // Dark soil around rooted objects, painted into the diffuse map.
    for(const prop of props) {
      const ox=(prop.x+size/2)/step, oy=(size/2-prop.z)/step;
      const r=Math.min(1.38,prop.radius+.33)/step;
      for(let j=Math.max(0,Math.floor(oy-r));j<=Math.min(n-1,oy+r);j++)
        for(let i=Math.max(0,Math.floor(ox-r));i<=Math.min(n-1,ox+r);i++) {
          const shadow=1-.49*clamp(1-((i-ox)**2+(j-oy)**2)/r**2)**2;
          const k=(j*n+i)*4;
          for(let c=0;c<3;c++) rgba[k+c]*=shadow;
        }
    }
    // Gravel with rounded normals and contact shadows, grouped at the verge.
    for(let p=0;p<Math.floor(450*size);p++) {
      const x=(random()+random()-1)*1.55, z=(random()-.2)*size*.71;
      if(z<-.88 && Math.hypot(x,z)>1.27) continue;
      const cx=n*.5+x/step, cy=n*.5-z/step;
      const w=(.004+random()**5*(.025+.047*Math.abs(x)))/step;
      const h=w*(.45+.55*random()), tint=128+random()*100;
      for(let j=Math.max(0,Math.floor(cy-h-1));j<=Math.min(n-1,cy+h+1);j++)
        for(let i=Math.max(0,Math.floor(cx-w-1));i<=Math.min(n-1,cx+w+1);i++) {
          const f=1-((i-cx)/w)**2-((j-cy)/h)**2, k=j*n+i;
          if(f<-.54) continue;
          if(f<0) {
            for(let c=0;c<3;c++) rgba[k*4+c]*=.86;
          } else {
            rgba[k*4]=tint; rgba[k*4+1]=tint*.87; rgba[k*4+2]=tint*.68;
            height[k]+=Math.sqrt(f)*w*step*.34;
            rough[k]=182;
          }
        }
    }
  });
}

// Mineral bands run mostly horizontally. The normal map follows the strata
// and chipped fissures, independently of lichen and quartz colour.
export function graniteMaterial(options) {
  const n=options.mobile ? 128 : 512;
  const field=noiseField(n,1573), r=sequence(752);
  const at=(x,y)=>field[(y&(n-1))*n+(x&(n-1))];
  const material=surface(n,2.1,true,options,(rgba,height,rough)=>{
    for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
      const i=y*n+x, noise=at(x,y)-.5, grit=at(x*5,y*5)-.5;
      const stripe=Math.sin(2*Math.PI*(y*9/n+noise*.95+grit*.16));
      const vein=clamp(1-Math.abs(at(x*2,y*3)-.46)*32);
      const fissure=clamp((stripe-.74)*4)*clamp(.64+grit*3);
      const speckle=r()-.5;
      const a=186+noise*180+grit*117+speckle*42-fissure*32+vein*29;
      rgba[i*4]=a; rgba[i*4+1]=a*.985; rgba[i*4+2]=a*.96+grit*24;
      rgba[i*4+3]=255;
      height[i]=noise*.062+grit*.018+speckle*.0019-fissure*.009+vein*.0022;
      rough[i]=byte(194+noise*87+speckle*13-vein*32);
    }
  });
  material.vertexColors=true;
  return material;
}
