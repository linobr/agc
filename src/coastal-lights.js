import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// A small warm core with a wide soft falloff. Depth testing hides the glow
// behind a post or the player. Offset toward the eye to clear the lantern glass.
function glow(radius, offset) {
  const material=new T.ShaderMaterial({
    uniforms:{ radius:{value:radius}, offset:{value:offset} },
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
      varying vec2 v;
      void main(){
        float r=dot(v,v);
        float halo=.43*exp(-r*24.)+.58*exp(-r*137.);
        gl_FragColor=vec4(1.,.59,.23,halo);
      }`,
  });
  return new T.Mesh(new T.PlaneGeometry(1,1),material);
}

export function harbourLights({pieces,props,mobile}) {
  const group=new T.Group();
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
    const halo=glow(.89,.065);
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
    }
  }
  for (const {x,z,lamp} of props) if (lamp) {
    const halo=glow(1.24*lamp,.12*lamp);
    halo.position.set(x,lamp,z);
    group.add(halo);
    if (!mobile) {
      const beacon=new T.PointLight(0xffbc63,2.8*lamp,2.4*lamp);
      beacon.position.copy(halo.position);
      group.add(beacon);
    }
    break;
  }
  return group;
}
