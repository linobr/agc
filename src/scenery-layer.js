import * as THREE from 'three';
export { sceneryName } from './scenery-reference.js';
import { detachItem } from './item-model.js';
import { detachAsset } from './asset-loader.js';
import { makeScenery, scenerySize } from './scenery.js';

// Keep decorative meshes out of walk analysis, collision bodies, and rule
// targets. A preview owns only its added objects, never the authored nodes.
export function createSceneryLayer(scene, dispose) {
  const placed = new THREE.Group(), preview = new THREE.Group();
  const outline = new THREE.Box3Helper(new THREE.Box3(), 0x188660);
  outline.visible = false;
  scene.add(placed, preview, outline);
  let items = [], meshCount = 0;
  function release(root) {
    detachAsset(root);
    detachItem(root);
    dispose(root);
  }
  function reset(group) {
    for (const root of group.children) release(root);
    group.clear();
  }
  const rootFor = id => id ? placed.children[items.findIndex(o => o.id === id)] : undefined;
  return {
    rootFor,
    get items() { return items; },
    get meshCount() { return meshCount; },
    get previewCount() { return preview.children.length; },
    load(next) {
      // Editor changes replace the edited item. Reuse the other meshes by
      // object identity, never by an ID that may recur in a different file.
      const previous = new Map(items.map((item, i) => [item, placed.children[i]]));
      const roots = next.map(item => {
        const root = previous.get(item);
        previous.delete(item);
        return root || makeScenery(item);
      });
      for (const root of previous.values()) release(root);
      placed.clear();
      if (roots.length) placed.add(...roots);
      outline.visible = false;
      items = next;
      // A GLB may contain several primitives. Exclude temporary review rings.
      meshCount = 0;
      placed.traverse(node => { if (node.isMesh) meshCount++; });
    },
    preview(additions, replaceId) {
      reset(preview);
      // A preview can replace an existing decoration. Restore the original
      // if the user discards, without mutating its geometry or material.
      const replaced = new Set(additions?.map(item => item.id));
      if (replaceId) replaced.add(replaceId);
      items.forEach((item, i) => { placed.children[i].visible = !replaced.has(item.id); });
      for (const item of additions || []) {
        const root = makeScenery(item);
        // Mark new objects on the ground only during review. They can otherwise
        // be difficult to distinguish from similar geometry in the scan.
        const radius = scenerySize(item).radius / item.scale + .05;
        const marker = new THREE.Mesh(
          new THREE.RingGeometry(radius, radius + .075, 48).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x00cab0, side: THREE.DoubleSide }),
        );
        marker.position.y = .035 / item.scale;
        root.add(marker);
        preview.add(root);
      }
    },
    highlight(id) {
      const root = rootFor(id);
      outline.visible = !!root;
      if (root) outline.box.setFromObject(root, true).expandByScalar(.035);
    },
    pick(raycaster) {
      const hit = raycaster.intersectObjects(placed.children, true)[0];
      if (!hit) return null;
      let node = hit.object;
      while (node.parent !== placed) node = node.parent;
      return { id: items[placed.children.indexOf(node)].id, distance: hit.distance };
    },
  };
}
