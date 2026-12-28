import * as THREE from 'three';
import { resolveScenery } from './scenery-reference.js';
import { makeItem } from './item-model.js';
import { makeAsset } from './asset-loader.js';
import { isBridgeDesign } from './bridge.js';
import { isRiverDesign } from './river.js';
import { placementParts, routeGap, scenerySize, sceneryHitsObject, sceneryHitsRoute, sceneryHitsScenery } from './scenery-clearance.js';
export { scenerySize, sceneryHitsObject, sceneryHitsRoute, sceneryHitsScenery };

export function makeScenery(item) {
  const root = item.kind==='item' ? makeItem(item) : item.kind === 'asset' ? makeAsset(item.assetId, item.color) : proceduralModel(item);
  root.position.fromArray(item.position);
  root.rotation.y = item.yaw;
  root.scale.setScalar(item.scale);
  return root;
}

// Procedural props use one draw call, with no textures or shared resources.
// All dimensions are metres. Local +Z faces the viewer.
function proceduralModel({ kind, parts, color }) {
  const vertices = [], colours = [];
  const wood = 0x854831, honey = 0xe59b4e, slate = 0x193c47, cream = 0xffefca;
  const sides = [-1, 1];
  function part(geometry, tint, x, y, z) {
    const { r, g, b } = new THREE.Color(tint);
    const points = geometry.attributes.position, index = geometry.index;
    for (let i = 0; i < (index?.count ?? points.count); i++) {
      const j = index ? index.getX(i) : i;
      vertices.push(points.getX(j) + x, points.getY(j) + y, points.getZ(j) + z);
      colours.push(r, g, b);
    }
  }
  const box = (x,y,z,w,h,d,c,tilt = 0) => part(new THREE.BoxGeometry(w,h,d).rotateZ(tilt),c,x,y,z);
  const post = (x,y,z,top,base,h,c) => part(new THREE.CylinderGeometry(top,base,h,10),c,x,y,z);
  const ball = (x,y,z,w,h,d,c) => part(new THREE.SphereGeometry(.5,8,6).scale(w,h,d),c,x,y,z);
  const gable = (bottom,z,w,h,d,c) => part(new THREE.CylinderGeometry(1,1,1,3)
    .rotateX(-Math.PI/2).scale(w/Math.sqrt(3),h/1.5,d),c,0,bottom+h/3,z);
  const accent = tint => color ?? tint;
  if (kind === 'custom') {
    for (const { shape, x, y, z, width, height, depth, color: tint } of parts) {
      if (shape === 'box') box(x,y,z,width,height,depth,tint);
      else if (shape === 'sphere') ball(x,y,z,width,height,depth,tint);
      else if (shape === 'cone' || shape === 'cylinder')
        part(new THREE.CylinderGeometry(shape === 'cone' ? 0 : .5,.5,1,12).scale(width,height,depth),tint,x,y,z);
      else throw new Error('Unknown scenery shape.');
    }
  } else if (kind === 'tree') {
    post(0,.38,0,.11,.17,.76,wood);
    for (const [i,tint] of [0x105344,0x117359,0x2a9468].entries())
      post(0,1.03+i*.52,0,0,.68-i*.11,1.22,color ? new THREE.Color(color).multiplyScalar(.6+i*.2) : tint);
  } else if (kind === 'rock') {
    part(new THREE.DodecahedronGeometry(.5).scale(1,.8,.83).rotateY(.3),accent(0x708484),-.09,.374,0);
    part(new THREE.IcosahedronGeometry(.28).scale(1,.7,.8),0x9fa895,.33,.167,.16);
  } else if (kind === 'bush') {
    ball(-.23,.29,0,.66,.58,.64,0x237550);
    ball(.13,.39,0,.84,.78,.76,accent(0x52a44f));
    for (const x of [-.19,.04,.26]) ball(x,.55,.32,.1,.1,.1,0xf45c42);
  } else if (kind === 'flower') {
    post(0,.3,0,.022,.033,.6,0x256442);
    for (const s of sides) box(.09*s,.28+s*.07,0,.23,.06,.095,0x63a63c,s*.55);
    for (let i=0;i<6;i++) ball(.135*Math.sin(i*Math.PI/3),.62+.135*Math.cos(i*Math.PI/3),0,.17,.17,.11,accent(0xff7b67));
    ball(0,.62,.045,.19,.19,.13,0xffcc34);
  } else if (['bench','chair','table'].includes(kind)) {
    const table = kind === 'table', w = kind === 'chair' ? .58 : 1.38, d = table ? .8 : .52, h = table ? .75 : .46;
    for (const s of sides) {
      const x = s*(w/2-.095);
      for (const t of sides) box(x,h/2,t*(d/2-.07),.085,h,.09,slate);
      if (!table) box(x,.71,-d/2+.07,.08,.62,.08,slate);
    }
    for (const i of [-1,0,1]) box(0,h,i*d/3,w,.08,d/3-.014,accent(honey));
    if (!table) for (const y of [.76,.94]) box(0,y,-d/2+.13,w,.15,.06,accent(honey));
  } else if (kind === 'lamp') {
    post(0,.13,0,.12,.2,.26,slate);
    post(0,1.04,0,.055,.095,1.74,slate);
    post(0,2,0,.21,.15,.44,accent(0xffd378));
    for (const y of [1.77,2.22]) post(0,y,0,.22,.22,.075,slate);
    post(0,2.36,0,.035,.31,.22,slate);
  } else if (kind === 'crate') {
    box(0,.39,0,.74,.74,.74,accent(0xb76a34));
    for (const s of sides) {
      for (const t of sides) box(.35*s,.4,.35*t,.1,.8,.1,honey);
      box(0,.4,.385*s,.91,.083,.046,honey,.78);
      for (const y of [.06,.74]) box(0,y,.39*s,.78,.1,.06,honey);
    }
  } else if (kind === 'barrel') {
    post(0,.24,0,.39,.32,.48,accent(0xb7743a));
    post(0,.72,0,.32,.39,.48,accent(0xb7743a));
    for (const y of [.14,.82]) post(0,y,0,.36,.36,.085,slate);
    post(0,.97,0,.28,.28,.025,honey);
  } else if (kind === 'fence') {
    for (const y of [.34,.75]) box(0,y,0,1.76,.15,.09,wood);
    for (let i=-2;i<=2;i++) {
      box(.38*i,.47,.08,.22,.94,.1,accent(cream));
      part(new THREE.ConeGeometry(.17,.19,4).rotateY(Math.PI/4).scale(1,1,.46),accent(cream),.38*i,1.035,.08);
    }
  } else if (kind === 'sign') {
    box(0,.69,0,.12,1.38,.12,wood);
    box(0,1.06,.1,1.02,.46,.11,accent(honey));
    box(-.075,1.06,.17,.48,.085,.03,slate);
    for (const s of sides) box(.17,1.06+s*.085,.17,.28,.08,.03,slate,-s*.74);
  } else if (kind === 'tent') {
    gable(0,0,1.8,1.52,1.86,accent(0xf58a3b));
    gable(0,.94,1.12,1.26,.04,slate);
    box(0,1.52,0,.075,.065,2.06,cream);
    for (const s of sides) box(.87*s,.04,0,.1,.08,1.98,cream);
  } else if (kind === 'house') {
    box(0,1,0,2.44,2,1.96,cream);
    gable(1.96,0,2.78,1.12,2.32,accent(0xd7523b));
    box(.71,2.67,-.34,.32,1.08,.36,wood);
    box(.71,3.19,-.34,.4,.14,.44,slate);
    box(0,.72,1,.62,1.44,.12,wood);
    ball(.19,.7,1.08,.076,.076,.076,honey);
    for (const s of sides) {
      box(s*.76,1.22,1,.52,.64,.08,slate);
      box(s*.76,1.22,1.05,.4,.52,.04,0x8ae1de);
      box(s*.76,1.22,1.08,.05,.54,.05,cream);
    }
  } else if (kind === 'car') {
    box(0,.52,0,1.37,.52,2.62,accent(0xe95237));
    box(0,.98,-.17,1.18,.5,1.55,slate);
    box(0,1.23,-.17,1.23,.1,1.61,accent(0xe95237));
    for (const s of sides) {
      box(.46*s,.58,1.32,.29,.17,.06,cream);
      box(.5*s,.58,-1.32,.2,.14,.06,0xffb738);
      box(.59*s,1,-.17,.055,.5,.08,accent(0xe95237));
      for (const t of sides) for (const [radius,depth,c] of [[.29,.19,0x1c2933],[.15,.21,cream]])
        part(new THREE.CylinderGeometry(radius,radius,depth,12).rotateZ(Math.PI/2),c,s*.69,.29,t*.82);
    }
  } else if (kind === 'mushroom') {
    post(0,.2,0,.1,.135,.4,cream);
    part(new THREE.SphereGeometry(.36,12,4,0,Math.PI*2,0,Math.PI/2).scale(1,.8,1),accent(0xe64739),0,.36,0);
    post(0,.36,0,.36,.28,.05,cream);
    for (let i=0;i<5;i++) ball(.19*Math.cos(i*1.257),.59,.19*Math.sin(i*1.257),.1,.08,.1,cream);
  } else throw new Error('Unknown scenery type.');

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const root = new THREE.Group();
  root.name = kind;
  root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .84 })));
  return root;
}

