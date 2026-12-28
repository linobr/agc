import { Vector3, Triangle, Matrix3, Matrix4, BufferGeometry, Float32BufferAttribute, Mesh, Box3 } from 'three';

// All decisions are in the imported file's metres. In particular the editor
// may have automatically inflated a small tabletop scene to a 40 m map.
const axes = ['x','y','z'];
const key = v => axes.map(a => Math.round(v[a]*1e6)).join('/');
const limit = 'Zoom in and mark a smaller area, or simplify the scan first.';
const empty = 'No separate surface here. Mark the top of an object above its support.';
const eps = 1e-6;

function surfaces(root, mark, radius) {
  root.updateWorldMatrix(true,true);
  const inverse = root.matrixWorld.clone().invert();
  const faces = [], levels = new Map(), point = new Vector3();
  let work = 0;
  root.traverseVisible(node=>{
    if (!node.isMesh || node.isSkinnedMesh || node.isInstancedMesh) return;
    const g=node.geometry, pos=g.attributes.position;
    const matrix=new Matrix4().multiplyMatrices(inverse,node.matrixWorld);
    const normal=new Matrix3().getNormalMatrix(matrix);
    const reflect=matrix.determinant()<0;
    const count=(g.index || pos).count;
    const end=Math.min(count,g.drawRange.start+g.drawRange.count);
    if ((work+=end/3)>2500000) throw Error(limit);
    const tri=new Triangle();
    let group=0;
    for(let i=g.drawRange.start;i+2<end;i+=3) {
      const ids=[i,i+1,i+2].map(j=>g.index?g.index.getX(j):j);
      if (reflect) [ids[1],ids[2]]=[ids[2],ids[1]];
      const {a,b,c}=tri;
      a.fromBufferAttribute(pos,ids[0]).applyMatrix4(matrix);
      b.fromBufferAttribute(pos,ids[1]).applyMatrix4(matrix);
      c.fromBufferAttribute(pos,ids[2]).applyMatrix4(matrix);
      if(mark && tri.closestPointToPoint(mark,point).distanceToSquared(mark)>radius*radius) continue;
      const area=tri.getArea();
      if(!(area>1e-13)) continue;
      while (group<g.groups.length && g.groups[group].start+g.groups[group].count<=i) group++;
      const mat=Array.isArray(node.material)?node.material[g.groups[group]?.materialIndex]:node.material;
      if (!mat?.visible) continue;
      const min=Math.min(a.y,b.y,c.y), max=Math.max(a.y,b.y,c.y);
      // Large, approximately level surfaces vote by projected area, not by
      // triangle count. A densely tessellated spinner must not win this vote.
      if (max-min<.0003) {
        const y=Math.round((a.y+b.y+c.y)/3*10000)/10000;
        levels.set(y,(levels.get(y)||0)+area);
      }
      if(faces.length>=100000) throw Error(limit);
      faces.push({v:[a.clone(),b.clone(),c.clone()],min,max,ids,normal,mat,g,node,area});
    }
  });
  if(!faces.length) throw Error(empty);
  // Prefer a broad shelf above a much larger room floor. A tiny flat top
  // on the selected object should not displace its supporting surface.
  const candidates=[...levels].filter(([y])=>!mark || y<=mark.y+.00006)
    .sort(([a,aa],[b,bb])=>bb-aa || b-a);
  const mainArea=candidates[0]?.[1] || 0;
  const support=candidates.filter(([,area])=>area>=Math.min(.12,mainArea*.2))
    .sort(([a],[b])=>b-a)[0]?.[0];
  return {faces,support};
}

