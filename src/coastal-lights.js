import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// A small warm core with a wide soft falloff. Depth testing hides the glow
// behind a post or the player. Offset toward the eye to clear the lantern glass.
export function glow(radius, offset, power) {
  const material=new T.ShaderMaterial({
    uniforms:{ power, radius:{value:radius}, offset:{value:offset} },
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    vertexShader:`
      uniform float radius;
      uniform float offset;
      varying vec2 v;
      void main() {
        v=uv-.5;
        vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
        p.xyz-=normalize(p.xyz)*offset;
        p.xy+=position.xy*radius;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform float power;
      varying vec2 v;
      void main(){
        float r=dot(v,v);
        float halo=.43*exp(-r*24.)+.58*exp(-r*137.);
        gl_FragColor=vec4(1.,.59,.23,halo*power);
      }`,
  });
  const halo=new T.Mesh(new T.PlaneGeometry(1,1),material);
  halo.name='Lamp halo';
  halo.userData.lightOffset=offset;
  return halo;
}

export function harbourLights({pieces,props,mobile}) {
  const group=new T.Group();
  const power={value:1};
  let sweep;
  const sources=[];
  const posts=pieces.filter(p=>p.name==='Post');
  const glass=[], brass=[];
  // Select the two ends of each rail, regardless of the bridge orientation.
  const ends=posts.map(p=>p.position[2]);
  const near=Math.min(...ends), far=Math.max(...ends);
  for(const {position:[x,y,z],scale:[,height]} of posts) {
    if(Math.min(z-near,far-z)>.01) continue;
    const base=y+height/2;
    glass.push(new T.CylinderGeometry(.054,.054,.12,8).translate(x,base+.07,z));
    brass.push(new T.CylinderGeometry(.032,.085,.05,8).translate(x,base+.155,z));
    const halo=glow(.89,.065,power);
    halo.position.set(x,base+.07,z);
    group.add(halo);
  }
  if(glass.length) {
    group.add(new T.Mesh(mergeGeometries(glass), new T.MeshBasicMaterial({color:0xffe6ac,toneMapped:false})),
      new T.Mesh(mergeGeometries(brass), new T.MeshStandardMaterial({color:0xb57836,roughness:.56})));
    // One light per pair keeps fragment cost bounded even for long bridges.
    for(const z of [near,far]) {
      const pool=new T.PointLight(0xffb451,1.65,3.85);
      pool.position.set(0,1.06,z);
      group.add(pool);
      sources.push([pool,pool.intensity]);
    }
  }
  for (const {x,z,lamp} of props) if (lamp) {
    const halo=glow(1.24*lamp,.12*lamp,power);
    halo.position.set(x,lamp,z);
    group.add(halo);
    if (!mobile) {
      const beacon=new T.PointLight(0xffbc63,2.8*lamp,2.4*lamp);
      beacon.position.copy(halo.position);
      group.add(beacon);
      sources.push([beacon,beacon.intensity]);
    }
    // A rotating sheet of light widens in the sea haze. Fade both edges
    // and the far tip. Depth testing lets the lantern housing occlude it.
    const length=Math.min(25,6.2*lamp);
    const cone=new T.CylinderGeometry(length*.095,.055*lamp,length,24,1,true)
      .translate(0,length*.5,0).rotateX(Math.PI/2);
    sweep=new T.Mesh(cone,new T.ShaderMaterial({
      uniforms:{power}, transparent:true, depthWrite:false, side:T.DoubleSide,
      blending:T.AdditiveBlending, forceSinglePass:true,
      vertexShader:`
        varying float alpha;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          float edge=abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz)));
          alpha=smoothstep(0.,.72,edge)*(1.-smoothstep(0.,.98,uv.y));
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        uniform float power;
        varying float alpha;
        void main(){gl_FragColor=vec4(1.,.74,.33,.13*alpha*power);}`,
    }));
    sweep.position.copy(halo.position);
    group.add(sweep);
    break;
  }
  group.userData.update=(t,strength)=>{
    power.value=Math.min(1,strength);
    group.visible=power.value>.02;
    for(const [source,intensity] of sources) source.intensity=intensity*power.value;
    if (sweep) sweep.rotation.y=1.4+t*.43;
  };
  return group;
}

// Depth testing clips fragments. Also hide the *whole* halo when its
// luminous centre disappears, even if the blocker is narrower than the quad.
export function maskHalos(halos,camera,blockers) {
  const ray=new T.Raycaster(), eye=new T.Vector3(), direction=new T.Vector3();
  camera.getWorldPosition(eye);
  for (const halo of halos) {
    halo.getWorldPosition(direction).sub(eye);
    const distance=direction.length();
    ray.far=distance-halo.userData.lightOffset-.018;
    ray.set(eye,direction.normalize());
    halo.visible=ray.far>.12 && !blockers.some(mesh=>mesh.visible && ray.intersectObject(mesh,false).length);
  }
}
