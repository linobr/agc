import { pickupPositions, surfaceFrom, surfaceName, boardName, boardLength } from './surface-rules.js';
import { crossingFrom, itineraries } from './route-layout.js';
import { MathUtils, Vector3 } from 'three';
import { DEFAULT_CLEANUP, DEFAULT_PRESENTATION, validatePresentation, coastSettings } from './scan-cleanup.js';
import { DEFAULT_WALK, projectVersion, scanMetadata, parseProject } from './project.js';
import { straightReturn } from './starter-game.js';
import { nextDirection } from './route-guidance.js';
import { GameSession } from './gameplay.js';
import { constrainGates } from './gate.js';
import { WalkPlayer } from './walk.js';
import { terrainFile } from './brief-terrain.js';
import { sceneryHitsScenery, sceneryHitsObject } from './scenery-clearance.js';

const stoneDepth=1.9;
const deckFinish={wood:'#ad7143',stone:'#858c98',metal:'#697d8b'};
export function requestedFinish(text) {
  const kinds={stone:'stone|stein(?:ern\\w*)?|granite?|granit',metal:'metal(?:lic)?|iron|steel|eisen|stahl',wood:'wood(?:en)?|timber|holz|hölzern\\w*'};
  const bridge='(?:bridge|brücke|bruecke)';
  for (const [name,material] of Object.entries(kinds)) {
    const match=text.match(new RegExp('\\b(?:(?:'+material+')\\s*'+bridge+'|'+bridge+'(?: deck)?(?: (?:out of|made of|of|to|in|aus|aus dem|in|aus der))? (?:'+material+'))\\b','i'));
    if(match && !/\b(?:not|no|without|keine?|nicht|ohne)\s*$/i.test(text.slice(0,match.index))) return name;
  }
}
const id = MathUtils.generateUUID;
const pose = (position=[0,0,0],scale=[1,1,1]) => ({position,scale,quaternion:[0,0,0,1]});
const stamp = (label,type,position,size,extra={}) => ({
  id:id(),name:label,type,position,size,enabled:true,rules:[],...extra,
});
export function lightForBrief(base, {mood,weather}) {
  const day = { ...base };
  if (weather) Object.assign(day, coastSettings(weather));
  if (mood) {
    day.lighting = mood==='night'?'moonlight':'studio';
    day.background = mood==='night'?'dark':'light';
    day.coastTime = ['sunset','cycle'].includes(mood)?mood:'fixed';
  }
  return validatePresentation(day);
}

export const beacon = [
  ['cylinder',.75,1.5,1.2,'#eee9d8'],['cylinder',1.75,.5,1.2,'#c74731'],
  ['cylinder',2.25,.5,1.2,'#eee9d8'],['cylinder',2.57,.14,1.5,'#344357'],
  ['cylinder',2.88,.5,.86,'#ffca53'],['cone',3.38,.5,1.35,'#b73921'],
].map(([shape,y,height,width,color])=>({shape,x:0,y,z:0,width,height,depth:width,color}));
export function replaceMissingAsset(item) {
  const tower = item.assetId==='lighthouse-small-v1';
  delete item.assetId;
  item.kind = tower?'custom':'tree';
  item.parts = tower?structuredClone(beacon):[];
}

// Retain authored objects, IDs and transforms. Use the generated definitions
// only for additions and find free positions around the existing items.
function editIsland(previous,rule,source,generated) {
  const project=structuredClone(previous);
  const model=project.objects.find(o=>o.kind==='model');
  if(surfaceFrom(model?.source.fileName)?.kind!=='shrink')
    throw Error('Open the shrinking island again.');
  model.source=source;
  const added=generated.filter(o=>o.type==='collectible');
  project.gameplay=project.gameplay.filter(item=>{
    if(item.type!=='collectible') return true;
    const index=added.findIndex(o=>o.shape===item.shape && !!o.optional===!!item.optional);
    if(index===-1) return false;
    added.splice(index,1);
    return true;
  });
  const spots=pickupPositions(rule,true);
  for(const item of added) {
    const slot=spots.find(([x,z])=>!project.gameplay.some(o=>o.type==='collectible' &&
      Math.max(Math.abs(x-o.position[0]),Math.abs(z-o.position[2]))<1.2));
    if(!slot) throw Error('No separate island position. Move the pickups apart or reduce the area loss.');
    item.position=[slot[0],item.position[1],slot[1]];
    project.gameplay.push(item);
  }
  const goal=project.gameplay.find(o=>o.type==='goal');
  if(goal) goal.requireAll=generated[0].requireAll;
  project.version=projectVersion(project.gameplay,project.route,project.presentation,project.timeLimit,project.scenery,project.objects);
  return project;
}