function anchorFor(placement, walk, definitions) {
  if (placement === 'bridge') {
    const bridge = walk.landmarks?.find(o => o.kind === 'bridge');
    if (!bridge) throw new Error('No bridge found on this map. Try placing scenery near the start.');
    return bridge.point;
  }
  if (placement === 'goal') {
    const goal = definitions.find(o => o.type === 'goal' && o.enabled);
    if (!goal) throw new Error('Add a goal before placing scenery near it.');
    return new THREE.Vector3().fromArray(goal.position);
  }
  return walk.spawn;
}

const up = new THREE.Vector3(0,1,0);

// Ground contacts differ from the widest part of a model. For example,
// test a car's tyres and a house's foundation, not their bumpers or eaves.
const bases = {
  bench:[.6375,.235], chair:[.2375,.235], table:[.6375,.375], crate:[.4,.4],
  fence:[.87,.05,.08], sign:[.06,.06], tent:[.92,.99], house:[1.22,.98], car:[.785,.82],
};
function contacts(kind, parts) {
  const points = [[0,0]];
  function corners(w,d,z=0,x=0) {
    for (const side of [-w,w]) for (const end of [-d,d]) points.push([x+side,z+end]);
  }
  function ellipse(w,d,z=0,x=0) {
    points.push([x-w,z],[x+w,z],[x,z-d],[x,z+d]);
  }
  if (parts) {
    for (const p of parts) if (p.y-p.height/2 <= .010001) {
      if (p.shape === 'sphere') points.push([p.x,p.z]);
      else (kind === 'asset' || p.shape === 'box' ? corners : ellipse)(p.width/2,p.depth/2,p.z,p.x);
    }
  } else if (bases[kind]) corners(...bases[kind]);
  else {
    const width = { tree:.17, rock:.44, bush:.36, flower:.04, lamp:.2, barrel:.32, mushroom:.135 }[kind];
    ellipse(width,width);
  }
  return points;
}

