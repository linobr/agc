// Repair a simple level cut, or match a second upright capture after flipping
// the object. Work on copies, in metres relative to the chosen pivot. In
// particular, a UV seam is not a hole in the physical object.
import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh,
  MeshStandardMaterial, ShapeUtils, Vector2, Vector3 } from 'three';

const rimError = 'Choose a level cut through the sides with one continuous outer rim.';
const mismatch = 'The two side profiles do not match. Check the item, scale, cut and alignment.';
const yAxis = new Vector3(0,1,0);
const flat = p => new Vector2(p.x,p.z);
const mix = (a,b,t,p) => ({
  p:p ?? a.p.clone().lerp(b.p,t), n:a.n.clone().lerp(b.n,t).normalize(),
  uv:a.uv.clone().lerp(b.uv,t), color:a.color.clone().lerp(b.color,t),
});

function sizeOf(mesh) {
  const {position}=mesh.geometry.attributes;
  if (mesh.geometry.index || !position?.count || position.count%3 || position.count>120000)
    throw Error('Choose a smaller triangle selection.');
  const box=new Box3().setFromBufferAttribute(position);
  const {x,y,z}=box.getSize(new Vector3());
  const span=Math.max(x,z);
  if (!Number.isFinite(span+y) || Math.min(x,z)<=0) throw Error(rimError);
  return {span,height:y,min:box.min.y,mid:(box.min.y+box.max.y)/2,epsilon:span*1e-6};
}

// Keep the upper part of each capture. The second half is turned over around
// X before fitting. Interpolate the actual UVs and colours where the cut
// crosses a triangle, leaving even an asymmetric original pivot untouched.
function section(mesh,size,plane,cut=false,invert=false) {
  const {attributes:{position,normal,uv,color},groups}=mesh.geometry;
  const faces=[], edges=new Map(), weld=new Map(), materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
  const indices=new Uint16Array(position.count);
  if (Array.isArray(mesh.material))
    for (const group of groups) indices.fill(group.materialIndex,group.start,group.start+group.count);
  const vertex=i=>({
    p:new Vector3().fromBufferAttribute(position,i),
    n:normal ? new Vector3().fromBufferAttribute(normal,i) : new Vector3(),
    uv:uv ? new Vector2().fromBufferAttribute(uv,i) : new Vector2(),
    color:color ? new Vector3().fromBufferAttribute(color,i) : new Vector3(1,1,1),
  });
  const rim=point=>{
    if (Math.abs(point.y-plane)>size.epsilon) return point;
    point.y=plane;
    const key=Math.round(point.x/size.epsilon)+','+Math.round(point.z/size.epsilon);
    if (!weld.has(key)) weld.set(key,point);
    return weld.get(key);
  };
  function emit(a,b,c,mat) {
    if (a.p===b.p || b.p===c.p || a.p===c.p) return;
    const triangle=[a,b,c];
    faces.push({triangle,mat});
    for (let i=0;i<3;i++) {
      const u=triangle[i].p,v=triangle[(i+1)%3].p;
      if (u.y!==plane || v.y!==plane) continue;
      if (!edges.has(u)) edges.set(u,new Set());
      if (!edges.has(v)) edges.set(v,new Set());
      if (edges.get(u).has(v)) {
        edges.get(u).delete(v);
        edges.get(v).delete(u);
      } else {
        edges.get(u).add(v);
        edges.get(v).add(u);
      }
    }
  }
  for (let i=0;i<position.count;i+=3) {
    if (cut && Math.max(position.getY(i),position.getY(i+1),position.getY(i+2))<=plane+size.epsilon) continue;
    const vertices=[vertex(i),vertex(i+1),vertex(i+2)], poly=[];
    if (!normal) {
      const [a,b,c]=vertices;
      const n=b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p)).normalize();
      for (const v of vertices) v.n.copy(n);
    }
    for (const v of vertices) {
      if (invert) { v.p.z*=-1; v.n.z*=-1; v.n.y*=-1; }
      v.p=rim(v.p);
    }
    for (let j=0;j<3;j++) {
      const a=vertices[j], b=vertices[(j+1)%3];
      if (!cut || a.p.y>=plane) poly.push(a);
      if (cut && (a.p.y-plane)*(b.p.y-plane)<0) {
        const v=mix(a,b,(plane-a.p.y)/(b.p.y-a.p.y));
        v.p=rim(v.p);
        poly.push(v);
      }
    }
    for (let j=2;j<poly.length;j++) emit(poly[0],poly[j-1],poly[j],materials[indices[i]]);
  }
  // A shared position can be used by multiple faces with distinct textures.
  // Trace only edges used once. Branches indicate an ambiguous cut.
  for (const [v,next] of edges) {
    if (!next.size) edges.delete(v);
    else if (next.size!==2) throw Error(rimError);
  }
  if (!edges.size) throw Error(cut?rimError:'No open base found. This item may already have an underside.');
  if (edges.size>8192) throw Error('The rim is too detailed. Choose a smaller area.');
  const rings=[];
  while (edges.size) {
    const start=edges.keys().next().value, points=[];
    let current=start, prev;
    do {
      points.push(current);
      const next=[...edges.get(current)].find(p=>p!==prev);
      edges.delete(current);
      prev=current;
      current=next;
    } while(current!==start);
    const area=ShapeUtils.area(points.map(flat));
    if (Math.abs(area)<size.epsilon**2 || rings.length>=32) throw Error(rimError);
    if (area<0) points.reverse();
    rings.push({points,area:Math.abs(area)});
  }
  rings.sort((a,b)=>b.area-a.area);
  for (const hole of rings.slice(1)) {
    const {x,z}=hole.points[0];
    let inside=false;
    const outer=rings[0].points;
    for (let i=0,j=outer.length-1;i<outer.length;j=i++) {
      const a=outer[i], b=outer[j];
      if ((a.z>z)!==(b.z>z) && x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x) inside=!inside;
    }
    if (!inside) throw Error(rimError);
  }
  return {faces,rings};
}

