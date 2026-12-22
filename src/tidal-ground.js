import * as T from 'three';
import { noiseField } from './coastal-air.js';
import { sequence, surface, graniteMaterial } from './coastal-materials.js';
import { drawSurface, segments, radiusAt } from './surface-rules.js';

const tau=2*Math.PI;
const clamp=x=>Math.max(0,Math.min(1,x));
const blend=(a,b,t)=>a+(b-a)*t;

// One seeded atlas covers the entire original meadow. Surface() converts the
// metre heights to tangent normals and keeps the roughness channel linear.
function turfMaterial(diameter,quality) {
  const n=quality.mobile?256:512, mask=n-1;
  const field=noiseField(n,9317), random=sequence(3055);
  return surface(n,diameter,false,quality,(rgba,height,rough)=>{
    const at=(u,v)=>field[(u&mask)+(v&mask)*n]-.49;
    for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
      const k=i+j*n, x=(i+.5-n/2)*diameter/n, z=(n/2-j-.5)*diameter/n;
      const broad=at(i,j), patch=at(3*i,3*j), tuft=at(11*i+4*j,13*j);
      const speck=random()-.5;
      // A sun-dried clearing breaks up into wisps at the verge. Moss favours
      // hollows. Both patterns remain in place as the ground falls away.
      const dry=clamp(2.48-Math.hypot(x,z)*1.12+3*broad+1.9*patch+tuft+.22*speck);
      const moss=clamp(-.56-6*patch+2*tuft+.33*speck)*(1-.92*dry);
      const grain=84*broad+68*tuft+32*patch+31*speck;
      rgba[4*k]=blend(119,217,dry)+grain-56*moss;
      rgba[4*k+1]=blend(172,188,dry)+.86*grain-27*moss;
      rgba[4*k+2]=blend(68,101,dry)+.54*grain+7*moss;
      rgba[4*k+3]=255;
      height[k]=.052*broad+.025*patch+.009*tuft+.005*speck+.007*moss;
      rough[k]=215+22*dry-36*moss+23*speck;
    }
  });
}

function mesh(name,positions,material,colors,uv,indices) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  if (colors) g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  if (uv) g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  if (indices) g.setIndex(indices);
  if (!material.isMeshBasicMaterial) g.computeVertexNormals();
  const result=new T.Mesh(g,material);
  result.name=name;
  return result;
}

// Subdivide the straight sides of the collision polygon, never a larger
// circle. The lip only extends *inwards*. The faceted cliff reaches the
// contour again just below the splash line, where the surf makes contact.
function strata(quality) {
  const steps=quality.low?3:quality.mobile?5:8, n=segments*steps;
  const face=[],tint=[],uv=[],lip=[],edge=[];
  const rng=sequence(975);
  const v=Array.from({length:segments},(_,i)=>[Math.cos(tau*i/segments),Math.sin(tau*i/segments)]);
  for (let i=0;i<n;i++) {
    const j=Math.floor(i/steps), f=(i%steps)/steps, a=v[j], b=v[(j+1)%segments];
    const x=blend(a[0],b[0],f), z=blend(a[1],b[1],f), t=i*tau/n;
    const crack=rng()**4, fold=.42*Math.cos(12*t)+.29*Math.sin(21*t+.31)+.22*rng();
    const sod=.095+.04*fold+.035*rng();
    const soil=.36+.14*Math.sin(7*t)+.065*fold+.06*rng();
    const width=.029+.012*fold+.013*rng();
    const light=.91+.18*rng()-.24*crack;
    for(const [r,color] of [[1-width,0x6f9236],[1-width*.59,0xadba49],[1-width*.37,0xffd774],[1,0xfff6bf]]) {
      lip.push(x*r,.002,z*r);
      edge.push(...new T.Color(color).multiplyScalar(light).toArray());
    }
    const rock=.988-.014*fold-.034*crack;
    for(const [r,h,color] of [
      [1,0,0x9caa42],[.999,-sod,0x606e29],[.984,-sod-.045,0x4b291e],
      [.996,-soil,0xf0a65c],[.98,-soil-.065,0x744131],
      [rock,-.76+.09*fold,0xd49c78],[rock*.993,-.9+.09*fold,0x836557],
      [rock,-1.12+fold*.09,0x907773],[1,-1.29,0x423f49],[1,-1.58,0x242935]
    ]) {
      face.push(x*r,h,z*r);
      tint.push(...new T.Color(color).multiplyScalar(light*(1+.19*fold-.35*crack)).toArray());
      uv.push(i/n,-h*.54);
    }
  }
  function strip(positions,colors,material,map) {
    const rows=positions.length/(3*n), indices=[];
    // Duplicate the first column only to close the U seam.
    positions.push(...positions.slice(0,rows*3));
    colors.push(...colors.slice(0,rows*3));
    if (map) for(let j=0;j<rows;j++) map.push(1,map[2*j+1]);
    for(let i=0;i<n;i++) for(let j=0;j<rows-1;j++){
      const k=i*rows+j;
      indices.push(k,k+rows,k+1,k+1,k+rows,k+rows+1);
    }
    return mesh(map?'Tidal strata':'Tidal rim',positions,material,colors,map,indices);
  }
  const rim=strip(lip,edge,new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));
  const cliff=strip(face,tint,graniteMaterial({...quality,mobile:!quality.ultra}),uv);
  return {cliff,rim};
}