export async function buildWorld(plan,previous) {
  const {world,bridge,gate,collectibles,checkpoints,seconds,language,fork,bonus=[],approach=[]} = plan;
  const de = language==='de', length = bridge && !fork ? 22 : 34;
  let surface=plan.surface?.candidate;
  if(surface?.choice?.fixed) {
    const prior=surfaceFrom(previous?.objects.find(o=>o.kind==='model')?.source.fileName);
    if(prior?.members && !prior.members.every(key=>previous.gameplay.some(o=>o.id===key && o.type==='collectible' && !o.optional && !o.shape)))
      throw Error('Restore the original A, B and C before revising their roles.');
    const ids=prior?.members ?? previous?.gameplay.filter(o=>o.type==='collectible' && !o.optional && !o.shape && !o.scanCopy).map(o=>o.id) ?? [];
    surface={...surface,members:Array.from({length:3},(_,i)=>ids[i]??id())};
  }
  if (plan.surface && !surface) throw Error(plan.questions[0] || 'Open · Specify the floor rule.');
  const file = terrainFile(surface ? surfaceName(surface) : fork ? 'agc-v3-'+world+'-'+fork.side+'.glb' : 'agc-v2-'+world+'-'+length+'.glb');
  const bytes = await file.arrayBuffer(), source = await scanMetadata(file,bytes);
  const title = {island:'Sunspire Isles',forest:'Fernwood Trail',mountain:'Glacier Pass',desert:'Amber Canyon'}[world];
  const objects=[{id:id(),kind:'model',name:title,source,transform:pose(),initial:pose(),
    cleanup:structuredClone(DEFAULT_CLEANUP),bodyType:'static',collider:'box'}];
  function block(name,position,scale,color) {
    const transform=pose(position,scale);
    objects.push({id:id(),kind:'primitive',name,transform,initial:structuredClone(transform),color,bodyType:'static',collider:'box'});
  }
  const scenery=[], gameplay=[], spawn=[0,.04,0], finish=fork?fork.finish:bridge?-36:-31;
  const editor={...(plan.firstPerson&&{firstPerson:true}),selectedId:null,tool:'select',collidersVisible:false,
    camera:{position:[12,18,10],target:[0,0,finish*.44],near:.02,far:260}};
  const names = {light:de?'Licht':'Light',chest:de?'Schatztruhe':'Chest',gem:de?'Kristall':'Crystal',star:de?'Stern':'Star',coin:de?'Münze':'Coin'};
  const appearance=kind=>kind==='gem'?{}:{shape:kind==='light'?'star':kind};
  const pickup=(shape,x,z,label=names[shape])=>stamp(label,'collectible',[x,.76,z],[.54,.54,.54],
    appearance(shape));
  if (surface) {
    const island=surface.kind==='shrink';
    const end=-2-boardLength*surface.count;
    objects[0].name=island?'Tidebreak':'Last Crossing';
    editor.camera={...editor.camera,position:island?[0,17,8]:[11,17,10],target:[0,island?0:1.7,island?0:end*.5]};
    if (!island) {
      for (let i=0;i<surface.count;i++)
        block(boardName(i),[0,-.1,-2-boardLength*(i+.5)],[2.4,.2,boardLength],i%2?'#b56d37':'#df9a4f');
      block('Far shore',[0,-.16,end-3],[7,.32,6],'#72b562');
    }
    const goal=stamp(island?(de?'Sichere Landung':'Safe landing'):plan.lighthouse?(de?'Leuchtturm':'Lighthouse'):'Finish',
      'goal',[0,.8,island?0:end-3],island?[12,1.6,12]:[2.6,1.6,2.6],{requireAll:!!surface.pickups?.some(o=>!o.optional)});
    if (plan.lighthouse) {
      const tower={id:id(),kind:'custom',parts:structuredClone(beacon),position:[0,0,end-3],scale:1.4,yaw:0,color:null};
      scenery.push(tower);
      goal.id='agc-prop:'+tower.id;
    }
    gameplay.push(goal);
    if (island && surface.pickups) {
      const positions=pickupPositions(surface);
      const seen={};
      for (const [i,{shape,optional}] of surface.pickups.entries()) {
        const [x,z]=positions[i];
        const name=(optional?'Bonus · ':'')+names[shape];
        const number=seen[name]=(seen[name] || 0)+1;
        const repeated=surface.pickups.some((o,j)=>j!==i && o.shape===shape && o.optional===optional);
        const item=pickup(shape,x,z,repeated?name+' '+number:name);
        if(surface.choice?.fixed && shape==='gem' && !optional) {
          item.id=surface.members[number-1];
          item.name=name+' '+'ABC'[number-1];
        }
        if(optional) item.optional=true;
        gameplay.push(item);
      }
    }
    if(plan.surface.revision) {
      const revised=editIsland(previous,surface,source,gameplay);
      return {project:parseProject(JSON.stringify(revised)),file,bytes};
    }
    const presentation=lightForBrief({...DEFAULT_PRESENTATION,coastStyle:'tidal',...plan.coast},plan);
    const project={format:'agc-project',version:projectVersion(gameplay,null,presentation,0,scenery,objects),
      editor,objects,gameplay,presentation,walk:{...DEFAULT_WALK,spawnMode:'manual',spawn},
      ...(scenery.length&&{scenery})};
    return {project:parseProject(JSON.stringify(project)),file,bytes};
  }
  if (bridge) {
    const center=fork?.branches[0].x ?? 0, start=fork?.entry ?? -22;
    if (fork) {
      const x=fork.branches[1].x;
      for(const [i,z] of [-7.95,-11,-14.05].entries())
        block('Stepping stone '+(i+1),[x,-.24,z],[2.25,.48,stoneDepth],i===1?'#36afaa':'#50c8be');
      editor.camera.position=[8,18,8];
      editor.camera.target=[0,0,-12];
    } else {
      block('Island meadow',[0,-.09,-36],[12,.18,12],'#73a247');
      editor.bridgePath=[spawn,[0,.04,finish]];
    }
    block('Bridge deck',[center,-.1,start-4],[2,.2,8],deckFinish[plan.finish||'wood']);
    for (const s of [-1,1]) {
      for (const y of [.301,.721]) block('Rail',[center+s*.92,y,start-4],[.09,.105,7.8],'#985a32');
      for (let i=0;i<5;i++) block('Post',[center+s*.92,.391,start-.1-i*1.95],[.14,.88,.14],'#844927');
    }
    if (gate) gameplay.push(fork
      ? stamp(de?'Ausgang':'Exit gate','trigger',[0,1.4,-28],[3.7,2.8,.32],{gate:true,checkpointGate:!!checkpoints})
      : stamp(de?'Kristalltor':'Bridge gate','trigger',[0,1.4,-29.72],[2,2.8,.32],{gate:true}));
  }
  const slots=collectibles+checkpoints-bonus.length-approach.length;
  const begin=fork?-fork.merge:2, end=fork?27:bridge?20:28;
  const trip=plan.returnDock ? straightReturn(new Vector3(...spawn),collectibles) : null;
  // Interleave flags and pickups. Leave room to settle before the first
  // checkpoint and reserve the entire bridge for the lock, never its key.
  let flags=0, items=0;
  const amounts={};
  for (const [index,slot] of bonus.entries()) {
    const shape=plan.shapes[slot];
    gameplay.push(stamp('Bonus · '+names[shape],'collectible',[fork.bonusX,.76,-5+index*1.25],[.54,.54,.54],
      {optional:true,...appearance(shape)}));
  }
  function requiredPickup(shape,z) {
    items++;
    amounts[shape]=(amounts[shape]||0)+1;
    const x=plan.beside?.includes(shape) && z<fork.merge ? 1.8 : 0;
    const name=names[shape]+' '+amounts[shape];
    gameplay.push(trip ? {...trip.definitions[items-1],name,...appearance(shape)} : pickup(shape,x,z,name));
  }
  for(const [i,slot] of approach.entries()) requiredPickup(plan.shapes[slot],fork.split*(i+1)/approach.length);
  const required=plan.shapes.filter((_,i)=>!bonus.includes(i) && !approach.includes(i));
  for (let i=1;i<=slots;i++) {
    const z=-(begin+(end-begin)*i/(slots+1));
    if (Math.round(i*checkpoints/slots)>flags) {
      gameplay.push(stamp((de?'Kontrollpunkt ':'Checkpoint ')+plan.order[flags++],'checkpoint',[0,.8,z],[1.5,1.6,.55]));
    } else {
      requiredPickup(required.shift(),z);
    }
  }
  const jumps=[];
  for (let i=1;i<=plan.jumps;i++) {
    const at = fork ? 18+8*i/(plan.jumps+1) : end*i/(plan.jumps+1);
    const z = [0,1,-1,2,-2,3,-3].map(d=>-(at+d)).find(z=> z<=(fork?-19:-2) && z>=-end-1 &&
      jumps.every(j=>Math.abs(j-z)>3) && gameplay.every(o=>Math.abs(o.position[2]-z)>(o.type==='checkpoint'?1.65:.5)));
    if (z!==undefined) {
      jumps.push(z);
      block('Hurdle',[0,.23,z],[3.4,.46,.18],'#d75927');
    }
  }
  if (jumps.length<plan.jumps) plan.approximated.push(de?'Weniger Hürden für sichere Landungen.':'Fewer hurdles to allow safe landings.');
  for(let i=0;i<plan.obstacles;i++)
    block('Barricade',[(i%2?-1:1)*1.4,.6,-(fork?18:0)-(i+1)*(fork?7:end)/(plan.obstacles+1)],[1.55,1.2,.5],'#ba502e');
  for(let i=0;i<plan.enemies;i++)
    gameplay.push(stamp('Patrol '+(i+1),'enemy',[(i%2?-1:1)*1.97,.6,-(fork?18:0)-(i+1)*(fork?7:end)/(plan.enemies+1)],
      [.7,1.2,.7],{behavior:'patrol',speed:.85,radius:1.12,axis:'x'}));

  const goal=trip?.definitions.at(-1) ?? stamp(plan.lighthouse?(de?'Leuchtturm':'Lighthouse'):(de?'Ziel':'Finish'),'goal',
    [0,.8,finish],[2.6,1.6,2.6],{requireAll:!!items,...(flags && {requireCheckpoints:true})});
  gameplay.push(goal);
  if (trip) {
    goal.name=de?'Zurück zum Steg':'Return to the dock';
    editor.camera.position=[7,10,9];
    editor.camera.target=[0,0,trip.route[collectibles][2]*.4];
    // Start and finish at the foot of the pier, on the continuous island floor.
    for(let i=0;i<8;i++)
      block('Pier plank',[0,-.09,.85+i*.62],[3.2,.2,.62],i%2?'#b67b4c':'#a1683d');
    for(const side of [-1,1]) for(const z of [1,4.8])
      block('Pier post',[side*1.5,.1,z],[.22,1.4,.22],'#67422e');
  } else if (plan.lighthouse) {
    const tower={id:id(),kind:'asset',assetId:'lighthouse-small-v1',position:[0,0,finish],scale:1.45,yaw:0,color:null,parts:[]};
    scenery.push(tower);
    goal.id='agc-prop:'+tower.id;
  } else {
    for(const s of [-1,1]) block('Finish post',[s*1.48,1.65,finish],[.14,3.3,.14],'#15654c');
    for(let i=0;i<10;i++) for(let j=0;j<2;j++)
      block('Finish banner',[(i-4.5)*.31,2.84+j*.31,finish],[.31,.31,.1],(i+j)%2?'#fff9f0':'#173147');
  }

  const spots=[];
  // Spread even a small set of trees along the whole route, alternating
  // sides and staggering pairs to keep flags and jumps legible.
  for(let i=0;i<28;i++) {
    const s=i%2?1:-1, row=(i*9+Math.floor(i/14))%14;
    spots.push([s*(3.2+((i*29+s+7)%5)*.23),0,1.5-row*(length-1)/13+(s===1?-.4:0)]);
  }
  if (fork) {
    spots.length=0;
    for(const z of [1.4,-23,-1,-20,-25,-17,-4,-22,-19,-24,-2.5]) {
      for(const side of [-1,1]) {
        if (z===-4 && side===Math.sign(fork.branches[0].x)) continue;
        spots.push([side*(z===-17?4.85:3.6+((z+26)%3)*.34),0,z]);
      }
    }
  } else if (bridge) spots.unshift([-3.7,0,-8],[3.4,0,-38],[3.25,0,-13],[-3.6,0,-33]);
  for (const [kind,n] of [['asset',plan.palms],['tree',plan.trees],['rock',plan.rocks]]) {
    for (let i=0;i<n;i++) {
      const item={id:id(),kind,...(kind==='asset'&&{assetId:'palm-tree-v1'}),
        yaw:(i*1.91)%6.28,scale:.86+i%3*.09,color:null,parts:[]};
      const spot=spots.findIndex(p=>{
        item.position=p;
        return scenery.every(o=>!sceneryHitsScenery(item,o)) && gameplay.every(o=>!sceneryHitsObject(item,o));
      });
      if (spot<0) { plan.open.push((n-i)+' × '+(kind==='asset'?'palm':kind)+' · '+(de?'kein freier Platz':'no clear space')); break; }
      spots.splice(spot,1);
      scenery.push(item);
    }
  }
  const presentation=lightForBrief(DEFAULT_PRESENTATION,plan);
  const shore=fork && world==='island';
  if (shore && plan.mood==='cycle') plan.open.push(de?'Kein Tageswechsel an der Gabelung.':'No day cycle at the fork.');
  if ((!bridge || fork && !shore) && (plan.weather!=='clear'||plan.mood==='cycle'))
    plan.open.push(de?'Wetter und Tageswechsel nur an Küstenbrücken.':'Weather and day cycles require a coastal crossing.');
  const project={format:'agc-project',version:projectVersion(gameplay,trip?.route,presentation,seconds,scenery,objects),
    ...(trip && {route:trip.route}),
    editor,objects,gameplay,presentation,walk:{...DEFAULT_WALK,spawnMode:'manual',spawn},
    ...(scenery.length&&{scenery}),...(seconds&&{timeLimit:seconds})};
  return {project:parseProject(JSON.stringify(project)),file,bytes};
}