// UVs and materials continue to belong to their originating triangles.
// Split a seam edge when the other scan sampled it at a different density.
function assemble(parts,metadata) {
  const g=new BufferGeometry(), materials=[], pos=[], normals=[], uv=[], colors=[];
  function emit(a,b,c,mat) {
    if (!mat) throw Error('Missing item material.');
    if (pos.length>=360000) throw Error('The combined item exceeds 40,000 triangles. Use a smaller selection.');
    let index=materials.indexOf(mat);
    if (index===-1) index=materials.push(mat)-1;
    if (g.groups.at(-1)?.materialIndex!==index) g.addGroup(pos.length/3,0,index);
    g.groups.at(-1).count+=3;
    for (const v of [a,b,c]) {
      pos.push(v.p.x,v.p.y,v.p.z);
      normals.push(v.n.x,v.n.y,v.n.z);
      uv.push(v.uv.x,v.uv.y);
      colors.push(v.color.x,v.color.y,v.color.z);
    }
  }
  for (const {faces,splits} of parts) for (const {triangle,mat} of faces) {
    const i=splits ? triangle.findIndex(({p},j)=>{
      const q=triangle[(j+1)%3].p;
      return splits.get(p)?.to===q || splits.get(q)?.to===p;
    }) : -1;
    if (i<0) { emit(...triangle,mat); continue; }
    const a=triangle[i], b=triangle[(i+1)%3], c=triangle[(i+2)%3];
    let prev=a;
    const insert=splits.get(a.p)?.to===b.p ? splits.get(a.p).extra :
      splits.get(b.p).extra.map(({t,p})=>({t:1-t,p})).reverse();
    for (const {t,p} of insert) {
      const v=mix(a,b,t,p);
      emit(prev,v,c,mat);
      prev=v;
    }
    emit(prev,b,c,mat);
  }
  for (const [name,data,size] of [['position',pos,3],['normal',normals,3],['uv',uv,2],['color',colors,3]])
    g.setAttribute(name,new Float32BufferAttribute(data,size));
  g.computeBoundingBox();
  const result=new Mesh(g,materials);
  result.userData.underside=metadata;
  return result;
}

