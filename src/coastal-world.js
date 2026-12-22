import * as T from 'three';
import { scenerySize } from './scenery-clearance.js';
import { climate, detailLevel } from './coastal-climate.js';
import { coastalAir } from './coastal-air.js';
import { coastalBridge } from './coastal-bridge.js';
import { coastalFlora } from './coastal-flora.js';
import { coastalGround } from './coastal-ground.js';
import { harbourLights } from './coastal-lights.js';
import { coastalLife } from './coastal-life.js';
import { coastalHorizon } from './coastal-horizon.js';

const up = new T.Vector3(0,1,0);
const close = (a,b) => Math.abs(a-b) < .001;
const box = (e, name) => e?.kind === 'primitive' && e.name === name && e.bodyType === 'static' &&
  !e.portal && e.root.quaternion.toArray().slice(0,3).every(a=>close(a,0)) && e.root.scale.toArray().every(v=>v>0);

// Use the actual landing, not the prompt, to recognise the builder's geometry.
// Authored scenes from earlier versions have no style metadata. A renamed,
// rescaled or detached landing must remain usable as an ordinary primitive.
export function coastalLayout(objects, walk, portal, scenery) {
  const end = walk?.bridgePath?.at(-1);
  if (!end || (walk.portals?.length && !portal)) return;
  const center = new T.Vector3(...end);
  const meadow = objects.find(e=>box(e,'Island meadow') &&
    Math.hypot(e.root.position.x-center.x,e.root.position.z-center.z)<.04 &&
    Math.abs(e.root.position.y+.09-center.y)<.06);
  if (!meadow) return;
  const {x:size,y,z} = meadow.root.scale;
  if (![5,12].includes(size) || !close(size,z) || !close(y,.18)) return;
  const origin = meadow.root.position.clone();
  origin.y += y/2;
  const deck = objects.find(e=>{
    if(!box(e,'Bridge deck')) return false;
    const d = e.root.position.clone().sub(origin), s=e.root.scale;
    const alongX = s.x > s.z, width = alongX ? s.z : s.x, depth = alongX ? s.x : s.z;
    return close(d.y,-.1) && close(s.y,.2) && (close(width,2)||close(width,1.18)||close(width,3)||close(width,4)) &&
      depth > 2 && depth < 14 && close(alongX?d.z:d.x,0) &&
      close(Math.abs(alongX?d.x:d.z),(size+depth)/2);
  });
  if (!deck) return;
  const delta = deck.root.position.clone().sub(origin);
  const angle = Math.atan2(delta.x,delta.z);
  const local = p => p.clone().sub(origin).applyAxisAngle(up,-angle);
  const piece = entry => {
    const [w,h,d]=entry.root.scale.toArray();
    return { name:entry.name, position:local(entry.root.position).toArray(), scale:Math.abs(delta.x)>.1?[d,h,w]:[w,h,d] };
  };
  const hidden = [meadow,deck], pieces = [piece(deck)];
  const [width,,length] = pieces[0].scale;
  for (const entry of objects) {
    if (!box(entry,'Rail') && !box(entry,'Post')) continue;
    const part = piece(entry), [x,y,z] = part.position, [w,h,d] = part.scale;
    if(!close(Math.abs(x),width/2-.08) || z < size/2 || z > size/2+length) continue;
    const post=part.name==='Post';
    if (post ? !(close(w,.14)&&close(h,.88)&&close(d,.14)&&close(y,.391)) :
      !(close(w,.09)&&close(h,.105)&&(close(y,.301)||close(y,.721))&&d<=length&&d>1)) continue;
    if(pieces.length>=17) return;
    pieces.push(part);
    hidden.push(entry);
  }
  const props = [];
  for (const item of scenery) {
    const p = local(new T.Vector3(...item.position));
    if (Math.abs(p.y)<.2 && Math.max(Math.abs(p.x),Math.abs(p.z))<=size/2+.1)
      props.push({x:p.x,z:p.z,radius:scenerySize(item).radius,id:item.id,
        lamp:item.assetId==='lighthouse-small-v1' ? 2.52*item.scale : 0});
  }
  let landing=0;
  if(portal) {
    const pad=local(portal.outside);
    if (!close(pad.x,0) || !close(pad.z,size/2+length+1.5)) return;
    const platform=objects.find(e=>box(e,'Outside landing') &&
      local(e.root.position).distanceTo(new T.Vector3(0,-.1,pad.z))<.002 &&
      e.root.scale.distanceTo(new T.Vector3(3.2,.2,3.2))<.002);
    if (!platform) return;
    hidden.push(platform);
    landing=pad.z;
  }
  const deckColor=deck.root.children[0]?.material?.color?.getHexString();
  const finish=deckColor==='858c98'?'stone':deckColor==='697d8b'?'metal':'wood';
  return {size,angle,origin,hidden,pieces,props,landing,finish};
}