const searchBudget = () => ({ probes: 6000, contacts: 550000, cells: 8000 });

// An elevated part such as a windmill blade can be far from any foot.
// Query nearby scan triangles and test in the design's own coordinates.
// Boxes are exact, rounded primitives use conservative bounding boxes.
function partsFit({ position, yaw, scale }, parts, walk, budget) {
  if (!walk.trianglesIn) return false;
  const world = new THREE.Matrix4().makeRotationY(yaw)
    .scale(new THREE.Vector3(scale,scale,scale)).setPosition(...position);
  const local = world.clone().invert(), triangle = new THREE.Triangle();
  for (const { x,y,z,width,height,depth } of parts) {
    const bounds = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(x,y,z),new THREE.Vector3(width,height,depth));
    // Allow the same small floor seam as the ground support probes.
    bounds.min.y = Math.max(bounds.min.y, .04/scale);
    if (bounds.isEmpty()) continue;
    const nearby = walk.trianglesIn(bounds.clone().applyMatrix4(world));
    if (--budget.probes < 0 || (budget.contacts -= nearby.length) < 0) return false;
    for (const face of nearby) {
      triangle.copy(face);
      triangle.a.applyMatrix4(local);
      triangle.b.applyMatrix4(local);
      triangle.c.applyMatrix4(local);
      if (bounds.intersectsTriangle(triangle)) return false;
    }
  }
  return true;
}