export function addUnderside(mesh) {
  const size=sizeOf(mesh), part=section(mesh,size,size.min);
  const [outer,...holes]=part.rings;
  // Reject an isolated crack in an otherwise closed base.
  const extent=new Box3().setFromPoints(outer.points).getSize(new Vector3());
  if (Math.max(extent.x,extent.z)<size.span*.5) throw Error(rimError);
  const triangles=ShapeUtils.triangulateShape(outer.points.map(flat),holes.map(h=>h.points.map(flat)));
  const points=part.rings.flatMap(r=>r.points);
  const area=triangles.reduce((sum,tri)=>sum+ShapeUtils.area(tri.map(i=>flat(points[i]))),0);
  const expected=outer.area-holes.reduce((s,h)=>s+h.area,0);
  if (expected<=0 || Math.abs(expected-area)>expected*1e-5) throw Error(rimError);
  const mat=new MeshStandardMaterial({color:0x91a5ab,roughness:.88,side:DoubleSide});
  mat.name='Generated underside';
  const surface=(p,n)=>({p,n,uv:new Vector2(),color:new Vector3(1,1,1)});
  const depth=size.height<=size.epsilon ? .04*size.span : 0;
  const below=p=>new Vector3(p.x,size.min-depth,p.z);
  // A flat patch needs a small wall to keep the two faces apart.
  if (depth) for (const ring of part.rings) {
    const rim=ring===outer?ring.points:ring.points.slice().reverse();
    rim.forEach((a,i)=>{
      const b=rim[(i+1)%rim.length], n=b.clone().sub(a).cross(yAxis).negate().normalize();
      const [u,v,w,r]=[a,b,below(b),below(a)].map(p=>surface(p,n));
      part.faces.push({mat,triangle:[u,v,w]},{mat,triangle:[u,w,r]});
    });
  }
  const down=new Vector3(0,-1,0);
  for (const tri of triangles) part.faces.push({mat,triangle:tri.map(i=>surface(below(points[i]),down))});
  return assemble([part],{mode:'generated',depth});
}

// A rim is parameterised by distance, so the two meshes do not have to use
// the same number of edges or the same starting vertex.
function path({points}) {
  const next=i=>points[(i+1)%points.length];
  let length=0;
  const at=points.map((p,i)=>{
    const s=length;
    length+=p.distanceTo(next(i));
    return s;
  });
  at.push(length);
  for (let i=0;i<at.length;i++) at[i]/=length;
  function locate(u) {
    u-=Math.floor(u);
    let i=0, end=points.length;
    while (end-i>1) {
      const m=(i+end)>>1;
      if (at[m]<=u) i=m;
      else end=m;
    }
    const a=points[i], b=next(i), t=(u-at[i])/(at[i+1]-at[i]);
    return {a,b,t,p:a.clone().lerp(b,t)};
  }
  function closest(p) {
    let best=Infinity, u=0;
    points.forEach((a,i)=>{
      const edge=next(i).clone().sub(a);
      const t=Math.min(1,Math.max(0,p.clone().sub(a).dot(edge)/edge.lengthSq()));
      const d=edge.multiplyScalar(t).add(a).distanceToSquared(p);
      if (d<best) { best=d; u=at[i]+t*(at[i+1]-at[i]); }
    });
    return u;
  }
  return {points,at,locate,closest};
}

// Match equally spaced samples along the outside edge. For each possible
// starting point, solve the rigid 2D rotation and offset (never rescale).
function registration(first,second,span) {
  const count=180;
  if (first.length!==second.length) throw Error(mismatch);
  const rim=path(first[0]), other=path(second[0]);
  // Interior holes can disambiguate a rotationally symmetric outside edge.
  const centerOf=ring=>{
    const curve=path(ring), center=new Vector3();
    for (let i=0;i<64;i++) center.add(curve.locate(i/64).p);
    return center.divideScalar(64);
  };
  const inner=first.slice(1).map(centerOf), holes=second.slice(1).map(centerOf);
  const samples=Array.from({length:count},(_,i)=>rim.locate(i/count).p);
  const center=samples.reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(count);
  for (const p of samples) p.sub(center);
  // Independent tessellations almost never begin at exactly the same place.
  // Search for a coarse starting segment, then refine within a fraction of it.
  function match(shift) {
    const points=samples.map((_,i)=>other.locate((i+shift)/count).p);
    const c=points.reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(count);
    let dot=0,cross=0,energy=0;
    for (let i=0;i<count;i++) {
      const p=samples[i], q=points[i].sub(c);
      dot+=p.x*q.x+p.z*q.z;
      cross+=p.x*q.z-p.z*q.x;
      energy+=p.x*p.x+p.z*p.z+q.x*q.x+q.z*q.z;
    }
    const angle=Math.atan2(cross,dot);
    const offset=center.clone().sub(c.applyAxisAngle(yAxis,angle));
    let residual=Math.max(0,energy-2*Math.hypot(cross,dot))/count;
    for (const point of holes) {
      const p=point.clone().applyAxisAngle(yAxis,angle).add(offset);
      residual+=Math.min(...inner.map(q=>p.distanceToSquared(q)))/holes.length;
    }
    return {angle,shift,error:Math.sqrt(residual),offset};
  }
  let best=match(0);
  for (let i=1;i<count;i++) {
    const fit=match(i);
    // Resolve equivalent symmetries using the smallest correction.
    if (fit.error<best.error-span*1e-5 ||
        Math.abs(fit.error-best.error)<=span*1e-5 && Math.abs(fit.angle)<Math.abs(best.angle))
      best=fit;
  }
  for (let step=.5;step>1e-6;step/=2) {
    const range=[match(best.shift-step),match(best.shift+step)];
    for (const candidate of range) if (candidate.error<best.error) best=candidate;
  }
  return best;
}