// Weld coincident positions across UV seams without altering the input index.
// Do not connect otherwise separate objects via shared vertices on the table.
function components(faces, plane, mark) {
  const parent=new Map(), points=new Map();
  function find(face) {
    let r=face;
    while(parent.has(r)) r=parent.get(r);
    while(face!==r) {const n=parent.get(face);parent.set(face,r);face=n;}
    return r;
  }
  const above=faces.filter(f=>f.max>plane+eps && f.min>=plane-.0004);
  for(const f of above) for(const v of f.v) {
    if(v.y<=plane+eps) continue;
    const id=key(v), old=points.get(id);
    if(old) {
      const a=find(f), b=find(old);
      if(a!==b) parent.set(a,b);
    } else points.set(id,f);
  }
  const groups=new Map(), tri=new Triangle(), p=new Vector3();
  for(const f of above) {
    const r=find(f);
    if(!groups.has(r)) groups.set(r,{faces:[],area:0,distance:Infinity});
    const part=groups.get(r);
    part.faces.push(f);
    part.area+=f.area;
    if(mark) part.distance=Math.min(part.distance,tri.set(...f.v).closestPointToPoint(mark,p).distanceTo(mark));
  }
  return [...groups.values()].filter(g=>g.faces.length>=2).sort((a,b)=>
    mark ? a.distance-b.distance : b.area-a.area);
}

// A bearing is an internal circular opening on the top. Fit its centre from
// boundary samples before any asymmetric crop. Use the area centroid to
// distinguish a central bearing from satellite cutouts.
function bearing(faces,bounds) {
  const edges=new Map(), coords=new Map(), centroid=new Vector3();
  const top=bounds.max.y, size=bounds.getSize(new Vector3());
  const span=Math.max(size.x,size.z);
  let area=0;
  for(const f of faces) {
    if(f.min<top-Math.max(.00002,size.y*.01)) continue;
    area+=f.area;
    for(let i=0;i<3;i++) {
      const v=f.v[i], a=key(v), b=key(f.v[(i+1)%3]);
      centroid.addScaledVector(v,f.area/3);
      const id=a<b?a+'|'+b:b+'|'+a;
      coords.set(a,v);
      if(edges.has(id)) edges.delete(id); else edges.set(id,[a,b]);
    }
  }
  if(!area) return null;
  centroid.divideScalar(area);
  const adjacent=new Map();
  for(const [a,b] of edges.values()) for(const [u,v] of [[a,b],[b,a]]) {
    if(!adjacent.has(u)) adjacent.set(u,[]);
    adjacent.get(u).push(v);
  }
  let best=null, distance=span*.2;
  const seen=new Set();
  for(const start of adjacent.keys()) {
    if(seen.has(start)) continue;
    const list=[],stack=[start];
    let loop=true;
    while(stack.length) {
      const id=stack.pop();
      if(seen.has(id)) continue;
      seen.add(id);
      const near=adjacent.get(id);
      if(near.length!==2) loop=false;
      stack.push(...near);
      list.push(coords.get(id));
    }
    if(!loop || list.length<6) continue;
    const c=new Box3().setFromPoints(list).getCenter(new Vector3());
    const r=list.map(v=>v.distanceTo(c));
    const max=Math.max(...r);
    if(max>span*.28 || Math.min(...r)<max*.9 || c.distanceTo(centroid)>=distance) continue;
    distance=c.distanceTo(centroid);
    best=c;
  }
  return best;
}