// Check the staged geometry with the actual capsule, collision response,
// ordered triggers, enemy movement and a deterministic game clock.
export function rehearse(walk,project) {
  const layout=crossingFrom(project.objects.find(o=>o.kind==='model')?.source.fileName);
  if(layout) return Math.max(...proveCrossing(walk,project,layout).map(r=>r.seconds));
  const spawn = new Vector3(...project.walk.spawn);
  const valid = walk.validateSpawn(spawn);
  if(!valid.valid) throw Error(valid.reason);
  walk.spawn=spawn;
  walk.activeRegion=walk.regions.find(r=>r.id===valid.regionId);
  let ticks=0;
  const game=new GameSession(project.gameplay,()=>ticks*1000/120);
  const player=new WalkPlayer(walk,project.gameplay);
  const before=new Vector3();
  const hurdles=project.objects.filter(o=>o.name==='Hurdle' && Math.abs(o.transform.position[0])<o.transform.scale[0]/2+.3).map(o=>o.transform.position[2]);
  for(;ticks<2150 && !game.won;ticks++){
    before.copy(player.position);
    const jump=hurdles.some(z=>before.z-z>1 && before.z-z<=1.26);
    const direction=project.route && nextDirection(project.route,game,before);
    player.step(1/120,direction?.x ?? 0,direction?.z ?? -1,jump);
    if (player.respawnVersion!==1 || (project.timeLimit && ticks/120>=project.timeLimit)) break;
    if(game.gates.length) constrainGates(game,player,before);
    if(game.tick(player.position,1/120,walk,player.grounded)==='caught') break;
  }
  if(!game.won || !player.grounded || game.collected.size!==game.total ||
      game.visited.size!==project.gameplay.filter(o=>o.type==='checkpoint').length)
    throw Error('Could not finish the route. Your previous world is unchanged.');
  return ticks/120;
}