function joinRims(top,bottom,span) {
  const remaining=new Set(bottom.rings), tolerance=span*1e-5;
  let max=0;
  function insert(part,{a,b,t,p}) {
    if (!part.splits) part.splits=new Map();
    if (!part.splits.has(a)) part.splits.set(a,{to:b,extra:[]});
    part.splits.get(a).extra.push({t,p});
  }
  for (const outer of top.rings) {
    const a=path(outer);
    let best;
    for (const other of remaining) {
      const b=path(other);
      const start=b.closest(a.points[0]);
      const distance=b.locate(start).p.distanceTo(a.points[0]);
      if (!best || distance<best.distance) best={other,b,start,distance};
    }
    const {b,start,other}=best;
    remaining.delete(other);
    // Split both sets of boundary triangles at the union of seam samples.
    // Keep the upper silhouette, including the real outline of every hole.
    a.points.forEach((p,i)=>{
      const edge=b.locate(a.at[i]+start);
      max=Math.max(max,p.distanceTo(edge.p));
      if (Math.min(edge.p.distanceTo(edge.a),edge.p.distanceTo(edge.b))>tolerance)
        insert(bottom,{...edge,p});
    });
    b.points.forEach((p,i)=>{
      const edge=a.locate(b.at[i]-start);
      max=Math.max(max,p.distanceTo(edge.p));
      if (max>span*.045) throw Error(mismatch);
      if (edge.p.distanceTo(edge.a)<=tolerance) p.copy(edge.a);
      else if (edge.p.distanceTo(edge.b)<=tolerance) p.copy(edge.b);
      else { p.copy(edge.p); insert(top,{...edge,p}); }
    });
  }
  for (const part of [top,bottom]) for (const {extra} of part.splits?.values()??[]) extra.sort((a,b)=>a.t-b.t);
  return max;
}

export function alignUnderside(mesh,second,{yaw=0,x=0,y=0,z=0}={}) {
  const a=sizeOf(mesh), b=sizeOf(second);
  if (![yaw,x,y,z].every(Number.isFinite) || Math.min(a.height,b.height)<=a.epsilon || Math.abs(y)>=b.height/2)
    throw Error('Both scans must show the same side band. Check the vertical offset.');
  const top=section(mesh,a,a.mid,true), bottom=section(second,b,b.mid+y,true,true);
  const fit=registration(top.rings,bottom.rings,a.span);
  const angle=fit.angle+yaw*Math.PI/180;
  const offset=new Vector3(fit.offset.x+x,a.mid+b.mid+y,fit.offset.z+z);
  // Normals may differ even when the seam positions are identical.
  const points=new Set(), normals=new Set();
  for (const {triangle} of bottom.faces) for (const {p,n} of triangle) {
    if (!points.has(p)) {
      points.add(p);
      p.y*=-1;
      p.applyAxisAngle(yAxis,angle).add(offset);
    }
    if (!normals.has(n)) n.applyAxisAngle(yAxis,angle);
    normals.add(n);
  }
  const error=joinRims(top,bottom,a.span);
  return assemble([top,bottom],{
    mode:'aligned',yaw:angle*180/Math.PI,x:offset.x,y:offset.y,z:offset.z,error,
  });
}
