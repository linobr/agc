import { portalPairs, crossPortal } from './portals.js';
import { roomFloorRegions, roomSized, roomSpawnTriangle } from './room-scale.js';
import { collisionRootFor } from './scan-optimize.js';
import * as THREE from 'three';
import { buildRegions } from './walk-regions.js';

// Hard budgets: never silently drop collision triangles. Units are metres.
export const LIMITS = { triangles: 100000, references: 500000, perCell: 4000, cell: 2 };
const radius = 0.3;
const jumpSpeed = 4.2;
const sprintSpeed = 4.65;
// Keep initial and alternative starts at the same capsule clearance on slopes.
export function spawnPoint(triangle, point = triangle.getMidpoint(new THREE.Vector3())) {
  point.y += radius * (1 / triangle.walkNormal.y - 1) + .04;
  return point;
}
const gravity = 9.82;
// Conservative bounds for a *successful* round on a bare flat disc.
// A jump must return to the plane. Even allowing a full capsule radius
// of vertical slack, an out-and-back detour uses at most half the flight
// time on the way out. Include capsule support and the pickup contact box.
export function outsideIslandReach({position:[x,y,z],size:[w,h,d]},spawnY,r) {
  const flight=(jumpSpeed+Math.sqrt(jumpSpeed**2+2*gravity*radius))/gravity+2/120;
  const distance=Math.hypot(Math.max(0,Math.abs(x)-w/2-radius),Math.max(0,Math.abs(z)-d/2-radius));
  return distance>r+radius+sprintSpeed*flight/2 ||
    y+h/2<spawnY-3 || y-h/2>1.8+radius+jumpSpeed**2/(2*gravity);
}
const launchSpeed = Math.sqrt(2 * gravity * 3); // Three metres of rise at full headroom.
const offsets = [0.3, 0.6, 0.9, 1.2, 1.5];
const key = (x, y, z) => `${x},${y},${z}`;
function cells(box, visit) {
  const lo = box.min.clone().divideScalar(LIMITS.cell).floor();
  const hi = box.max.clone().divideScalar(LIMITS.cell).floor();
  // At extreme offsets, incrementing an index by one may never advance it.
  if (!lo.toArray().every(Number.isSafeInteger) || !hi.toArray().every(Number.isSafeInteger))
    throw new Error('Walk coordinates are too large. Move the scan closer to the origin.');
  if ((hi.x-lo.x+1)*(hi.y-lo.y+1)*(hi.z-lo.z+1) > LIMITS.references)
    throw new Error('Triangle spans too much space. Split the scan into smaller sections.');
  for (let x=lo.x; x<=hi.x; x++) for (let y=lo.y; y<=hi.y; y++) for (let z=lo.z; z<=hi.z; z++) visit(key(x,y,z));
}
export function analyzeWalk(entries, { slope = 40, minArea = 0.1, stepHeight = 0.2 } = {}) {
  const started = performance.now(), triangles = [], unique = new Map();
  const slopeCos = Math.cos(slope*Math.PI/180);
  let count = 0, duplicates = 0;
  for (const entry of entries) collisionRootFor(entry).traverse(o => {
    if (o.isMesh) count += (o.geometry.index?.count ?? o.geometry.attributes.position?.count ?? 0)/3;
  });
  if (count > LIMITS.triangles) throw new Error('Walk limit: 100,000 triangles. Use a smaller scan section; original GLB is unchanged.');
  for (const entry of entries) {
    const collisionRoot=collisionRootFor(entry);
    collisionRoot.updateMatrixWorld(true);
    collisionRoot.traverse(o => {
      if (!o.isMesh || !o.geometry.attributes.position) return;
      if (o.isSkinnedMesh || o.isInstancedMesh || o.morphTargetInfluences?.some(Boolean))
        throw new Error('Walk supports static, non-instanced meshes only.');
      const p = o.geometry.attributes.position, index = o.geometry.index;
      const mirrored = o.matrixWorld.determinant() < 0;
      for (let i=0; i<(index?.count ?? p.count); i+=3) {
        const points = [0,1,2].map(j => new THREE.Vector3().fromBufferAttribute(p, index ? index.getX(i+j) : i+j).applyMatrix4(o.matrixWorld));
        if (!points.every(v => v.toArray().every(Number.isFinite))) throw new Error('Scan contains invalid vertices.');
        // Match the renderer's front face when the transform reverses winding.
        const t = mirrored ? new THREE.Triangle(points[0],points[2],points[1]) : new THREE.Triangle(...points);
        if (t.getArea() < 1e-10) continue;
        t.walkNormal = t.getNormal(new THREE.Vector3());
        t.surfaceId=entry.id;
        t.isScan = entry.kind === 'model';
        // A static landing supports props but never competes with real scan regions for auto-spawn.
        t.staticSurface = entry.kind === 'primitive' && entry.bodyType === 'static' && t.walkNormal.y > .999;
        // Quantized duplicate detection is bounded and does not alter source geometry.
        const k = points.map(v => v.toArray().map(n => Math.round(n*1000)).join(',')).sort().join('|');
        const existing = unique.get(k);
        if (existing) {
          duplicates++;
          if (t.walkNormal.y > existing.walkNormal.y) {
            existing.copy(t); existing.walkNormal.copy(t.walkNormal);
          }
          existing.isScan ||= t.isScan;
          existing.staticSurface ||= t.staticSurface;
          continue;
        }
        unique.set(k,t); triangles.push(t);
      }
    });
  }
  unique.clear();
  const rawCandidates = triangles.filter(t => t.isScan && t.walkNormal.y >= slopeCos);
  const walkabilityMs = performance.now()-started;
  const regionStart = performance.now();
  const { regions, comparisons, filteredRegions } = buildRegions(rawCandidates,minArea);
  const candidates = regions.flatMap(r => r.triangles);
  const regionMs = performance.now()-regionStart;
  const colliderStart = performance.now(), buckets = new Map();
  let references = 0;
  const scanBounds = new THREE.Box3();
  const bounds = triangles.map((t,id) => {
    const box = new THREE.Box3().setFromPoints([t.a,t.b,t.c]);
    if (t.isScan) scanBounds.union(box);
    cells(box.expandByScalar(0.001), k => {
      if (++references > LIMITS.references) throw new Error('Walk spatial budget exceeded. Use a smaller scan section.');
      if (!buckets.has(k)) buckets.set(k, []);
      const b = buckets.get(k);
      if (b.length >= LIMITS.perCell) throw new Error('Scan is too dense in one area for a stable Walk Test.');
      b.push(id);
    });
    t.walkBounds = box;
    return box;
  });
  const room = roomSized(...scanBounds.getSize(new THREE.Vector3()).toArray());
  const colliderMs = performance.now()-colliderStart;
  const detached=new Set();
  const query = (box, narrow = false) => {
    const ids = new Set();
    cells(box, k => {
      for (const id of buckets.get(k) || []) {
        if (!narrow || box.intersectsBox(bounds[id])) ids.add(id);
      }
    });
    const hits=[...ids].map(id => triangles[id]);
    return detached.size ? hits.filter(t=>!detached.has(t)) : hits;
  };
  // The short chase-camera segment uses the same collision mesh and spatial
  // grid as the player. Check both sides of thin scan surfaces.
  const cameraClearance = (origin, direction, length) => {
    // A wall just beyond the arm still reduces the camera's safety margin.
    const margin = 0.16;
    const end = origin.clone().addScaledVector(direction, length + margin);
    const candidates = query(new THREE.Box3().setFromPoints([origin, end]), true);
    const ray = new THREE.Ray(origin, direction), hit = new THREE.Vector3();
    let distance = length;
    for (const t of candidates) {
      if (ray.intersectTriangle(t.a, t.b, t.c, false, hit))
        distance = Math.min(distance, Math.max(0, hit.distanceTo(origin) - margin));
    }
    return distance;
  };
  // Floor regions can span a wall. For readiness advisories, cast a two-sided
  // ray at chest height. Cache only occupied cells in the existing mesh, so
  // thousands of floor triangles do not consume the wall query budget.
  const wallCells = new Map();
  const wallBetween = (from, to, budget) => {
    if (budget.cells <= 0 || budget.contacts <= 0) return false;
    const direction = to.clone().sub(from);
    const length = direction.length();
    if (length < 0.3 || length > 24 || Math.abs(direction.y) > 1) return false;
    const origin = from.clone(), end = to.clone();
    origin.y += 1.3;
    end.y += 1.3;
    const ray = new THREE.Ray(origin, direction.normalize()), hit = new THREE.Vector3();
    let blocked = false;
    cells(new THREE.Box3().setFromPoints([origin, end]), k => {
      if (blocked || budget.cells <= 0 || budget.contacts <= 0) return;
      budget.cells--;
      const ids = buckets.get(k);
      if (!ids) return;
      let walls = wallCells.get(k);
      if (!walls) {
        walls = ids.filter(id => Math.abs(triangles[id].walkNormal.y) <= 0.35);
        wallCells.set(k, walls);
      }
      budget.contacts -= walls.length;
      if (budget.contacts < 0) return;
      for (const id of walls) {
        const t = triangles[id];
        if (detached.has(t)) continue;
        if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.distanceToSquared(origin) < length * length) {
          blocked = true;
          break;
        }
      }
    });
    return blocked;
  };
  // Dense rooms can put thousands of unrelated faces in a 2 m cell.
  // Keep all triangle boxes within reach, including the 0.65 m enemy
  // contact ray, vertical separation, and room for collision corrections.
  const nearby = position => query(new THREE.Box3(
    position.clone().add(new THREE.Vector3(-.7,-1,-.7)),
    position.clone().add(new THREE.Vector3(.7,2.2,.7))), true);
  const clear = position => {
    const ts = nearby(position), point = new THREE.Vector3(), c = new THREE.Vector3();
    return offsets.every(y => {
      c.copy(position).y += y;
      return ts.every(t => t.walkBounds.distanceToPoint(c) >= radius ||
        t.closestPointToPoint(c,point).distanceTo(c) >= radius-0.002);
    });
  };
  // Nearest hit wins, even if steep: never probe through an obstacle to a floor below it.
  const support = (position, up=0.2, down=0.25) => {
    const ray = new THREE.Ray(position.clone().add(new THREE.Vector3(0,up,0)),new THREE.Vector3(0,-1,0));
    const ts = query(new THREE.Box3(position.clone().add(new THREE.Vector3(-0.001,-down,-0.001)),position.clone().add(new THREE.Vector3(0.001,up,0.001))), true);
    let best = null;
    const point = new THREE.Vector3();
    for (const t of ts) {
      const hit = ray.intersectTriangle(t.a,t.b,t.c,false,point);
      if (hit && hit.y >= position.y-down && (!best || hit.y > best.height)) best = { height:hit.y, triangle:t };
    }
    return best && best.triangle.walkNormal.y >= slopeCos ? best : null;
  };
  const validateSpawn = p => {
    if (!p || !p.toArray().every(n => Number.isFinite(n) && Math.abs(n)<=1e6)) return { valid:false, reason:'Spawn coordinates are invalid.' };
    if (!clear(p) || !clear(p.clone().add(new THREE.Vector3(0,0.35,0)))) return { valid:false, reason:'Spawn intersects geometry or has insufficient headroom.' };
    const margin = radius*Math.tan(Math.acos(slopeCos));
    const center = support(p,0.05,0.2);
    const probes = [center,...[[radius,0],[-radius,0],[0,radius],[0,-radius]].map(([x,z]) => {
      const hit = support(p.clone().add(new THREE.Vector3(x,0,z)),margin+0.05,margin+0.2);
      return hit && center && hit.triangle.regionId === center.triangle.regionId && Math.abs(hit.height-center.height)<=margin+0.03 ? hit : null;
    })];
    // One missing outer probe tolerates a small hole; center support remains mandatory.
    if (!probes[0]?.triangle.regionId || probes.filter(Boolean).length<4) return { valid:false, reason:'Spawn needs a walkable region under its center and at least four support probes.' };
    return { valid:true, regionId:probes[0].triangle.regionId, reason:'Spawn valid.' };
  };
  let spawn = null, activeRegion = regions[0] || null;
  // Bounded, distributed attempts within the largest regions rather than the first tiny triangles.
  let attempts = 0;
  const largest = regions.slice(0,16);
  const ranked = room ? roomFloorRegions(largest) : largest;
  for (const region of ranked) {
    const middle = room && roomSpawnTriangle(region);
    if (middle) {
      attempts++;
      const p = spawnPoint(middle);
      if (validateSpawn(p).valid) { spawn=p; activeRegion=region; break; }
    }
    const stride = Math.max(1,Math.ceil(region.triangles.length/128));
    for (let i=0;i<region.triangles.length && attempts<512;i+=stride) {
      attempts++;
      const p = spawnPoint(region.triangles[i]);
      if (validateSpawn(p).valid) { spawn=p; activeRegion=region; break; }
    }
    if (spawn || attempts>=512) break;
  }
  // On sparse floors furniture can cover every triangle centre. Try
  // points inside the larger faces without moving an already valid start.
  if (!spawn) {
    let remaining = 96;
    outer: for (const region of ranked) {
      const stride = Math.max(1, Math.ceil(region.triangles.length / 128));
      for (let i = 0; i < region.triangles.length; i += stride) {
        const t = region.triangles[i];
        if (t.getArea() < .5) continue;
        for (const corner of [t.a, t.b, t.c]) {
          const p = spawnPoint(t, t.getMidpoint(new THREE.Vector3()).lerp(corner, .5));
          if (validateSpawn(p).regionId === region.id) {
            spawn = p;
            activeRegion = region;
            break outer;
          }
          if (--remaining === 0) break outer;
        }
      }
    }
  }
  return { detached, inputTriangles: count, triangles, candidates, regions, activeRegion, portals: portalPairs(entries, support, clear), area:regions.reduce((n,r)=>n+r.area,0), spawn, autoSpawn:spawn?.clone() || null,
    nearby, trianglesIn: query, clear, support, validateSpawn, wallBetween, cameraClearance, references, duplicates, filteredRegions, slopeCos, stepHeight,
    timings: { walkabilityMs, regionMs, colliderMs, totalMs:performance.now()-started }, comparisons };
}
// Orbit the original chase arm and aim point around the player's eyes.
// Pull in immediately at walls and ease back out as the player clears them.
export function chaseCamera(walk) {
  const full = Math.hypot(3.32, 4.1), direction = new THREE.Vector3();
  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const last = new THREE.Vector3(), angles = new THREE.Euler();
  let clearance, distance, lastYaw, lastPitch;
  return (camera, foot, dt, { yaw = 0, pitch = 0, firstPerson = false } = {}) => {
    eye.copy(foot).y += 1.48;
    if (firstPerson) {
      camera.position.copy(eye);
      camera.quaternion.setFromEuler(angles.set(pitch, -yaw, 0, 'YXZ'));
      lastYaw = undefined;
      return false;
    }
    if (yaw !== lastYaw || pitch !== lastPitch || !last.equals(foot)) {
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const up = Math.sin(pitch), flat = Math.cos(pitch);
      const back = 4.1 * flat + 3.32 * up;
      direction.set(-back * sin, 3.32 * flat - 4.1 * up, back * cos).divideScalar(full);
      const ahead = 1.5 * flat + .58 * up;
      target.set(ahead * sin, 1.5 * up - .58 * flat, -ahead * cos).add(eye);
      clearance = walk.cameraClearance(eye, direction, full);
      if (lastYaw === undefined || last.distanceToSquared(foot) > 4) distance = clearance;
      lastYaw = yaw;
      lastPitch = pitch;
      last.copy(foot);
    }
    distance = Math.min(clearance, distance + dt * 6);
    camera.position.copy(eye).addScaledVector(direction, distance);
    camera.lookAt(target);
    // If the camera has moved to eye level, keep the avatar out of the way.
    return distance > 2.35;
  };
}

