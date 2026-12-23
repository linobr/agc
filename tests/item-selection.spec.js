import { test, expect } from '@playwright/test';
import { Group, BoxGeometry, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { suggestItem, cutItem } from '../src/item-selection.js';

function scene() {
  const root=new Group();
  // Reuse a material for room, table and item to prevent material-only selection.
  const m=new MeshStandardMaterial();
  function box(w,h,d,y) {
    const mesh=new Mesh(new BoxGeometry(w,h,d),m);
    mesh.position.y=y;
    root.add(mesh);
    return mesh;
  }
  box(8,.1,8,-.05);
  box(1,.1,1,.7);
  return {root,add:()=>box(.08,.01,.06,.755)};
}

test('a missed pick on a bare tabletop never exposes the support as a fallback',()=>{
  const {root}=scene();
  expect(()=>suggestItem(root,{point:new Vector3(0,.75,0),diameter:.12})).toThrow(/No separate surface/);
});

test('suggestion rejects the room floor and preserves a detached closed base in source metres',()=>{
  const {root,add}=scene();
  const object=add();
  root.scale.setScalar(40);
  root.position.set(1,2,3);
  root.rotation.y=Math.PI/6;
  const before=object.geometry.attributes.position.array.slice();
  for(const pick of [undefined,{point:root.localToWorld(new Vector3(0,.76,0)),diameter:4}]) {
    const result=suggestItem(root,pick);
    expect(result.faces.every(f=>f.node===object)).toBe(true);
    expect(result.plane).toBeCloseTo(.75,5);
    const {geometry}=cutItem(result);
    expect(geometry.attributes.position.count).toBe(36);
    expect(geometry.boundingBox.max.x).toBeCloseTo(.04,6);
    expect(geometry.boundingBox.min.y).toBeCloseTo(-.005,6);
    geometry.dispose();
  }
  expect(object.geometry.attributes.position.array).toEqual(before);
});
