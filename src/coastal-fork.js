import * as T from 'three';
import { timber } from './coastal-bridge.js';
import { sequence } from './coastal-materials.js';
import { coastalLife } from './coastal-life.js';

// All pieces here are play-only. The project owns the collision meshes.
// Bake the small, static details into one buffer per material and region.
function batch(parent, name) {
  const vertices=[], colors=[], uv=[], tint=new T.Color();
  function face(points,color,shade=1) {
    tint.setHex(color).multiplyScalar(shade);
    for (const i of points.length===3?[0,1,2]:[0,1,2,0,2,3]) {
      const p=points[i];
      vertices.push(...p);
      colors.push(tint.r,tint.g,tint.b);
      uv.push(p[0]/2.4,p[2]/.8);
    }
  }
  function top(x,y,z,w,d,c,shade) {
    face([[x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2],[x-w/2,y,z-d/2]],c,shade);
  }
  function box(x,y,z,w,h,d,c) {
    top(x,y+h/2,z,w,d,c);
    top(x,y-h/2,z,w,d,c,.38);
    for(const side of [-1,1]) {
      const a=x+side*w/2, b=z+side*d/2, lo=y-h/2,hi=y+h/2;
      face([[a,lo,z-d/2],[a,hi,z-d/2],[a,hi,z+d/2],[a,lo,z+d/2]],c,.61);
      face([[x-w/2,lo,b],[x+w/2,lo,b],[x+w/2,hi,b],[x-w/2,hi,b]],c,.76);
    }
  }
  function build(material=new T.MeshBasicMaterial({toneMapped:false})) {
    if (!vertices.length) { material.dispose(); return; }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    if (material.map) g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    if (material.isMeshStandardMaterial) g.computeVertexNormals();
    material.vertexColors=true;
    material.side=material.isMeshStandardMaterial ? T.FrontSide : T.DoubleSide;
    const mesh=new T.Mesh(g,material);
    mesh.name=name;
    parent.add(mesh);
    return mesh;
  }
  return {face,top,box,build};
}

function paint(width,height,draw) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  draw(canvas.getContext('2d'));
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

// Scrolling tapered foam gives the current a direction, even in still mode.
// No reflection target or screen-space pass on this narrow channel.
function channel(group,layout,compact,night) {
  const random=sequence(184);
  const map=paint(512,256,ctx=>{
    ctx.fillStyle=night?'#123950':'#087e93';
    ctx.fillRect(0,0,512,256);
    for(let i=0;i<170;i++) {
      const x=random()*512,y=random()*256,w=6+random()*75;
      ctx.fillStyle=i%8===0?'#e1fffa':i%2?'#75ffe73d':'#0a375a33';
      for(const a of [x,x-512]) {
        ctx.beginPath();
        ctx.moveTo(a,y);
        ctx.lineTo(a+w*.79,y-1.8);
        if(i%8===0) ctx.lineTo(a+w*.75,y-4);
        ctx.lineTo(a+w,y);
        if(i%8===0) ctx.lineTo(a+w*.75,y+4);
        ctx.lineTo(a+w*.79,y+1.8);
        ctx.fill();
      }
    }
  });
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(9,18);
  const sea=new T.Mesh(new T.PlaneGeometry(90,90),new T.MeshBasicMaterial({map,toneMapped:false}));
  sea.renderOrder=2; // draw only water pixels left uncovered by opaque land
  sea.rotation.x=-Math.PI/2;
  sea.position.set(0,-1.32,-15);
  group.add(sea);
  const cliffs=batch(group,'Coves');
  for(const z of [layout.entry,layout.exit]) {
    for(let i=-7;i<7;i++) {
      const shore=(j,y)=>[j,y,z+(z===layout.entry?-1:1)*(.28+.14*Math.sin(j*5))];
      const lip=[i,0,z],tip=[i+1,0,z];
      cliffs.face([lip,tip,shore(i+1,-.65),shore(i,-.65)],0xbd8051,.7+random()*.42);
      cliffs.face([shore(i,-.65),shore(i+1,-.65),shore(i+1,-1.6),shore(i,-1.6)],0x643d37,.76+random()*.33);
    }
  }
  const count=compact?8:15;
  for(let i=0;i<count;i++) {
    const angle=2*Math.PI*i/count;
    const x=Math.cos(angle)*30,z=-16+Math.sin(angle)*30,r=6+random()*5,h=.5+random()*3;
    for(let j=0;j<6;j++) {
      const at=(k,y,s)=>[x+r*s*Math.cos(k*Math.PI/3),y,z+r*s*Math.sin(k*Math.PI/3)];
      const a=at(j,h,.52), b=at(j+1,h,.52);
      cliffs.face([at(j,-2.5,1),at(j+1,-2.5,1),b,a],night?0x203153:0x67949d,.81+random()*.19);
      cliffs.face([a,b,[x,h+1.5,z]],night?0x223d61:0x58a99b,.82+random()*.21);
    }
  }
  cliffs.build();
  return map;
}