export class WalkPlayer {
  constructor(data, pads = [], isEnabled = pad => pad.enabled) {
    this.data = data;
    this.position = data.spawn.clone();
    this.velocity = new THREE.Vector3();
    // Scratch space is local to this player, including during route simulation.
    this.contact = {
      center: new THREE.Vector3(), closest: new THREE.Vector3(),
      normal: new THREE.Vector3(), projected: new THREE.Vector3(),
    };
    this.pads = pads.filter(pad => pad.type === 'launchpad');
    this.isEnabled = isEnabled;
    this.latchedPads = new Set();
    this.launchVersion = 0;
    this.portalVersion = 0;
    this.respawn();
  }
  respawn(point = this.data.spawn) {
    this.respawnVersion = (this.respawnVersion || 0) + 1;
    this.position.copy(point).y += 0.35;
    this.velocity.set(0,0,0);
    this.grounded = false;
    this.climb = null;
    this.latchedPads.clear();
    this.lastPortal = null;
  }
  checkPads() {
    const { x, y, z } = this.position;
    let launch = false;
    for (const pad of this.pads) {
      const { id, position, size } = pad;
      // Leaving vertically is the launch itself. Only horizontal exit rearms it.
      const dx = (x - position[0]) / (size[0] / 2);
      const dz = (z - position[2]) / (size[2] / 2);
      if (dx * dx + dz * dz > 1) {
        this.latchedPads.delete(id);
        continue;
      }
      if (!this.grounded || this.latchedPads.has(id) || !this.isEnabled(pad)) continue;
      // Allow uneven ground without triggering a pad on a different floor.
      if (Math.abs(y - (position[1] - size[1] / 2)) > .25) continue;
      this.latchedPads.add(id);
      launch = true;
    }
    if (launch) {
      this.climb = null;
      this.grounded = false;
      this.velocity.y = launchSpeed;
      this.launchVersion++;
    }
  }
  step(dt, x=0, z=0, jump=false, sprinting=false) {
    if (jump && this.grounded) {
      this.climb = null;
      this.grounded = false;
      this.velocity.y = jumpSpeed;
    }
    const moving = Math.hypot(x,z)>0;
    // Static friction on a supported slope. Keep falling off unsupported edges.
    if (this.grounded && !moving && !this.climb && this.data.support(this.position,0.01,0.2)) {
      this.velocity.set(0,0,0);
      if (this.pads.length) this.checkPads();
      return;
    }
    // Probe across the capsule radius, but never move horizontally farther than speed*dt.
    // A step is a bounded, clearance-checked lift over several frames, not a position snap.
    if (this.grounded && moving && !this.climb && this.data.stepHeight>0) {
      const ahead = this.position.clone().add(new THREE.Vector3(x*(radius+0.08),0,z*(radius+0.08)));
      const hit = this.data.support(ahead,this.data.stepHeight+0.02,0.04);
      const rise = hit ? hit.height-this.position.y : 0;
      if (rise>0.025 && rise<=this.data.stepHeight+0.001) {
        const top = this.position.clone(); top.y=hit.height+0.005;
        const landing = ahead.clone(); landing.y=top.y;
        if (this.data.clear(top) && this.data.clear(landing)) this.climb = { y:top.y, time:0, x, z };
      }
    }
    if (this.climb && (!moving || this.climb.x*x+this.climb.z*z<0.5 || this.climb.time>0.6)) this.climb=null;
    const speed=sprinting && !this.climb ? sprintSpeed : 3;
    this.velocity.x=x*speed; this.velocity.z=z*speed;
    if (this.climb) {
      this.climb.time+=dt;
      const lift = Math.min(1.5*dt,Math.max(0,this.climb.y-this.position.y));
      const raised = this.position.clone(); raised.y+=lift;
      if (!this.data.clear(raised)) this.climb=null;
      else this.velocity.y=lift/dt;
    }
    if (!this.climb) this.velocity.y=Math.max(this.velocity.y-gravity*dt,-15);
    const previousFootY = this.position.y;
    this.position.addScaledVector(this.velocity,dt);
    this.grounded=false;
    const ts = this.data.nearby(this.position);
    const { center: c, closest, normal: n, projected } = this.contact;
    for (let pass = 0; pass < 4; pass++) {
      let corrected = false;
      for (const y of offsets) {
        c.copy(this.position).y += y;
        for (const t of ts) {
          // Test the current sphere after every correction. A nearby face can
          // become reachable part way through the same pass.
          if (t.walkBounds && t.walkBounds.distanceToPoint(c) >= radius) continue;
          t.closestPointToPoint(c,closest);
          const distance=n.subVectors(c,closest).length();
          if (distance >= radius || distance < 1e-8) continue;
          corrected = true;
          n.divideScalar(distance);
          let penetration=radius-distance+1e-5;
          const walkable=t.walkNormal.y>=this.data.slopeCos;
          // Prevent rounded feet from climbing steep faces or raised platform edges.
          // On a walkable face the center must project inside the triangle before it supports us.
          let overFace=false, planeY=-Infinity;
          if (walkable) {
            planeY=t.a.y-(t.walkNormal.x*(c.x-t.a.x)+t.walkNormal.z*(c.z-t.a.z))/t.walkNormal.y;
            overFace=t.containsPoint(projected.set(c.x,planeY,c.z));
          }
          // A fast landing can cross the floor by more than 3 cm in one tick.
          // A seam approached from above is not the side of a raised platform.
          if (n.y>0 && (!walkable || (!overFace && planeY>Math.max(previousFootY,this.position.y)+0.03))) {
            const horizontal=Math.hypot(n.x,n.z);
            if (horizontal>0.001) { n.y=0; n.divideScalar(horizontal); penetration/=horizontal; }
          }
          this.position.addScaledVector(n,penetration);
          c.addScaledVector(n,penetration);
          const inward=this.velocity.dot(n);
          if (inward<0) this.velocity.addScaledVector(n,-inward);
          if (walkable && n.y>=this.data.slopeCos) this.grounded=true;
        }
      }
      if (!corrected) break;
    }
    if (this.climb && this.position.y>=this.climb.y-0.001) {
      const floor=this.data.support(this.position,0.01,0.04);
      if (floor && Math.abs(floor.height-this.climb.y)<0.02) this.climb=null;
    }
    if (this.position.y < this.data.spawn.y-20) this.respawn();
    else if (moving && this.grounded && this.data.portals?.length && crossPortal(this)) return;
    else if (this.pads.length) this.checkPads();
  }
}
export function triangleOverlay(triangles, color, wireframe=false) {
  const positions = new Float32Array(triangles.length*9);
  triangles.forEach((t,i) => [t.a,t.b,t.c].forEach((p,j) => p.toArray(positions,i*9+j*3)));
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  return new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({ color, wireframe, side:THREE.DoubleSide, transparent:true, opacity:wireframe?0.45:0.35, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2 }));
}