export function sceneryFloor(hit) {
  return !!(hit?.triangle.regionId || hit?.triangle.staticSurface);
}

// Manual moves and resizing can use this even before a player spawn exists.
export function scenerySupported(item, walk, budget = searchBudget()) {
  if (!walk?.support || !walk.nearby || !walk.clear || !walk.wallBetween || !walk.cameraClearance) return false;
  const { position, scale, yaw } = item;
  const p = new THREE.Vector3().fromArray(position);
  p.y += .04;
  if (!walk.clear(p)) return false;
  const { height, radius } = scenerySize(item);
  // A crown can hit a wall even when the narrow trunk fits.
  for (const [x,z] of [[radius,0],[-radius,0],[0,radius],[0,-radius]]) {
    const edge = new THREE.Vector3(p.x+x,p.y,p.z+z);
    if (walk.wallBetween(p,edge,budget) || budget.cells<=0 || budget.contacts<=0) return false;
  }
  const cos = Math.cos(yaw)*scale, sin = Math.sin(yaw)*scale;
  const world = (x,z) => new THREE.Vector3(p.x+x*cos+z*sin,p.y,p.z+z*cos-x*sin);
  const parts = placementParts(item);
  for (const [x,z] of contacts(item.kind, parts)) {
    const q = world(x,z);
    if (walk.wallBetween(p,q,budget) || budget.cells<=0) return false;
    if (--budget.probes < 0 || (budget.contacts -= walk.nearby(q).length) < 0) return false;
    const hit = walk.support(q,.06,.18);
    if (!sceneryFloor(hit) || Math.abs(hit.height+.04-p.y) > .13) return false;
    q.y = hit.height+.04;
    if (walk.cameraClearance(q,up,height) < height) return false;
  }
  if (parts) return partsFit(item, parts, walk, budget);
  // Overhangs need free air, but no ground beneath them. Probe above
  // chest height as well so a ledge cannot cut through a roof or treetop.
  const overhangs = item.kind === 'tree' ? [[.42,0],[-.42,0],[0,.42],[0,-.42]]
    : item.kind === 'house' ? [[1.36,1.14],[-1.36,1.14],[1.36,-1.14],[-1.36,-1.14]] : [];
  for (const [x,z] of overhangs) {
    const q = world(x,z);
    if (--budget.probes < 0 || (budget.contacts -= walk.nearby(q).length) < 0) return false;
    if (walk.cameraClearance(q,up,height) < height) return false;
    const centre = p.clone();
    centre.y = q.y = p.y + height*.65 - 1.3;
    if (walk.wallBetween(centre,q,budget) || budget.cells<=0 || budget.contacts<=0) return false;
  }
  return true;
}