function crossingDetails(group,layout,objects,wet,hidden) {
  const boards=batch(group,'Planks'), edges=batch(group,'Wayfinding'), finish=batch(group,'Finish');
  const random=sequence(205);
  let hasDeck=false;
  for(const {kind,bodyType,root,name} of objects) {
    if(kind!=='primitive'||bodyType!=='static'||!root.visible||Math.abs(root.quaternion.w)<.999999) continue;
    const {x,y,z}=root.position, {x:w,y:h,z:d}=root.scale;
    const color=root.children[0].material.color.getHex();
    if(name==='Bridge deck' && color===0xad7143 && d===8 && w<=4) {
      hasDeck=true;
      edges.box(x,y,z,w,h,d,0x482720);
      for(let i=0;i<32;i++) boards.top(x,y+h/2+.004,z-4+(i+.5)/4,w,.241,0xffffff,.76+random()*.32);
      for(const side of [-1,1]) {
        const edge=x+side*(w/2-.17);
        edges.top(edge,y+h/2+.008,z,.17,d,0x362527);
        edges.top(edge,y+h/2+.01,z,.08,d,0xffcd61);
      }
      // A continuous gold lane and low arrowheads lead into the safe path.
      if(Math.abs(x-layout.branches[0].x)<.01 && Math.abs(z+11)<.01) {
        for(const end of [false,true]) for(const a of [.4,.69,.95]) {
          const p=x*a,q=end?-19+a*4:-1-a*4;
          const point=(u,v)=>[p+u,.013,q+v];
          const sign=Math.sign(x)*(end?-1:1);
          for(const side of [-1,1]) {
            const edge=side*.38;
            const tip=[.24*sign,-.26], base=[edge,edge*sign];
            edges.face([point(...tip),point(...base),point(base[0]-.16*sign,base[1]+.17),point(tip[0]-.16*sign,tip[1]+.17)],0xfff5cf);
          }
        }
      }
    } else if(name==='Rail'||name==='Post') {
      edges.box(x,y,z,w,h,d,color);
      if(name==='Post') {
        edges.top(x,y+h/2+.01,z,w+.025,d+.025,0xffed92);
        for(const side of [-1,1]) {
          const a=x-w/2,b=x+w/2,t=y+h/2,f=z+side*(d/2+.004);
          edges.face([[a,t,f],[b,t,f],[b,t-.105,f],[a,t-.105,f]],0xffde81);
        }
      } else if(y>.5) edges.top(x,y+h/2+.003,z,w,d,0xffde8c);
    } else if(/^Stepping stone [123]$/.test(name)) {
      edges.box(x,y,z,w,h,d,0x193c51);
      edges.top(x,y+h/2+.004,z,w*.97,d*.96,color);
      edges.top(x,y+h/2+.008,z,w*.88,d*.83,0x18767a);
      edges.top(x,y+h/2+.012,z,w*.84,d*.77,color);
    } else if(name==='Finish banner') {
      finish.face([[x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z]],color);
    } else if(name==='Finish post') {
      finish.box(x,y,z,w,h,d,color);
      finish.face([[x-w*.3,y-h/2,z+d*.51],[x+w*.3,y-h/2,z+d*.51],
        [x+w*.3,y+h/2,z+d*.51],[x-w*.3,y+h/2,z+d*.51]],0xffed8e);
      finish.box(x,y+h/2,z,w*1.7,.25,d*1.7,0xffed8e);
    } else continue;
    root.visible=false;
    hidden.push(root);
  }
  if(hasDeck) {
    const surface=timber(true);
    boards.build(new T.MeshStandardMaterial({...surface,roughness:wet ? .32 : .76,color:wet?0xc5ced1:0xffffff}));
  }
  edges.build();
  finish.build(new T.MeshBasicMaterial({toneMapped:false,fog:false}));
}