// One draw for the whole meadow. Order tufts by maximum reach including the
// wind envelope. Each remaining tuft fits even inside the polygon's incircle.
function seaGrass(rule,quality,wind) {
  const rng=sequence(670), blades=[], positions=[], colors=[];
  const maxRadius=radiusAt(rule,0)*Math.cos(Math.PI/segments);
  const breeze=wind || 0;
  const count=quality.low?60:quality.mobile?115:255;
  for(let i=0;i<count;i++) {
    const a=rng()*tau, r=Math.sqrt(rng())*maxRadius;
    if(r<1.3 || r+.35>maxRadius) continue;
    const x=r*Math.cos(a), z=r*Math.sin(a);
    const seedling=new T.Color(0x528535).lerp(new T.Color(0xb6bc4f),rng());
    for(let j=0;j<9;j++){
      const ox=x+(rng()-.5)*.26, oz=z+(rng()-.5)*.2;
      const h=.055+.14*rng(), w=.01+.014*rng(), tilt=(.45*breeze+rng()-.5)*h;
      const lean=(rng()-.5)*h;
      blades.push({reach:Math.hypot(ox,oz)+Math.hypot(tilt,lean)+w+.34*h,
        points:[ox-w,0,oz+w, ox+w,0,oz-w, ox+tilt,h,oz+lean],
        rgb:seedling.clone().multiplyScalar(.8+.4*rng()).toArray()});
    }
  }
  blades.sort((a,b)=>a.reach-b.reach);
  for(const {points,rgb} of blades){
    positions.push(...points);
    for(const s of [.28,.6,1.6]) colors.push(rgb[0]*s,rgb[1]*s,rgb[2]*s);
  }
  const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
  const gust={value:new T.Vector2(0,breeze)};
  material.onBeforeCompile=shader=>{
    shader.uniforms.tidalWind=gust;
    shader.vertexShader='uniform vec2 tidalWind;\n'+shader.vertexShader.replace('#include <begin_vertex>',[
      '#include <begin_vertex>',
      'float phase = tidalWind.x*2.7 - position.x*tidalWind.y*1.7 + position.z*2.;',
      'transformed.x += .33*position.y*tidalWind.y*sin(phase);'
    ].join('\n'));
  };
  const grass=mesh('Tidal grass',positions,material,colors);
  const counts=Array.from({length:rule.count+1},(_,i)=>{
    const safe=radiusAt(rule,i)*Math.cos(Math.PI/segments)-.18;
    return 3*blades.filter(b=>b.reach<safe).length;
  });
  grass.userData.update=(time,jumps,dark,amber)=>{
    grass.geometry.setDrawRange(0,counts[jumps]);
    gust.value.x=time;
    material.color.setRGB(.85-.57*dark,.92-.25*amber-.54*dark,.8-.32*amber-.16*dark);
  };
  return grass;
}

export function tidalGround({rule,quality,decor,wind}) {
  const group=new T.Group(), diameter=radiusAt(rule,0)*2;
  const positions=[], uv=[];
  drawSurface(rule,(...triangle)=>{
    for (let i=0;i<3;i++) {
      const [x,y,z]=triangle[i];
      positions.push(x,y,z);
      uv.push(.5+x/diameter,.5-z/diameter);
    }
  });
  const turf=mesh('Tidal turf',positions,turfMaterial(diameter,quality),null,uv);
  turf.receiveShadow=true;
  const {cliff,rim}=strata(quality);
  group.add(turf,cliff,rim);
  const grass=decor && seaGrass(rule,quality,wind);
  if (grass) group.add(grass);
  let previous=-1;
  function update(time,jumps,{dark=0,amber=0}={},pulse=0) {
    if (previous!==jumps) {
      previous=jumps;
      turf.geometry.setDrawRange(0,3*segments*(1+2*(rule.value?rule.count-jumps:0)));
      const radius=radiusAt(rule,jumps);
      for (const face of [rim,cliff]) face.scale.set(radius,1,radius);
      const m=cliff.material;
      for (const tex of [m.map,m.normalMap,m.roughnessMap])
        if (tex) tex.repeat.x=Math.max(1,Math.round(tau*radius/2.1));
    }
    rim.material.color.setRGB((1-.48*dark)*(1-.76*pulse),1+.8*pulse,1+.42*dark+2*pulse);
    grass && grass.userData.update(time,jumps,dark,amber);
  }
  update(0,0);
  return {group,update};
}