// Keep the centre stone anchored. The gap is measured between facing
// edges, not centres. Only the two outer transforms enter the undo record.
function spaceStones(project, parts, request) {
  const {de,cm,delta}=request;
  const layout=crossingFrom(project.objects.find(o=>o.kind==='model')?.source.fileName);
  const stones=parts.filter(o=>/^Stepping stone [123]$/.test(o.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if (!layout || stones.length!==3 || stones.some(({name,transform:t},i)=>
    name!=='Stepping stone '+(i+1) || t.quaternion.slice(0,3).some(v=>Math.abs(v)>.001) ||
    Math.abs(t.position[0]-layout.branches[1].x)>.001 || Math.abs(t.scale[2]-stoneDepth)>.001))
    throw Error(de?'Dafür braucht es die drei ausgerichteten Trittsteine einer Weggabelung.':'This needs three aligned stepping stones at a fork.');
  const [first,middle,last]=stones.map(o=>o.transform.position[2]);
  const old=Math.round(((first-last)/2-stoneDepth)*100);
  if (old<=0 || Math.abs((first+last)/2-middle)>.001)
    throw Error(de?'Die Trittsteine sind ungleich verteilt. Prüfe ihre Positionen.':'Check the uneven positions of the stepping stones.');
  const requested=cm===undefined ? old+(delta ?? (old<115 ? 15 : -15)) : cm;
  const next=Math.round(requested);
  // Keep both banks within a short step. The controller still has to
  // complete both routes in checkDeck before preview and again on apply.
  if (!Number.isFinite(requested) || Math.abs(requested-next)>1e-6 || next<100 || next>140)
    throw Error(de?'Wähle für diese Trittsteine 1,00 bis 1,40 m Abstand, z. B. 1,20 m. Dein Spiel bleibt unverändert.':
      'Choose a stepping stone gap of 1.00 to 1.40 m, e.g. 1.20 m. Your game is unchanged.');
  if (next===old) throw Error(de?'Die Trittsteine haben bereits diesen Abstand.':'The stepping stones already have this gap.');
  const objects=structuredClone([stones[0],stones[2]]);
  objects[0].transform.position[2]=middle+stoneDepth+next/100;
  objects[1].transform.position[2]=middle-stoneDepth-next/100;
  const format=x=>(x/100).toFixed(2).replace('.',de?',':'.');
  return {objects,summary:(de?'Trittsteine · Abstand zwischen den Kanten ':'Stepping stones · Clear gap ')+format(old)+' → '+format(next)+' m'};
}

// Keep authored objects in place. Only touch matching rail pieces on this
// deck, and resize the corresponding lock rather than adding a new gate.
export function bridgeRevision(project, changes) {
  if (changes.visual) {
    const dynamic=surfaceFrom(project.objects.find(o=>o.kind==='model')?.source?.fileName);
    const supported=dynamic || project.editor?.bridgePath;
    const patch={...changes.visual};
    if(!dynamic) delete patch.coastStyle;
    if (dynamic && !project.presentation.coastStyle && !patch.coastStyle &&
        (patch.coastDetail || patch.coastGlow || patch.coastWind))
      throw Error('Open · Preview “coastal details” first to style a classic project.');
    if(!supported && !patch.coastTint && !patch.lighting)
      throw Error('Open · This scene has no coastal material to change.');
    const labels=[patch.coastTint && 'Warmer light',patch.coastDetail && (patch.coastDetail==='sparse'?'Less decoration':'Full decoration'),
      patch.coastGlow && 'Glow '+patch.coastGlow,patch.coastWind && 'Wind '+patch.coastWind,
      patch.lighting==='moonlight'?'Moonlight · bright rim':patch.lighting==='studio'?'Daylight':''].filter(Boolean);
    return {presentation:validatePresentation({...project.presentation,...patch}),
      summary:(labels.join(' · ')||'Coastal details')+'. Geometry and game rules kept.'};
  }
  const out={presentation:lightForBrief(project.presentation,changes)};
  const parts=project.objects.filter(o=>o.kind==='primitive' && o.bodyType==='static');
  const decks=parts.filter(o=>o.name==='Bridge deck');
  let summary=[];
  if(changes.mood) summary.push(changes.mood);
  if(changes.weather) {
    const tidal=project.presentation.coastStyle==='tidal' &&
      surfaceFrom(project.objects.find(o=>o.kind==='model')?.source?.fileName);
    const supported=tidal || project.editor?.bridgePath || project.objects.some(o=>o.source?.fileName?.startsWith('agc-v3-island-'));
    const visible=supported && !['neutral','original'].includes(project.presentation.lighting);
    if (changes.rainEdit) {
      const wet=changes.weather==='afterRain';
      const wood=tidal?.kind==='boards' || decks.some(o=>o.color==='#ad7143');
      summary.push('Rain off',wood ? (wet?'Wet wooden planks':'Dry planks') : 'Wet finish requires a wooden deck');
      if (!wood && wet) out.partial=true;
    } else summary.push(changes.weather);
    if (changes.rainEdit && !visible) {
      out.partial=true;
      summary.push('Weather is visible on coastal bridges in Studio or Moonlight during play.');
    }
  }
  if(changes.seconds!==undefined || changes.replace) {
    if(!project.gameplay.some(o=>o.type==='goal')) throw Error('Create a mission with a finish first.');
    if(changes.seconds!==undefined) {
      if(changes.seconds && (changes.seconds<10 || changes.seconds>600)) throw Error('Choose a time between 10 and 600 seconds.');
      out.timeLimit=changes.seconds;
      summary.push(changes.seconds?changes.seconds+' s':'No timer');
    }
    if(changes.replace) {
      const eligible=project.gameplay.filter(o=>o.type==='collectible' && !o.scanCopy &&
        (changes.from==='all'||(o.shape||'gem')===changes.from));
      for(const [i,item] of eligible.entries()) {
        if(changes.replace==='gem') delete item.shape;
        else item.shape=changes.replace;
        item.name={coin:'Coin',gem:'Crystal',star:'Star'}[changes.replace]+' '+(i+1);
      }
      summary.push(eligible.length?eligible.length+' × '+changes.replace:'No matching pickups');
      if(!eligible.length) out.partial=true;
    }
    out.definitions=project.gameplay;
    out.route=project.route;
  }
  if(changes.stoneGap) {
    const {objects,summary:label}=spaceStones(project,parts,changes.stoneGap);
    out.resizeDeck={objects};
    summary.push(label);
  }
  if(changes.width || changes.finish) {
    if(decks.length!==1) {
      if (!summary.length) throw Error('Select a single built bridge to resize. Decorative bridges have no deck.');
      return {...out,partial:true,summary:summary.join(' · ')+' · No single built bridge to resize.'};
    }
    const deck=decks[0], {scale,position,quaternion}=deck.transform;
    if(quaternion.slice(0,3).some(n=>Math.abs(n)>.001)) throw Error('This bridge has been rotated. Adjust its width in Transform.');
    const axis=scale[0]<scale[2]?0:2, along=2-axis, old=scale[axis];
    const next=!changes.width?old:(changes.width==='wider'?[1.18,2,3,4]:[4,3,2,1.18]).find(w=>changes.width==='wider'?w>old:w<old);
    if(!next) throw Error('Bridge width must stay between 1.18 and 4 metres.');
    const beside=p=>Math.abs(p[along]-position[along])<=scale[along]/2+.01;
    const rails=parts.filter(o=>{
      const p=o.transform.position;
      return (o.name==='Post'||o.name==='Rail') && beside(p) && Math.abs(p[1]-position[1])<1 &&
        Math.abs(Math.abs(p[axis]-position[axis])-(old/2-.08))<.001;
    });
    const objects=structuredClone([deck,...rails]);
    objects[0].transform.scale[axis]=next;
    if(changes.finish) {
      objects[0].color=deckFinish[changes.finish];
      summary.push(changes.finish+' finish');
    }
    for (const {transform:t} of objects.slice(1)) t.position[axis]=position[axis]+Math.sign(t.position[axis]-position[axis])*(next/2-.08);
    out.resizeDeck={objects:[...(out.resizeDeck?.objects||[]),...objects]};
    const gates=project.gameplay.filter(o=>o.gate && axis===0 && beside(o.position) &&
      Math.abs(o.position[0]-position[0])<.01 && Math.abs(o.size[0]-old)<.01);
    if(gates.length && next!==old) {
      out.definitions=project.gameplay;
      for(const gate of gates) gate.size[0]=next;
      out.route=project.route;
    }
    if(next!==old) summary.push('Bridge '+old+' → '+next+' m');
  }
  return {...out,summary:summary.join(' · ')};
}

// Replay both approaches from fresh sessions. Use normal speed, not sprint,
// teleportation, or a path that treats the gap as a solid floor.
export function proveCrossing(walk, project, layout) {
  const spawn = new Vector3(...project.walk.spawn);
  const start = walk.validateSpawn(spawn);
  if (!start.valid) throw Error(start.reason);
  const data = {...walk, spawn, activeRegion:walk.regions.find(r=>r.id===start.regionId)};
  const results=[];
  const tasks=project.gameplay;
  const finish=tasks.find(o=>o.type==='goal' && o.enabled);
  const locked=tasks.find(o=>o.enabled && o.checkpointGate);
  if (locked && !tasks.some(o=>o.enabled && o.type==='checkpoint')) {
    const target=tasks.find(o=>o.type==='checkpoint') || locked;
    throw Object.assign(Error(locked.name+' needs an active checkpoint. Enable one or change the gate.'),{target:target.id});
  }
  const mandatory=tasks.filter(o=>o.type==='collectible' && !o.optional);
  if (finish?.requireAll && !mandatory.length)
    throw Object.assign(Error('Restore the required pickup or change the finish.'),{target:finish.id});
  if (mandatory.length && !finish?.requireAll)
    throw Object.assign(Error('Set the finish to require every mandatory pickup.'),{target:finish?.id});
  // A side trip after the merge must be reachable from either crossing.
  const detours=mandatory.filter(o=>o.position[2]<layout.merge && Math.abs(o.position[0])>.55)
    .sort((a,b)=>b.position[2]-a.position[2])
    .flatMap(({position:[x,,z]})=>[[0,z],[x,z],[0,z]]);
  const bonus=tasks.filter(o=>o.optional && o.enabled);
  const hurdles=project.objects.filter(o=>o.name==='Hurdle' && Math.abs(o.transform.position[0])<o.transform.scale[0]/2+.3)
    .map(o=>o.transform.position[2]+1.26);
  const routes=itineraries(layout);
  for (const {points} of routes) points.splice(-1,0,...detours);
  if (bonus.length) {
    const stops=bonus.map(o=>[o.position[0],o.position[2]]);
    routes.push({kind:'bonus',jumps:[],points:[[0,layout.split],...stops]});
  }
  for (const {kind,points,jumps} of routes) {
    let ticks=0, step=0, idle=0, launches=0;
    const session=new GameSession(tasks,()=>ticks*1000/120);
    const player=new WalkPlayer(data,tasks, o=>session.enabled.get(o.id));
    const before=new Vector3();
    const p=player.position;
    const takeoffs=[...jumps,...hurdles];
    const fail=(msg,target)=>{ throw Object.assign(Error(msg),{target,branch:kind}); };
    for(;ticks<2800 && step<points.length && !session.won;ticks++) {
      const [x,z]=points[step];
      const dx=x-p.x,dz=z-p.z, d=Math.hypot(dx,dz);
      if(d<.025) {step++;continue;}
      before.copy(p);
      const jump=dz<0 && player.grounded && takeoffs.some(at=>p.z<=at && p.z>at-.15);
      if(jump) launches++;
      player.step(1/120,dx/d,dz/d,jump);
      constrainGates(session,player,before);
      if(player.respawnVersion!==1 || p.y<spawn.y-2) break;
      if(session.tick(p,1/120,data,player.grounded)==='caught') break;
      idle=p.distanceToSquared(before)<1e-9?idle+1:0;
      if(idle>15) break;
    }
    if(kind==='bonus') {
      const missed=bonus.find(o=>!session.collected.has(o.id));
      if(missed) fail('Check access to '+missed.name+'.',missed.id);
      continue;
    }
    const seconds=ticks/120;
    const label=kind==='bridge'?'Bridge':'Stepping stones';
    if(project.timeLimit && seconds>=project.timeLimit)
      fail(label+' needs more time. Increase the timer.');
    if(p.z>layout.merge+.1 || step<3 || (kind==='stones' && launches<jumps.length)) {
      const part=kind==='bridge'?'Bridge deck':'Stepping stone '+(p.z>-9?1:p.z>-12?2:3);
      fail(label+' blocked. Check '+part+' and nearby obstacles.',project.objects.find(o=>o.name===part)?.id);
    }
    const missed=tasks.find(o=>o.enabled && (o.type==='checkpoint' && !session.visited.has(o.id) ||
      o.type==='collectible' && !o.optional && !session.collected.has(o.id)));
    if(missed) fail(label+' cannot reach '+missed.name+'. Check its position and order.',missed.id);
    if(!finish || !session.won || session.finishedBy!==finish.id || !player.grounded || !session.hasRequiredItems)
      fail(label+' cannot reach the finish. Check the exit and goal.',finish?.id);
    results.push({kind,seconds,launches,goal:session.finishedBy,flags:[...session.visited],items:[...session.collected]});
  }
  return results;
}
