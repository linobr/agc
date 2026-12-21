import { Box3, Group, Vector3 } from 'three';
import { validateItemGLB } from './item-glb.js';

// Only canonical, self-contained item files enter projects. No dependency
// on the local shelf or a network URL when a recipient opens the project.
export function itemText(bytes) {
  let binary='';
  for (let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
const sizes=new Map();
export function itemSize(glb) {
  if(sizes.has(glb)) return sizes.get(glb);
  if(typeof glb!=='string' || glb.length>2*1024*1024) throw Error('Item too large for this project. Trim the selection first.');
  const bytes=Uint8Array.from(atob(glb),ch=>ch.charCodeAt(0));
  if(itemText(bytes)!==glb) throw Error('Invalid embedded item data.');
  const json=validateItemGLB(bytes);
  const bounds=new Box3();
  for(const p of json.meshes[0].primitives) {
    const a=json.accessors[p.attributes.POSITION];
    bounds.expandByPoint(new Vector3(...a.min));
    bounds.expandByPoint(new Vector3(...a.max));
  }
  const dim=bounds.getSize(new Vector3()),c=bounds.getCenter(new Vector3());
  if (Math.max(dim.x,dim.y,dim.z)>100 || c.length()>100) throw Error('Item dimensions exceed 100 m.');
  const part={shape:'box',x:c.x,y:dim.y/2,z:c.z,width:dim.x,height:dim.y,depth:dim.z};
  const size={part,ground:-bounds.min.y,textures:json.images?.length||0};
  if(sizes.size>=24) sizes.delete(sizes.keys().next().value);
  sizes.set(glb,size);
  return size;
}

// Load before replacing the current project. Editors and the offline player
// use the same local-only GLB decoder. Keep models available for Undo/Redo.
const prepared=new Map(), instances=new WeakMap();
export async function prepareItems(items,decode) {
  const staged=new Map();
  for(const {kind,glb} of items||[]) {
    if(kind!=='item' || prepared.has(glb) || staged.has(glb)) continue;
    itemSize(glb);
    staged.set(glb,await decode(Uint8Array.from(atob(glb),ch=>ch.charCodeAt(0)).buffer));
  }
  for (const [key,model] of staged) prepared.set(key,model);
}
export function forgetItems(items,dispose) {
  const keep=new Set(items.map(item=>item.glb));
  for(const [key,model] of prepared) if(!keep.has(key)) {
    dispose(model);
    prepared.delete(key);
  }
}
// Clones share their geometry and material with the decoded model. Remove
// the clone before the scenery layer disposes an individual review marker.
export function detachItem(root) {
  const copy=instances.get(root);
  if(copy) root.remove(copy);
  instances.delete(root);
}
export function makeItem(item) {
  const model=prepared.get(item.glb);
  if(!model) throw Error('Reopen the project to load this item.');
  const root=new Group(), copy=model.clone();
  copy.position.y+=itemSize(item.glb).ground;
  root.add(copy);
  instances.set(root,copy);
  return root;
}
