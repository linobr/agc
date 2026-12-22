import * as T from 'three';
import {climate} from './coastal-climate.js';
import {coastalHorizon} from './coastal-horizon.js';
import {coastalLife} from './coastal-life.js';
import {sequence,trailMaterial,graniteMaterial} from './coastal-materials.js';
import {maskHalos} from './coastal-lights.js';
import {tidalGround} from './tidal-ground.js';
import {tidalBridge} from './tidal-bridge.js';
import {tidalWater,seaLevel} from './tidal-water.js';
import {tidalEffects} from './tidal-effects.js';
import {boardLength,boardName} from './surface-rules.js';
import {beacon} from './brief-world.js';
import {auditTide} from './tidal-check.js';

// A generated pier has two small flat banks, with a gap exactly as long as
// the run of boards. Rock and grass never fill any part of this gap.
function banks(group,quality,end,far) {
  const lawn=trailMaterial({...quality,size:6,props:[],mobile:true});
  const rock=graniteMaterial({...quality,mobile:true});
  rock.vertexColors=false;
  rock.color.set(0x977f6f);
  const rng=sequence(314),stone=new T.IcosahedronGeometry(1,0);
  const shapes=new T.InstancedMesh(stone,new T.MeshStandardMaterial({flatShading:true}),quality.low?24:62);
  const piece=new T.Object3D(),c=new T.Color();
  for(const [z,w,d] of [[.5,6,5],...(far?[[end-3,7,6]]:[])]) {
    const turf=new T.Mesh(new T.PlaneGeometry(w,d).rotateX(-Math.PI/2),lawn);
    turf.position.z=z;
    if(z>0)turf.rotation.y=Math.PI;
    turf.receiveShadow=true;
    const rockFace=new T.Mesh(new T.BoxGeometry(w,1.68,d),rock);
    rockFace.position.set(0,-.85,z);
    group.add(turf,rockFace);
  }
  for(let i=0;i<shapes.count;i++) {
    const rear=far&&i%2, side=i%4<2?-1:1;
    const s=.21+rng()*.65;
    piece.position.set(((rear?3.5:3)+rng()*.51)*side,-.81-rng()*.52,(rear?end-3:.5)+(rng()-.5)*4.5);
    piece.scale.set(s,rng()*.56+.44,s);
    piece.rotation.set(rng()*.42,rng()*3,rng()*.58);
    piece.updateMatrix();
    shapes.setMatrixAt(i,piece.matrix);
    shapes.setColorAt(i,c.set([0x7a6964,0x514f57,0x493d38,0x94847a][i%4]));
  }
  group.add(shapes);
  return ()=>shapes.dispose();
}

function stockTower(item,end) {
  return item.kind==='custom' && !item.color && item.scale===1.4 && !item.yaw &&
    Math.hypot(item.position[0],item.position[1],item.position[2]-end+3)<.00001 &&
    item.parts?.length===beacon.length && beacon.every((p,i)=>Object.keys(p).every(k=>p[k]===item.parts[i][k]));
}

