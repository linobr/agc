import * as T from 'three';
import {radiusAt,segments} from './surface-rules.js';
import {seaLevel} from './tidal-water.js';
import {sequence} from './coastal-materials.js';

// Fixed-size pool. An event can never remove a collider or advance the round.
export function tidalEffects({rule,quality,wind,group,reduced,decor}) {
  const max=quality.low?24:quality.mobile?48:90;
  const island=rule.kind==='shrink';
  const pieces=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
    new T.MeshBasicMaterial(),max);
  pieces.name='Sod and spray';
  pieces.frustumCulled=false;
  pieces.count=0;
  group.add(pieces);
  const temp=new T.Object3D(),tint=new T.Color(),bits=[];
  const rings=Array.from({length:5},()=>{
    const ring=new T.Mesh(new T.RingGeometry(.89,1,48).rotateX(-Math.PI/2),
      new T.MeshBasicMaterial({color:0xfeefa7,transparent:true,depthWrite:false}));
    ring.visible=false;
    group.add(ring);
    return ring;
  });
  const shadow=new T.Mesh(new T.CircleGeometry(1,32).rotateX(-Math.PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{strength:{value:1},edge:{value:0},arc:{value:2*Math.PI/segments}},
    vertexShader:'varying vec2 coord; varying vec2 world;void main(){coord=uv-.5;vec4 w=modelMatrix*vec4(position,1.);world=w.xz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader:`varying vec2 coord;varying vec2 world;uniform float strength,edge,arc;
      void main(){
        if(edge>0.&&length(world)*cos(mod(atan(world.y,world.x)+6.283185,arc)-arc*.5)>edge)discard;
        float r=dot(coord,coord);
        gl_FragColor=vec4(.014,.009,.028,strength*(.64*exp(-18.*r)+.31*exp(-55.*r)));
      }`,
  }));
  shadow.name='Landing shadow';
  shadow.visible=false;
  group.add(shadow);
  let next=0;
  function ring(x,y,z,r,d,color) {
    const o=rings[next++%rings.length];
    o.visible=true;
    o.material.color.set(color);
    o.position.set(x,y,z);
    o.userData={r,d,t:0};
  }
  function splash(x,z,seed) {
    if (reduced) return;
    ring(x,seaLevel+.018,z,.85,.64,0xc1fffa);
    const rng=sequence(317+seed);
    for(let i=0;i<(quality.low?4:10);i++){
      const a=rng()*Math.PI*2;
      bits.push({x,z,y:seaLevel,v:1.9+1.4*rng(),dx:Math.cos(a)*.82,dz:Math.sin(a)*.82,s:.025+.027*rng(),color:0xc1fffa});
    }
  }
  function takeoff(jump) {
    if (reduced) return;
    const rng=sequence(7283+jump);
    const inner=radiusAt(rule,jump), outer=radiusAt(rule,jump-1);
    for(let i=0;i<(quality.low?12:decor?46:20);i++) {
      const a=rng()*Math.PI*2, r=inner+(outer-inner)*rng();
      const x=Math.cos(a),z=Math.sin(a);
      bits.push({x:r*x,z:r*z,y:.035,v:rng()*1.35,dx:x*1.17,dz:z*1.17,
        s:Math.min(.025+.093*rng(),(r-inner)*.75),color:[0x985735,0xc3d855,0xfaf29c,0xf0a849][i%4],earth:true});
    }
  }
  function reset() {
    bits.length=pieces.count=next=0;
    for(const r of rings) r.visible=false;
    shadow.visible=false;
  }
  function update(dt,player,jumps,sun) {
    if(player) {
      const p=player.position;
      const foot=player.data.support(p,.04,2);
      shadow.visible=!!foot && p.y>=foot.height-.02;
      if (shadow.visible) {
        const h=Math.max(0,p.y-foot.height);
        const offset=.17+.19*h;
        shadow.position.set(p.x-sun.x*offset,foot.height+.011,p.z-sun.z*offset);
        shadow.scale.set(.58+h*.15,1,.91+h*.16);
        shadow.rotation.y=Math.atan2(sun.x,sun.z);
        shadow.material.uniforms.edge.value=island?radiusAt(rule,jumps)*Math.cos(Math.PI/segments):0;
        shadow.material.uniforms.strength.value=1-.38*Math.min(1,h);
      }
    } else shadow.visible=false;
    for (const o of rings) if(o.visible) {
      const u=o.userData, progress=(u.t+=dt)/u.d;
      if(progress>=1) {o.visible=false;continue;}
      o.scale.setScalar(u.r*(.24+.76*progress));
      o.material.opacity=(1-progress)*.94;
    }
    let hits=0;
    for(let i=bits.length-1;i>=0;i--) {
      const b=bits[i];
      b.v-=10*dt;
      b.y+=b.v*dt;
      b.x+=(b.dx+.1*wind)*dt;
      b.z+=b.dz*dt;
      if (b.y<seaLevel) {
        bits.splice(i,1);
        if(b.earth && hits++<2 && !quality.low) ring(b.x,seaLevel+.021,b.z,.39,.46,0xc1fffa);
      }
    }
    if(bits.length>max) bits.splice(0,bits.length-max);
    pieces.count=bits.length;
    for(let i=0;i<bits.length;i++) {
      const b=bits[i];
      temp.position.set(b.x,b.y,b.z);
      temp.rotation.set(b.y*3,0,i*4);
      temp.scale.set(b.s,b.s*(b.earth?.68:1.8),b.s*.8);
      temp.updateMatrix();
      pieces.setMatrixAt(i,temp.matrix);
      pieces.setColorAt(i,tint.set(b.color));
    }
    if (bits.length) {pieces.instanceMatrix.needsUpdate=true;pieces.instanceColor.needsUpdate=true;}
  }
  return {takeoff,splash,reset,update,dispose:()=>pieces.dispose(),
    land(p,win) {
      if(!reduced) ring(p.x,.019,p.z,win?1.65:.63,win?.64:.28,win?0xffdf54:0xfff7ba);
    }};
}
