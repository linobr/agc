import * as THREE from 'three';
import { makeScenery, scenerySize } from './scenery.js';

export function sceneryName(item, index) {
  const kind = item.kind === 'custom' ? 'Custom object' : item.kind[0].toUpperCase() + item.kind.slice(1);
  return kind + ' ' + (index + 1);
}

// Keep decorative meshes out of walk analysis, collision bodies, and rule
// targets. A preview owns only its added objects, never the authored nodes.
export function createSceneryLayer(scene, dispose) {
  const placed = new THREE.Group(), preview = new THREE.Group();
  const outline = new THREE.Box3Helper(new THREE.Box3(), 0x188660);
  outline.visible = false;
  scene.add(placed, preview, outline);
  let items = [];
  function reset(group) {
    for (const root of group.children) dispose(root);
    group.clear();
  }
  const rootFor = id => id ? placed.children[items.findIndex(o => o.id === id)] : undefined;
  return {
    rootFor,
    get items() { return items; },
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
      for (const root of previous.values()) dispose(root);
      placed.clear();
      if (roots.length) placed.add(...roots);
      outline.visible = false;
      items = next;
    },
    preview(additions) {
      reset(preview);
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
      if (root) outline.box.setFromObject(root).expandByScalar(.035);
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