function supportedSite(walk, startRegion, x, z, budget, bridge) {
  const { spawn } = walk, p = spawn.clone(), target = new THREE.Vector3(x,spawn.y,z);
  const path = [];
  if (bridge) {
    // Follow the bridge before turning onto the bank. A direct diagonal
    // from the player would intersect the railing or pass over the water.
    const along = bridge.clone().sub(spawn).setY(0).normalize();
    path.push(spawn.clone().addScaledVector(along,target.clone().sub(spawn).dot(along)));
  }
  path.push(target);
  let region = startRegion;
  // A path may lie just above grass (12 mm on Pine Island). Only cross
  // nearly flush seams, without jumping gaps or changing floors.
  for (const end of path) {
    const from = p.clone(), dx = end.x-p.x, dz = end.z-p.z;
    const steps = Math.ceil(Math.hypot(dx,dz)/.25);
    if (steps > 96) return;
    for (let i=1;i<=steps;i++) {
      p.x = from.x + dx*i/steps;
      p.z = from.z + dz*i/steps;
      if (--budget.probes < 0 || (budget.contacts -= walk.nearby(p).length) < 0) return;
      const hit = walk.support(p,.23,.32);
      if (!hit?.triangle.regionId) return;
      if (hit.triangle.regionId !== region && Math.abs(hit.height+.04-p.y) > .04) return;
      region = hit.triangle.regionId;
      p.y = hit.height+.04;
    }
    if (walk.wallBetween(from,p,budget) || budget.cells<=0 || budget.contacts<=0) return;
  }
  return [x,p.y-.04,z];
}

function layout(groups, { walk, definitions = [], scenery = [], route }, neighbour) {
  const start = walk?.spawn && walk.validateSpawn(walk.spawn);
  if (!start?.valid) throw new Error('Set a valid player start before adding scenery.');
  const path = route?.length ? route : [walk.spawn.toArray(),
    ...definitions.filter(o => o.type === 'collectible' && o.enabled).map(o => o.position)];
  const startGoal = { position: [walk.spawn.x,walk.spawn.y+.9,walk.spawn.z], size: [1.4,1.8,1.4] };
  // Prefer a little space past the last pickup when the player later
  // asks to extend a straight route by one more gem.
  const end = route?.length ? Math.floor(path.length/2) : path.length-1;
  const tip = path[end], prev = path[end-1];
  const dx = prev ? tip[0]-prev[0] : 0, dz = prev ? tip[2]-prev[2] : -1;
  const extra = 1.5/(Math.hypot(dx,dz) || 1);
  const continuation = [tip,[tip[0]+dx*extra,tip[1],tip[2]+dz*extra]];
  const taken = [...scenery];
  const visible = definitions.filter(o => o.type !== 'trigger');
  const budget = searchBudget();
  const added = [];
  for (const group of groups) {
    const { kind, count, scale, color, placement, parts } = group;
    const { radius } = scenerySize(group);
    const anchor = neighbour ? new THREE.Vector3().fromArray(neighbour.position) : anchorFor(placement,walk,definitions);
    const distance = neighbour ? radius + scenerySize(neighbour).radius + .25 : 0;
    const near = ['spawn','goal','bridge'].includes(placement);
    const bridge = placement === 'bridge' ? anchor : null;
    const candidates = [], angles = bridge || neighbour ? 48 : 24;
    // Sample the flanks first. Keep the forward view open and vary the angle
    // of adjacent rings to avoid lining up props in columns.
    for (let i=0;i<14;i++) {
      // Relative placements use the free space between the two silhouettes.
      // Never silently fall back to a different part of the map.
      if (neighbour && i >= 5) break;
      const d = neighbour ? distance + i*.42 : radius+.85+i*.56;
      if (near && d>3.4) break;
      for (let j=0;j<angles;j++) {
        const a = (j+i*.5)*2*Math.PI/angles;
        const dx = d*Math.cos(a), dz = d*Math.sin(a);
        const x = anchor.x+dx, z = anchor.z+dz;
        if (Math.abs(x)>1e6 || Math.abs(z)>1e6) continue;
        if ((placement === 'left' && dx > -radius) || (placement === 'right' && dx < radius)) continue;
        if (Math.hypot(x-walk.spawn.x,z-walk.spawn.z) < radius+.85) continue;
        const score = neighbour ? d-distance : Math.abs(d-(near ? 2.1 : 3)) + Math.abs(dz+.95)*.48 + (routeGap(x,z,continuation) < radius+.42 ? 4 : 0);
        candidates.push({ x,z,score });
      }
    }
    candidates.sort((a,b) => a.score-b.score);
    // Long narrow designs can follow the bank even when they cannot face
    // the player. Try a bounded set of angles with the same support checks.
    let turns = [0];
    if (isBridgeDesign(parts) || isRiverDesign(parts)) turns = [0,Math.PI/4,-Math.PI/4,Math.PI/2];
    else if ((bases[kind] || kind === 'asset') && radius > 1) turns = [0,Math.PI/6,-Math.PI/6];
    let placed = 0;
    for (const { x,z } of candidates) {
      if (budget.probes<=0 || budget.contacts<=0 || budget.cells<=0) break;
      const position = supportedSite(walk,start.regionId,x,z,budget,bridge);
      if (!position) continue;
      if (neighbour) {
        const site = new THREE.Vector3().fromArray(position);
        if (Math.abs(site.y - anchor.y) > .55 || walk.wallBetween(anchor,site,budget)) continue;
      }
      const yaw = Math.atan2(anchor.x-x,anchor.z-z);
      const item = kind==='item' ? {kind,scale,position,yaw,label:group.label,glb:group.glb} :
        { kind, scale, color, position, yaw, parts };
      if (kind === 'asset') item.assetId = group.assetId;
      if (sceneryHitsObject(item,startGoal) || sceneryHitsRoute(item,path) ||
          visible.some(o => sceneryHitsObject(item,o)) ||
          taken.some(o => sceneryHitsScenery(item,o,.23))) continue;
      if (!turns.some(turn => {
        item.yaw = yaw+turn;
        return scenerySupported(item,walk,budget);
      })) continue;
      added.push({ ...item, id: THREE.MathUtils.generateUUID(), ...(kind!=='item' && {parts:structuredClone(parts)}) });
      taken.push(item);
      if (++placed === count) break;
    }
    if (placed !== count) return null;
  }
  return added;
}

