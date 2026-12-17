import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { containsKey } from './prompt-plan.mjs';

import { browserVisionReady, detectBrowser } from './browser-vision.js';

const size = 800;
export const localEditor = () => ['localhost','127.0.0.1','[::1]'].includes(location.hostname) &&
  /^https?:$/.test(location.protocol);

export async function nativeReady(signal) {
  if (!localEditor()) return false;
  try {
    const r = await fetch('/agc/api/vision', { signal, cache:'no-store', redirect:'error', credentials:'omit' });
    return r.ok && (await r.json()).available === true;
  } catch { return false; }
}

export async function visionSource(signal, purpose='named') {
  if (await nativeReady(signal)) return 'local';
  return !signal?.aborted && await browserVisionReady(purpose) ? 'browser' : null;
}

export async function visionReady(signal) {
  return !!await visionSource(signal);
}

// The render contains just the imported scan. Never include editor UI, gameplay,
// other models, the file name, a key, or the user's chat history.
export function makeViews(root, current, single = false, spawn = null) {
  root.updateWorldMatrix(true, true);
  const bounds = new T.Box3().setFromObject(root, true);
  const center = bounds.getCenter(new T.Vector3()), extent = bounds.getSize(new T.Vector3());
  const length = Math.max(...extent.toArray());
  if (!Number.isFinite(length) || length < 1e-6) throw Error('No visible scan surface.');
  const scene = new T.Scene();
  root.traverseVisible(obj => {
    if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh) return;
    const mesh = new T.Mesh(obj.geometry, obj.material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(obj.matrixWorld);
    scene.add(mesh);
  });
  const key = new T.DirectionalLight(0xfff8ea, 1.57);
  key.position.set(-2,5,2);
  scene.add(new T.HemisphereLight(0xffffff, 0xddddef, 1.96), key);
  const views = [];
  const renderer = new T.WebGLRenderer({antialias:true, preserveDrawingBuffer:true});
  try {
    renderer.setSize(size,size,false);
    renderer.setClearColor(0xe9efec);
    const capture = camera => {
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      renderer.render(scene,camera);
      const url = renderer.domElement.toDataURL('image/png');
      if (!url.startsWith('data:image/png;base64,')) throw Error('Could not render the scan.');
      views.push({url,camera});
    };
    if (spawn) {
      // An overhead render of a room can be nothing more than its ceiling.
      // Four overlapping views look around from the actual player start.
      for (let i=0;i<4;i++) {
        const camera = new T.PerspectiveCamera(105,1,.04,Math.max(50,length*3));
        camera.position.copy(spawn);
        camera.position.y += 1.48;
        camera.rotation.order='YXZ';
        camera.rotation.y=-i*Math.PI/2;
        camera.rotation.x=-.18;
        capture(camera);
      }
    } else if (single) {
      const camera = current.clone();
      if (camera.aspect < 1) camera.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov)/2) * camera.aspect));
      camera.aspect = 1;
      capture(camera);
    } else {
      for (const [x,y,z,f] of [[0,1,0,1.09],[.12,1,.64,1.09],[-.3,1,-.4,1.30]]) {
        const w = length*f/2;
        const camera = new T.OrthographicCamera(-w,w,w,-w,length*.001,length*6);
        camera.position.set(x,y,z).normalize().multiplyScalar(length*2.5).add(center);
        if (!x && !z) camera.up.set(0,0,-1);
        camera.lookAt(center);
        capture(camera);
      }
    }
    return views;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

// Build once for repeated probes, not for a single tap. Indirect storage
// leaves the index order used for scan cleanup and collision proxies intact.
const probeTrees = new WeakMap();
function probe(ray, root, work) {
  const hits = [];
  let budget = 600000;
  root.traverseVisible(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !ray.layers.test(o.layers)) return;
    const g = o.geometry, n = (g.index || g.attributes.position).count / 3;
    if (n >= 5000 && n <= budget && !g.morphAttributes.position && !g.groups.length) {
      budget -= n;
      let record = probeTrees.get(g);
      if (!record || record.position !== g.attributes.position || record.version !== g.attributes.position.version ||
          record.index !== g.index || record.indexVersion !== g.index?.version ||
          record.start !== g.drawRange.start || record.count !== g.drawRange.count) {
        record = { position:g.attributes.position, version:g.attributes.position.version, index:g.index,
          indexVersion:g.index?.version, start:g.drawRange.start, count:g.drawRange.count };
        probeTrees.set(g, record);
      } else if (record.tree === undefined) {
        try { record.tree = new MeshBVH(g, { indirect:true, setBoundingBox:false }); }
        catch { record.tree = null; }
      }
      if (record.tree) return record.tree.raycastObject3D(o,ray,hits);
    }
    if (work) work.remaining -= n;
    o.raycast(ray,hits);
  });
  return hits.sort((a,b) => a.distance-b.distance);
}