export function tidalScene({objects,scenery,goals,rule,quality,presentation,reduced,clean,history=[]}) {
  const island=rule.kind==='shrink', end=-2-boardLength*rule.count;
  const group=new T.Group(),sun=new T.Vector3(), hidden=new Set(), falls=new Map();
  const model=objects.find(o=>o.kind==='model');
  hidden.add(model.id);
  const tower=!island && scenery.find(o=>stockTower(o,end)&&goals.some(g=>g.id==='agc-prop:'+o.id));
  const far=objects.find(o=>o.name==='Far shore' && o.kind==='primitive' && o.bodyType==='static' &&
    o.root.children[0]?.material.color.getHex()===0x72b562 && Math.abs(o.root.quaternion.w)>.999999 &&
    o.root.scale.distanceTo(new T.Vector3(7,.32,6))<.00001 &&
    o.root.position.distanceTo(new T.Vector3(0,-.16,end-3))<.00001);
  if (far) hidden.add(far.id);
  const decor=presentation.coastDetail!=='sparse';
  const wind=presentation.coastWind==='west'?-1:presentation.coastWind==='calm'?0:presentation.coastWind==='east'?1:.42;
  const options={rule,objects,tower,quality,decor,glowEnabled:presentation.coastGlow!=='off',
    wet:presentation.coastBoards==='wet'||presentation.coastWeather==='rain',wind};
  const night=presentation.lighting==='moonlight';
  const atmosphere=climate({sun,night,weather:presentation.coastWeather,time:presentation.coastTime,
    shadowSize:quality.mobile?512:1024,size:14,landing:-end});
  const water=tidalWater({...options,sun,atmosphere});
  const world=island?tidalGround(options):tidalBridge(options);
  const boards=world.boards??new Map();
  const spans=new Map();
  if (!island) for(let i=0;i<rule.count;i++) {
    const plank=objects.find(o=>o.kind==='primitive' && o.name===boardName(i));
    if(plank) spans.set(plank.id,1<<i);
  }
  for(const id of boards.keys())hidden.add(id);
  const disposeBanks=island ? null : banks(group,quality,end,far);
  const life=coastalLife({weather:presentation.coastWeather,low:!decor||quality.low,mobile:true,landing:0});
  life.scale.x=wind<0?1:-1;
  const fx=tidalEffects({...options,group,reduced});
  group.name='Tidal coast';
  group.add(water.group,life,world.group,...atmosphere.lights);
  if(decor&&!quality.low) {
    const islands=coastalHorizon({mobile:true});
    // Atmospheric perspective: preserve the silhouette and push distant
    // slopes towards the cooler haze, leaving the near timber warm.
    for (const mesh of islands.children) {
      mesh.material.color.set(0x8295bc);
      mesh.material.emissive.set(0x223951);
      mesh.material.emissiveIntensity=night?.17:.68;
    }
    islands.scale.y=.75;
    islands.position.y=seaLevel;
    group.add(islands);
  }
  const halos=[],fixed=[],posts=[];
  world.group.traverse(o=>{
    if(o.userData.lightOffset) halos.push(o);
    if(o.isMesh && !o.material.transparent) {
      if(o.parent.name==='Guide lamp') posts.push(o);
      else if(o.parent.name==='Tidal lighthouse') fixed.push(o);
    }
  });
  const heights=new Map([...boards].map(([id,mesh])=>[id,mesh.position.y]));
  const afloat=objects.filter(o=>o.kind==='primitive'&&!boards.has(o.id)&&o.name.startsWith('Breakaway plank '));
  // Keep the light count constant when a plank drops out of view.
  // Otherwise a shader variant is compiled in the middle of the crossing.
  const pools=[];
  for(const board of boards.values()) {
    for(const lamp of [...board.children]) if(lamp.isPointLight) {
      pools.push({board,lamp,origin:lamp.position.clone()});
      group.add(lamp);
    }
  }
  let time=0,currentRun,currentRound,landed=0,jumps=0,won=false,celebration=0;
  function reset(round) {
    currentRound=round;
    won=false;
    celebration=0;
    time=jumps=landed=0;
    fx.reset();falls.clear();
    for(const [id,o] of boards) {
      o.position.y=heights.get(id);
      o.rotation.set(0,0,0);
      o.visible=true;
    }
    atmosphere.key.shadow.needsUpdate=true;
  }
  function update(dt,run,player,victory=false) {
    if(currentRun!==run||currentRound!==run?.round) {
      reset(run?.round);
      currentRun=run;
    }
    time+=reduced?0:dt;
    const light=atmosphere.update(time);
    if(presentation.coastTint==='warm') atmosphere.key.color.set(0xffb068);
    const {dark,amber}=light;
    if(island && run?.jumps>jumps) {
      jumps=run.jumps;
      fx.takeoff(jumps);
    }
    if(run?.landed>landed) {
      landed=run.landed;
      fx.land(player.position,victory);
    }
    if(victory&&!won) {
      won=true;
      if (!reduced) celebration=.8;
      if(!island)fx.land(player.position,true);
    }
    let broken=0;
    for(const id of run?.released || []) {
      broken|=spans.get(id)??0;
      const o=boards.get(id);
      if (!o || !o.visible)continue;
      if(!falls.has(id)) falls.set(id,{time,hit:false});
      const f=falls.get(id), age=time-f.time;
      // Tilt with a small initial separation; do not leave a level slab
      // supporting a player after its collision triangles have gone.
      o.rotation.x=-.28-1.8*age;
      o.rotation.z=Math.sin(o.position.z)*.43*age;
      o.position.y=heights.get(id)-.16-4.905*age*age;
      if(!f.hit && o.position.y-.43*Math.abs(Math.sin(o.rotation.x))<=seaLevel){
        f.hit=true;
        fx.splash(o.position.x,o.position.z,Math.round(o.position.z*100));
      }
      if (reduced||age>.72) o.visible=false;
    }
    celebration=Math.max(0,celebration-dt);
    if (island) world.update(time,jumps,light,Math.sin(Math.PI*celebration/.8));
    else {
      world.update(time,light);
      for(const {board,lamp,origin} of pools) {
        lamp.position.copy(origin).applyQuaternion(board.quaternion).add(board.position);
        if (!board.visible || lamp.position.y<seaLevel) lamp.intensity=0;
      }
    }
    life.userData.update(wind===0?0:time,light,reduced);
    water.update(time,{dark,amber},jumps,broken);
    fx.update(dt,player,jumps,sun);
  }
  function dispose() {
    fx.dispose();
    disposeBanks?.();
    atmosphere.key.shadow.dispose();
    water.dispose();
    clean(group);
  }
  update(0);
  try {auditTide({group,rule,boards,quality},history);}
  catch(error){dispose();throw error;}
  return {group,hidden,tower,quality,boards,update,dispose,
    get settling(){return celebration>0;},
    render({renderer,scene,camera,mute,run,player,roots}) {
      const fog=scene.fog,shadow=renderer.shadowMap.enabled;
      const visible=[];
      for(const o of mute) if(o?.visible){o.visible=false;visible.push(o);}
      for(const {id,root} of afloat) if(root.visible&&run?.released.has(id)) {root.visible=false;visible.push(root);}
      scene.add(group);
      scene.fog=atmosphere.fog;
      renderer.shadowMap.enabled=!quality.low && !island;
      try {
        if(halos.length) {
          group.updateMatrixWorld(true);
          const blocks=[...fixed,...posts.filter(m=>m.parent.parent.visible)];
          for(const root of [player,...roots]) if(root?.visible) {
            root.updateWorldMatrix(true,true);
            root.traverseVisible(o=>{if(o.isMesh&&!o.material.transparent)blocks.push(o);});
          }
          maskHalos(halos,camera,blocks);
        }
        renderer.render(scene,camera);
      } finally {
        renderer.shadowMap.enabled=shadow;
        scene.fog=fog;
        scene.remove(group);
        visible.forEach(o=>o.visible=true);
      }
    }};
}