export function placeScenery(groups, state, relative) {
  const neighbour = relative && resolveScenery(relative, state.scenery);
  if (neighbour && groups.some(group => group.placement !== 'auto'))
    throw new Error('Choose one location for these objects. You can add more in a second preview.');
  const first = layout(groups, state, neighbour);
  if (first) return first;
  // On dense scans the probe budget can run out before reaching enough
  // flat ground for a house. Try each flank without changing its size.
  if (!neighbour && groups.length === 1 && groups[0].kind === 'house' &&
      groups[0].placement === 'auto' && groups[0].count === 1) {
    for (const placement of ['left', 'right']) {
      const retry = layout([{ ...groups[0], placement }], state);
      if (retry) return retry;
    }
  }
  // One alternate pass reserves space for larger objects. Restore the
  // designer's original order for selection, undo and subsequent edits.
  if (groups.length > 1) {
    const order = groups.map((g,i) => ({ i, g, radius: scenerySize(g).radius }));
    order.sort((a,b) => b.radius-a.radius);
    if (order.every(({ i },j) => i === j)) order.reverse();
    const retry = layout(order.map(o => o.g),state,neighbour);
    if (retry) {
      const sorted = [];
      for (const { i,g } of order) sorted[i] = retry.splice(0,g.count);
      return sorted.flat();
    }
  }
  if (neighbour)
    throw new Error('No clear space near ' + relative.label + '. Try smaller or fewer objects, or another location.');
  const advice = groups.some(g => g.kind === 'house' && g.scale > .7)
    ? 'Try “Add a small house”.' : 'Try smaller or fewer objects, or another location.';
  throw new Error('No clear space for all the scenery there. ' + advice);
}
