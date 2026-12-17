import * as T from 'three';
import { sequence } from './coastal-materials.js';

// A single mesh for the flock. Fold the second joint more slowly than the
// first on the upstroke. In still mode, the birds hold a gliding pose.
function seabirds(group, compact) {
  const count=compact ? 3 : 7;
  const wing=new T.BufferGeometry(), indices=[];
  const position=new T.BufferAttribute(new Float32Array(count*12*3),3).setUsage(T.DynamicDrawUsage);
  for(let i=0;i<count*12;i+=6) indices.push(i,i+1,i+2,i+1,i+3,i+2,i+2,i+3,i+4,i+3,i+4,i+5);
  wing.setAttribute('position',position);
  wing.setIndex(indices);
  const flock=new T.Mesh(wing,new T.MeshBasicMaterial({color:0x475869,side:T.DoubleSide}));
  flock.frustumCulled=false;
  group.add(flock);
  return (t,light)=>{
    flock.visible=light.dark<.5;
    if(!flock.visible) return;
    for(let i=0;i<count;i++) {
      const a=t*.095+i*.084+2.5+.09*Math.sin(i*19);
      const radius=25+2.1*Math.sin(i*7), x=Math.sin(a)*radius, z=Math.cos(a)*radius-3;
      const y=5+.59*i+1.5*Math.sin(a*3+i*3.61);
      const flap=Math.max(0,Math.sin(.67*t+i*1.6))*Math.sin(t*8+i*1.7);
      for (const sign of [-1,1]) {
        const k=i*12+(sign>0 ? 6 : 0);
        const point=(j,out,h,fwd)=>position.setXYZ(k+j,
          x+Math.sin(a)*out*sign+Math.cos(a)*fwd, y+h, z+Math.cos(a)*out*sign-Math.sin(a)*fwd);
        point(0,0,0,.16); point(1,0,-.04,-.21);
        point(2,.32,.12+.18*flap,.12); point(3,.32,.1+.18*flap,-.055);
        point(4,.66,.08+.37*flap,-.14); point(5,.54,.06+.35*flap,-.18);
      }
    }
    position.needsUpdate=true;
  };
}

function showers(group,compact,landing) {
  const rand=sequence(932), count=compact?360:1180;
  const geometry=new T.BufferGeometry(), coords=new Float32Array(count*6);
  const time={value:0};
  for(let i=0;i<count;i++) {
    const x=rand()*30-15, y=rand()*13, z=rand()*(28+landing)-14;
    coords.set([x,y,z,x+.036,y-.18,z+.012],i*6);
  }
  geometry.setAttribute('position',new T.BufferAttribute(coords,3));
  const drops=new T.LineSegments(geometry,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{time},
    vertexShader:`
      uniform float time;
      varying float opacity;
      void main(){
        vec3 pos=position;
        float head=position.y+float(gl_VertexID%2)*.18;
        float age=mod(13.-head+time*9.,13.);
        pos+=vec3(.2,-1.,.067)*age;
        pos.y=13.-age+(position.y-head);
        vec4 v=modelViewMatrix*vec4(pos,1.);
        opacity=.32*smoothstep(.05,1.,pos.y)*smoothstep(.6,2.,-v.z);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying float opacity;
      void main(){gl_FragColor=vec4(.78,.9,1.,opacity);}`,
  }));
  drops.frustumCulled=false;
  group.add(drops);
  return (t,light,still)=>{ drops.visible=!still; time.value=t; };
}

function portalGlow(group,landing) {
  const time={value:0};
  const aura=new T.Mesh(new T.CylinderGeometry(.52,.52,1.48,48,1,true),new T.ShaderMaterial({
    uniforms:{time},side:T.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,
    vertexShader:`varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;
      uniform float time;
      void main(){
        float w=v.x*6.283185;
        float flare=pow(max(0.,cos(w*16.+sin(w*3.+time)-time*1.8)),8.);
        float ripple=pow(max(0.,cos(v.y*9.-time*3.+sin(w*4.)*.42)),28.);
        float a=(.095+.17*flare+.28*ripple)*pow(1.-v.y,3.);
        gl_FragColor=vec4(.09,.83,1.,a);
      }`,
  }));
  aura.position.set(0,.78,landing);
  group.add(aura);
  return t=>{ time.value=t; };
}

export function coastalLife({weather,mobile,landing,low}) {
  const group=new T.Group(), motion=[];
  if(weather==='rain') motion.push(showers(group,mobile,landing));
  else if (!low && weather!=='mist') motion.push(seabirds(group,mobile));
  if(landing) motion.push(portalGlow(group,landing));
  group.userData.update=(t,light,still)=>{ for (const advance of motion) advance(t,light,still); };
  return group;
}