// The stock palm has 11,306 triangles. Show its silhouette beyond the
// crossing on compact profiles. Never substitute a gameplay prop.
function distantPalms(group,scenery,tasks) {
  const pairs=[];
  for(const item of scenery.items) {
    if(item.assetId!=='palm-tree-v1' || tasks.some(o=>o.id==='agc-prop:'+item.id)) continue;
    const full=scenery.rootFor(item.id);
    if(!full?.visible) continue;
    const palm=batch(group,'Distant palm');
    palm.box(.06,.74,0,.13,1.48,.13,0x956340);
    for(let j=0;j<8;j++) {
      const a=j*Math.PI/4, h=j%2 ? .16 : 0;
      const point=(u,v,y)=>[u*Math.cos(a)-v*Math.sin(a),y+h,u*Math.sin(a)+v*Math.cos(a)];
      palm.face([[0,1.47,0],point(.52,.18,1.74),point(.98,0,1.28),point(.52,-.18,1.74)],j%2?0x29865a:0x126b53);
    }
    const far=palm.build();
    far.position.fromArray(item.position);
    far.scale.setScalar(item.scale);
    far.rotation.y=item.yaw;
    pairs.push({far,full});
  }
  return pairs;
}

export function coastalFork({layout,objects,scene,presentation,quality,scenery,tasks,camera}) {
  const group=new T.Group(), hidden=[];
  const night=presentation.lighting==='moonlight', weather=presentation.coastWeather;
  const rain=weather==='rain', sunset=presentation.coastTime==='sunset';
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const palms=quality.mobile ? distantPalms(group,scenery,tasks) : [];
  const water=channel(group,layout,quality.mobile,night);
  crossingDetails(group,layout,objects,rain||presentation.coastBoards==='wet',hidden);
  const background=scene.background, fog=scene.fog;
  const horizon=night?'#192f52':rain?'#9fb6bf':sunset?'#ffc597':'#95d7ed';
  scene.background=new T.Color(horizon);
  if (weather==='mist') scene.fog=new T.Fog(horizon,3,30);
  const shower=rain && coastalLife({weather,mobile:quality.mobile,low:quality.low,landing:0});
  if(shower) group.add(shower);
  // A raised check is still readable without distinguishing blue and green.
  const emblem=batch(group,'Checkpoint achieved');
  emblem.face([[0,.57,0],[.57,0,0],[0,-.57,0],[-.57,0,0]],0x0a3244);
  emblem.face([[0,.49,.01],[.49,0,.01],[0,-.49,.01],[-.49,0,.01]],0xffde74);
  emblem.face([[-.29,0,.02],[-.20,.09,.02],[.02,-.13,.02],[-.07,-.22,.02]],0x102b30);
  emblem.face([[-.07,-.22,.02],[-.16,-.13,.02],[.18,.21,.02],[.27,.12,.02]],0x102b30);
  const trail=batch(group,'Charged goal');
  for(const sign of [-1,1]) {
    const x=sign*.38;
    trail.face([[0,0,-.22],[x,0,.05],[x,0,.18],[0,0,-.09]],0xfff6a6);
    trail.top(x,0,0,.032,.96,0xffe681);
  }
  const beacon=trail.build(new T.MeshBasicMaterial({toneMapped:false,fog:false}));
  const goal=tasks.find(o=>o.type==='goal' && o.requireCheckpoints);
  if(goal) {
    beacon.position.fromArray(goal.position);
    beacon.position.y+=.066-goal.size[1]/2;
    beacon.scale.set(goal.size[0],1,goal.size[2]);
  }
  const check=emblem.build();
  check.scale.setScalar(.62);
  let elapsed=0;
  group.userData.update=(dt,player,session)=>{
    // Hysteresis avoids switching repeatedly while standing at the boundary.
    for(const {far,full} of palms) {
      far.visible=camera.position.distanceToSquared(far.position)>(far.visible?10:12)**2;
      full.visible=!far.visible;
    }
    beacon.visible=!!(goal && session?.enabled.get(goal.id) && !session.isGoalLocked(goal));
    const flag=session?.checkpoints.find(o=>o.id===session.checkpointId);
    check.visible=!!flag;
    if(flag) {
      check.position.fromArray(flag.position);
      check.position.x-=flag.size[0]/2+.18;
      check.position.y+=flag.size[1]/2+.52+Math.sin(elapsed*3)*.08;
    }
    if(!still) elapsed+=dt;
    water.offset.x=-elapsed*.12;
    if(shower) {
      shower.position.z=player.position.z;
      shower.userData.update(elapsed,null,still);
    }
  };
  group.userData.restore=()=>{
    for(const {full} of palms) full.visible=true;
    for(const root of hidden) root.visible=true;
    scene.background=background;
    scene.fog=fog;
  };
  return group;
}