export function suggestItem(root, pick) {
  root.updateWorldMatrix(true,true);
  const mark=pick && root.worldToLocal(pick.point.clone());
  const radius=pick?Math.max(.025,pick.diameter/root.getWorldScale(new Vector3()).x*1.65):Infinity;
  const {faces,support}=surfaces(root,mark,radius);
  let floor=Infinity;
  for(const f of faces) floor=Math.min(f.min,floor);
  const plane=support??floor-.0001;
  // An empty pick on the support must never fall back to the entire table.
  const [part]=components(faces,plane,mark);
  if(!part || mark && part.distance>radius*.35) throw Error(empty);
  if(part.faces.length>40000) throw Error(limit);
  const bounds=new Box3();
  for(const f of part.faces) for(const v of f.v) bounds.expandByPoint(v);
  // Keep a measured bottom on a closed, detached mesh. A flat table can
  // share positions and UV seams, so require the same instance, downward
  // winding and a complete perimeter match to the picked component.
  const rim=new Map();
  for(const f of part.faces) for(const v of f.v) if(Math.abs(v.y-plane)<.00006) {
    if(!rim.has(f.node)) rim.set(f.node,new Set());
    rim.get(f.node).add(key(v));
  }
  for(const f of faces) {
    if(!rim.has(f.node) || f.max>plane+eps || f.min<plane-.00006) continue;
    if(f.v.every(v=>rim.get(f.node).has(key(v))) &&
        new Triangle(...f.v).getNormal(new Vector3()).y<-.99) part.faces.push(f);
  }
  if(part.faces.length>40000) throw Error(limit);
  bounds.min.y=Math.max(plane,bounds.min.y);
  const center=bounds.getCenter(new Vector3());
  const hole=bearing(part.faces,bounds);
  if(hole) center.set(hole.x,center.y,hole.z);
  const span=bounds.getSize(new Vector3());
  if(span.x<eps || span.z<eps) throw Error(empty);
  return {faces:part.faces,bounds,pivot:center,hasBearing:!!hole,plane};
}

function sample(f,i) {
  const {normal,uv,color}=f.g.attributes, j=f.ids[i];
  const get=(attr,n)=>Array.from({length:n},(_,k)=>attr.getComponent(j,k));
  const n=normal?new Vector3().fromBufferAttribute(normal,j).applyNormalMatrix(f.normal):new Triangle(...f.v).getNormal(new Vector3());
  return [...f.v[i].toArray(),...n.toArray(),...(uv?get(uv,2):[0,0]),...(color && f.mat.vertexColors?get(color,3):[1,1,1])];
}

// Clip edges rather than deleting whole triangles. Interpolate UVs, colours
// and normals at each newly cut vertex, even on a shared texture atlas.
function clip(loop, axis, bound, sign) {
  const result=[];
  for(let j=0;j<loop.length;j++) {
    const a=loop[j], b=loop[(j+1)%loop.length];
    const x=sign*(a[axis]-bound),y=sign*(b[axis]-bound);
    if(x>=0) result.push(a);
    if(x*y<0) result.push(a.map((v,k)=>v+(b[k]-v)*x/(x-y)));
  }
  return result;
}

export function cutItem(selection,bounds=selection.bounds,pivot=selection.pivot) {
  const data=[], mats=[], geometry=new BufferGeometry();
  const groups=new Map();
  for(const f of selection.faces) {
    if(!groups.has(f.mat)) groups.set(f.mat,[]);
    groups.get(f.mat).push(f);
  }
  const tri=new Triangle();
  for(const [mat,faces] of groups) {
    const start=data.length;
    for(const f of faces) {
      let loop=f.v.map((_,i)=>sample(f,i));
      for(const [i,a] of axes.entries()) {
        loop=clip(loop,i,bounds.min[a],1);
        loop=clip(loop,i,bounds.max[a],-1);
      }
      for(let j=1;j<loop.length-1;j++) {
        const row=[loop[0],loop[j],loop[j+1]];
        tri.a.fromArray(row[0]);tri.b.fromArray(row[1]);tri.c.fromArray(row[2]);
        if(tri.getArea()<1e-13) continue;
        for(const v of row) {
          data.push([v[0]-pivot.x,v[1]-pivot.y,v[2]-pivot.z,...v.slice(3)]);
        }
        if(data.length>120000) throw Error(limit);
      }
    }
    if(data.length>start) {
      geometry.addGroup(start,data.length-start,mats.length);
      mats.push(mat);
    }
  }
  if(!data.length) throw Error('Empty cut. Move the edges back or reset the selection.');
  for(const [key,start,n] of [['position',0,3],['normal',3,3],['uv',6,2],['color',8,3]]) {
    geometry.setAttribute(key,new Float32BufferAttribute(data.flatMap(v=>v.slice(start,start+n)),n));
  }
  geometry.normalizeNormals();
  geometry.computeBoundingBox();
  return new Mesh(geometry,mats);
}
