import * as THREE from 'three';

// Render the example once with the editor's existing WebGL context. The
// preview has its own camera and never enters the user's scene or saved file.
export function islandPreview(renderer, frame, load) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-8.7, 8.7, 8.7, -8.7, 0.1, 80);
  camera.position.set(12, 16, 19);
  camera.lookAt(0, 3.2, 0);
  const sun = new THREE.DirectionalLight(0xffeed9, 2.6);
  sun.position.set(-6, 10, 5);
  scene.add(sun, new THREE.HemisphereLight(0xe5f6ff, 0xf3e6ce, 1.8));
  let ready = false, dirty = true;
  const invalidate = () => { dirty = true; };
  new ResizeObserver(invalidate).observe(frame);
  load().then(root => {
    scene.add(root);
    ready = dirty = true;
  }).catch(() => {
    // Network or decode errors must never block local imports.
    frame.parentElement.hidden = true;
  });
  return {
    invalidate,
    draw() {
      if (!dirty) return;
      dirty = false;
      const canvas = renderer.domElement.getBoundingClientRect();
      const rect = frame.getBoundingClientRect();
      renderer.clear();
      if (!ready || !rect.width) return;
      renderer.setViewport(rect.left - canvas.left, canvas.bottom - rect.bottom, rect.width, rect.height);
      renderer.render(scene, camera);
      renderer.setViewport(0, 0, canvas.width, canvas.height);
    },
  };
}