function surface(root, camera, box, u, v, work) {
  const [l,t,r,b] = box, ray = new T.Raycaster();
  const x = 2*u-1, y = 1-2*v;
  ray.setFromCamera(new T.Vector2(x,y),camera);
  const hit = probe(ray,root,work).find(i => {
    if (!i.face) return false;
    const m=i.object.material;
    if (!(Array.isArray(m)?m[i.face.materialIndex]:m)?.visible) return false;
    return Math.abs(i.point.clone().project(camera).z)<=1;
  });
  if (!hit) return;
  const depth = hit.point.clone().project(camera).z;
  const diameter = hit.point.distanceTo(new T.Vector3(x+2*Math.max(r-l,b-t),y,depth).unproject(camera));
  const normal = hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld));
  if (!Number.isFinite(diameter) || diameter <= 0) return;
  if (normal.dot(ray.ray.direction)>0) normal.negate();
  return { point:hit.point, normal, diameter, box };
}

export function locate(root, view, box, work) {
  if (!view || !Array.isArray(box) || box.length !== 4 || !box.every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
  const [l,t,r,b] = box;
  if (l>=r || t>=b) return;
  const u = (l+r)/2, v = (t+b)/2;
  const center = surface(root,view.camera,box,u,v,work);
  // Manual taps are exact. A detector's box, however, can centre on a
  // hole or the tabletop behind a hollow object. Look for a consistent
  // foreground surface on at least three sides before adjusting its mark.
  if (!work || work.remaining <= 0) return center;
  const samples = [];
  const forward = view.camera.getWorldDirection(new T.Vector3());
  let misses = 0;
  for (const [dx,dy] of [[.24,0],[-.24,0],[0,.24],[0,-.24]]) {
    const anchor = [u+dx*(r-l),v+dy*(b-t)];
    const hit = surface(root,view.camera,box,...anchor,work);
    const delta = hit && center && hit.point.clone().sub(center.point);
    if (hit && (!center || delta.dot(forward)<0 && hit.normal.dot(delta) > .025*hit.diameter))
      samples.push({...hit,anchor});
    else if (++misses === 2) return center;
    if (work.remaining <= 0) return center;
  }
  for (const hit of samples) {
    const support = samples.filter(other =>
      hit.normal.dot(other.normal) > .65 &&
      Math.abs(hit.normal.dot(other.point.clone().sub(hit.point))) < .06*hit.diameter);
    if (support.length >= 3) {
      // A different view may land on the opposite rim. Group by the box
      // centre at this depth, while the actual pick stays on the mesh.
      const z = hit.point.clone().project(view.camera).z;
      hit.cluster = new T.Vector3(2*u-1,1-2*v,z).unproject(view.camera);
      return hit;
    }
  }
  return center;
}

// Cluster in 3D, not by name alone. A second view of a different chair
// must never count as corroboration for the first one.
export function matchViews(root, views, results) {
  const groups = [];
  const distance = (a,b) => (a.cluster ?? a.point).distanceTo(b.cluster ?? b.point);
  // Bound optional probes on meshes where the spatial index cannot be used.
  const work = { remaining: 1000000 };
  for (const r of results.slice(0,60)) {
    if (!Number.isInteger(r?.view) || typeof r.label !== 'string' ||
        !Number.isFinite(r.score) || r.score <= 0 || r.score > 1) continue;
    const label = r.label.replace(/[\u0000-\u001f<>]/g,' ').trim().slice(0,80);
    if (!label || containsKey(label)) continue;
    const hit = locate(root, views[r.view], r.box, work);
    if (!hit) continue;
    const pick = { ...hit, view:r.view, label, score:r.score };
    const group = groups.find(g=>g.every(other =>
      other.label.toLowerCase() === label.toLowerCase() &&
      distance(other,pick) < .32*Math.min(other.diameter,pick.diameter) &&
      Math.max(other.diameter,pick.diameter) < 2*Math.min(other.diameter,pick.diameter)));
    if (!group) groups.push([pick]);
    else {
      const same = group.findIndex(o=>o.view===pick.view);
      if (same === -1) group.push(pick);
      else if (group[same].score < pick.score) group[same] = pick;
    }
  }
  return groups.map(group=>{
    const cost = p => group.reduce((sum,o)=>sum+distance(o,p),0);
    const best = group.sort((a,b)=>cost(a)-cost(b) || b.score-a.score)[0];
    return {...best, count:group.length};
  }).sort((a,b)=>b.count-a.count || b.score-a.score).slice(0,16);
}

export async function findInScan(root, views, query, signal, source='local', onProgress) {
  if (containsKey(query)) throw Error('Only enter an object name here.');
  if (source==='browser') {
    const results = await detectBrowser(views,query,signal,onProgress);
    signal?.throwIfAborted();
    return matchViews(root,views,results);
  }
  if (!localEditor()) throw Error('Enable browser recognition or mark the item by hand.');
  const response = await fetch('/agc/api/vision', {
    method:'POST', signal, headers:{'Content-Type':'application/json'},
    referrerPolicy:'no-referrer', redirect:'error', credentials:'omit',
    body:JSON.stringify({query,images:views.map(v=>v.url.split(',')[1])}),
  });
  if (response.status === 429) throw Error('Another scan is being analysed. Try again shortly.');
  if (response.status === 504) throw Error('Analysis timed out. Zoom in and try Current view.');
  if (!response.ok) throw Error('Could not analyse this scan. Check the local model setup or tap the image.');
  const data = await response.json();
  if (!Array.isArray(data.results)) throw Error('The scan service did not return any results.');
  return matchViews(root,views,data.results);
}
