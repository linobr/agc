import { test,expect } from '@playwright/test';
import { BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh,
  MeshStandardMaterial, Raycaster, Vector3, Shape, Path, ExtrudeGeometry } from 'three';
import { readLocalGlb } from '../src/glb.js';
import { suggestItem,cutItem } from '../src/item-selection.js';
import { addUnderside,alignUnderside } from '../src/item-underside.js';
import { spinnerFixture } from './spinner-fixture.js';

// Read the synthetic GLB buffers directly to exercise the same scan and UV
// coordinates without requiring a DOM or GPU for the geometry tests.
function capture(flipped=false,trim) {
  const {buffer}=spinnerFixture({joined:true,flipped});
  const data=buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.length);
  const json=readLocalGlb(data), base=28+buffer.readUInt32LE(12);
  const array=(id,Type)=>{
    const view=json.bufferViews[json.accessors[id].bufferView];
    return new Type(data,base+view.byteOffset,view.byteLength/Type.BYTES_PER_ELEMENT);
  };
  const {attributes,indices}=json.meshes[0].primitives[0];
  const g=new BufferGeometry();
  g.setAttribute('position',new BufferAttribute(array(attributes.POSITION,Float32Array),3));
  g.setAttribute('uv',new BufferAttribute(array(attributes.TEXCOORD_0,Float32Array),2));
  g.setIndex(new BufferAttribute(array(indices,Uint16Array),1));
  const root=new Group().add(new Mesh(g,new MeshStandardMaterial({side:DoubleSide})));
  const selection=suggestItem(root);
  trim?.(selection.bounds);
  return cutItem(selection);
}

function checkSpinner(mesh) {
  const p=mesh.geometry.attributes.position, edges=new Map();
  for (let i=0;i<p.count;i+=3) {
    const tri=[i,i+1,i+2].map(j=>new Vector3().fromBufferAttribute(p,j).toArray().join(','));
    for(let j=0;j<3;j++) {
      const edge=[tri[j],tri[(j+1)%3]].sort().join('|');
      edges.set(edge,(edges.get(edge)??0)+1);
    }
  }
  // Every edge has a mate, including the shared seam around each opening.
  expect([...edges.values()].every(n=>n===2)).toBe(true);
  const hits=(x,z)=>new Raycaster(new Vector3(x,-.1,z),new Vector3(0,1,0)).intersectObject(mesh);
  expect(hits(0,0)).toHaveLength(0);
  for (const a of [0,2*Math.PI/3,4*Math.PI/3])
    expect(hits(.031*Math.cos(a),.031*Math.sin(a))).toHaveLength(0);
  const body=hits(.011,.001);
  expect(body[0].point.y).toBeCloseTo(-.005,6);
  expect(body.at(-1).point.y).toBeCloseTo(.005,6);
  expect(body[0].face.normal.y).toBeCloseTo(-1);
  expect(body[0].face.materialIndex).toBe(1);
  expect(body.at(-1).face.materialIndex).toBe(0);
}

test('optional base closes the open spinner but leaves the bearing and three holes open',()=>{
  const original=capture();
  const before=original.geometry.toJSON();
  const result=addUnderside(original);
  checkSpinner(result);
  expect(result.userData.underside).toEqual({mode:'generated',depth:0});
  expect(result.material[0]).toBe(original.material[0]);
  expect(result.material[1].name).toBe('Generated underside');
  expect(original.geometry.toJSON()).toEqual(before);
  expect(()=>addUnderside(result)).toThrow(/already have an underside/);
});

test('a rotated second scan supplies the real underside, original UVs and a welded seam',()=>{
  const top=capture(), bottom=capture(true);
  const before=[top,bottom].map(m=>m.geometry.toJSON());
  const joined=alignUnderside(top,bottom);
  const fit=joined.userData.underside;
  expect(fit.mode).toBe('aligned');
  expect(fit.yaw).toBeCloseTo(30,3);
  expect(fit.error).toBeLessThan(.000001);
  expect(joined.material[0]).toBe(top.material[0]);
  expect(joined.material[1]).toBe(bottom.material[0]);
  expect(joined.geometry.boundingBox.max.distanceTo(top.geometry.boundingBox.max)).toBeLessThan(.000001);
  expect(joined.geometry.boundingBox.min.distanceTo(top.geometry.boundingBox.min)).toBeLessThan(.000001);
  const {uv}=joined.geometry.attributes;
  const first=joined.geometry.groups[1].start;
  expect(uv.getX(first)).toBe(bottom.geometry.attributes.uv.getX(0));
  expect(uv.getY(first)).toBe(bottom.geometry.attributes.uv.getY(0));
  checkSpinner(joined);
  expect([top,bottom].map(m=>m.geometry.toJSON())).toEqual(before);
});

test('alignment corrections are relative, reject incompatible profiles and preserve the pivot',()=>{
  const top=capture(), bottom=capture(true);
  const corrected=alignUnderside(top,bottom,{yaw:.5,x:.0001,z:-.0001});
  expect(corrected.userData.underside.yaw).toBeCloseTo(30.5,3);
  expect(corrected.userData.underside.x).toBeCloseTo(.0001,6);
  expect(corrected.userData.underside.z).toBeCloseTo(-.0001,6);
  expect(corrected.position.toArray()).toEqual([0,0,0]);
  checkSpinner(corrected);
  expect(()=>alignUnderside(top,bottom,{y:.1})).toThrow(/vertical offset/);
  expect(()=>alignUnderside(top,bottom,{x:.1})).toThrow(/do not match/);
  bottom.geometry.scale(.5,1,.5);
  expect(()=>alignUnderside(top,bottom)).toThrow(/do not match/);
  const closed=new Mesh(new BoxGeometry(.075,.01,.08).toNonIndexed());
  expect(()=>addUnderside(closed)).toThrow(/already have an underside/);
  expect(()=>alignUnderside(top,closed)).toThrow(/do not match/);
});

test('the side of an offset hole disambiguates a circular outside rim',()=>{
  const shape=new Shape(), hole=new Path();
  shape.absarc(0,0,.04,0,2*Math.PI);
  hole.absarc(.024,0,.005,0,2*Math.PI);
  shape.holes.push(hole);
  const g=new ExtrudeGeometry(shape,{depth:.01,curveSegments:15,bevelEnabled:false});
  g.rotateX(-Math.PI/2).translate(0,-.005,0);
  const second=g.clone().rotateX(Math.PI).rotateY(Math.PI/3).translate(.04,0,-.02);
  const result=alignUnderside(new Mesh(g),new Mesh(second));
  expect(result.userData.underside.yaw).toBeCloseTo(60,3);
  expect(result.userData.underside.error).toBeLessThan(.000001);
  const probe=new Raycaster(new Vector3(.024,-.1,0),new Vector3(0,1,0));
  expect(probe.intersectObject(result)).toHaveLength(0);
});

test('a raised cut plane still closes, a broken outer rim requests a corrected cut',()=>{
  const raised=capture(false,bounds=>{bounds.min.y+=.0007;});
  const closed=addUnderside(raised);
  expect(closed.geometry.boundingBox.min.y).toBeCloseTo(-.0043,6);
  expect(()=>addUnderside(closed)).toThrow(/already have an underside/);
  const truncated=capture(false,bounds=>{bounds.max.x-=.002;});
  expect(()=>addUnderside(truncated)).toThrow(/continuous outer rim/);
  expect(()=>alignUnderside(truncated,capture(true))).toThrow(/continuous outer rim/);
});