function playerShadow() {
  const circle = new T.CircleGeometry(.46,24).rotateX(-Math.PI/2);
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    vertexShader:`varying vec2 v; void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v; void main(){gl_FragColor=vec4(.055,.04,.018,.49*(1.-smoothstep(.05,.5,length(v))));}`,
  });
  return new T.Mesh(circle,material);
}

// WebGL can run entirely on the CPU, including on desktops with no touch
// input. Never record or send the renderer string. If the optional extension
// is unavailable, keep the device's usual quality.
export function softwareGraphics(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return !!info && /SwiftShader|llvmpipe|softpipe|lavapipe|Microsoft Basic Render Driver|software rasterizer/i
    .test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
}

// A transient render layer. Mesh picking, collision generation, project saves
// and exports keep using the same authored geometry and verified route.
export function createCoast({objects,walk,portal,scenery,scene,renderer,camera,lights,helpers,mobile,lighting,resize,presentation={}}) {
  if (lighting==='original' || lighting==='neutral') return;
  const layout = coastalLayout(objects,walk,portal,scenery.items);
  if (!layout) return;
  const {angle,origin,props,hidden,size,landing}=layout;
  const night = lighting==='moonlight';
  const sun = new T.Vector3();
  let level = -1.42;
  if (!portal) {
    // Keep the source map above water, even with sloping banks. Leave very
    // deep or large landscapes alone instead of placing cliffs through them.
    const bounds = new T.Box3();
    for (const e of objects) if (e.kind==='model') bounds.expandByObject(e.root);
    level = Math.min(level,bounds.min.y-origin.y-.18);
    if (level < -4 || bounds.getSize(new T.Vector3()).length()>64) return;
  }
  const software = softwareGraphics(renderer.getContext());
  const quality=detailLevel(presentation.coastQuality,mobile,software);
  const options = {...layout,level,night,sun,...quality,time:presentation.coastTime,weather:presentation.coastWeather};
  const atmosphere=climate(options);
  options.atmosphere=atmosphere;
  const group = new T.Group();
  group.name = 'Coastal island';
  group.position.copy(origin);
  group.rotation.y=angle;
  const air = coastalAir(options);
  const archipelago = coastalHorizon(options);
  archipelago.position.y = level;
  const land = coastalGround(options);
  const flora=coastalFlora(options);
  land.add(coastalBridge(options),flora);
  const wet=new Set();
  land.traverse(o=>{
    if (!o.isMesh) return;
    o.castShadow=o.receiveShadow=true;
    // Only the disposable outside layer gets wet. Authored materials and
    // the indoor scan keep their exact colours and roughness.
    if ((options.weather==='rain' || presentation.coastBoards==='wet' && o.name==='Weathered timber') && o.material?.isMeshStandardMaterial && !wet.has(o.material)) {
      wet.add(o.material);
      o.material.roughness*=.71;
      o.material.color.multiplyScalar(.78);
    }
  });
  const {lights:coastLights,key} = atmosphere;
  const shade = playerShadow();
  const life=coastalLife(options);
  group.add(land,air.group,archipelago,shade,life,...coastLights);
  const lamps=night||options.time ? harbourLights(options) : null;
  if(presentation.coastGlow==='off') lamps?.traverse(o=>{if(o.name==='Lamp halo') o.visible=false;});
  if(presentation.coastDetail==='sparse') flora.visible=archipelago.visible=false;
  if (lamps) group.add(lamps);
  group.visible = false;
  scene.add(group);
  const {fog}=atmosphere;
  const original = { fog:scene.fog, shadow:renderer.shadowMap.enabled, type:renderer.shadowMap.type,
    fov:camera.fov, far:camera.far };
  const mute = [...lights,...hidden.map(o=>o.root)];
  // The interior scene must never be flooded by the seascape. Switch at the
  // actual outside pad and restore the original visibility on the return trip.
  if (portal) {
    for (const o of objects) {
      if(o.kind==='model' || !portal.isOutside(o.root.position)) mute.push(o.root);
    }
    // The portal rings are separate from the solid pads. Leaving the indoor
    // pair visible would draw a second return marker out over the water.
    for (const helper of helpers) {
      if (helper.name==='portal' && !portal.isOutside(helper.position)) mute.push(helper);
    }
    for (const prop of scenery.items) {
      const root = scenery.rootFor(prop.id);
      if (root && !portal.isOutside(root.position)) mute.push(root);
    }
  }
  const visible = mute.map(o=>o.visible);
  const casters=[];
  for (const prop of props) scenery.rootFor(prop.id)?.traverse(o=>{
    if (o.isMesh) casters.push([o,o.castShadow,o.receiveShadow]);
  });
  function show(active) {
    const fov = active ? (camera.aspect<.85 ? 69 : 54) : original.fov;
    if (group.visible === active && camera.fov === fov) return;
    group.visible = active;
    mute.forEach((o,i)=>{o.visible = active ? false : visible[i];});
    for(const [o,cast,receive] of casters) {
      o.castShadow = active || cast;
      o.receiveShadow = active || receive;
    }
    renderer.shadowMap.enabled = active || original.shadow;
    renderer.shadowMap.type = active ? (software ? T.BasicShadowMap : T.PCFShadowMap) : original.type;
    key.shadow.needsUpdate = active;
    scene.fog = active ? fog : original.fog;
    camera.far = active ? Math.max(360,original.far) : original.far;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    if (Number.isFinite(quality.pixels)) resize();
  }
  let elapsed=0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  return {
    // Only scale the 3D canvas, never the HUD or editor. The portal returns
    // to the original resolution as soon as the indoor scene is visible.
    get pixelBudget() { return group.visible ? quality.pixels : Infinity; },
    get surface() {
      if (!group.visible) return 'room';
      if (shade.position.z<size/2) return 'sand';
      return shade.position.z<size/2+layout.pieces[0].scale[2] ?
        (layout.finish==='wood'?'wood':'stone') : landing?'stone':/^agc-v[12]-/.test(objects[0]?.source?.fileName)?'sand':'room';
    },
    update(player,dt) {
      const p=player.position;
      show(!portal || portal.isOutside(p));
      if(!group.visible) return false;
      if (!reduced.matches) elapsed+=dt;
      const light=atmosphere.update(elapsed);
      if (presentation.coastTint==='warm') key.color.set(0xffb068);
      air.update(elapsed,light);
      life.userData.update(elapsed,light,reduced.matches);
      flora.userData.update?.(elapsed,reduced.matches?0:options.weather==='rain'?1:.58);
      lamps?.userData.update(elapsed,light.dark+light.amber*.46);
      shade.position.copy(p).sub(origin).applyAxisAngle(up,-angle);
      shade.visible=player.grounded && Math.abs(shade.position.y)<.13;
      shade.position.y+=.012;
      return true;
    },
    reflect() {
      if (group.visible) air.reflect?.(renderer,scene,camera);
    },
    refresh() {
      key.shadow.needsUpdate = group.visible;
    },
    dispose(clean) {
      show(false);
      scene.remove(group);
      key.shadow.dispose();
      air.dispose();
      clean(group);
    },
  };
}
