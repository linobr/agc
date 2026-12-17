import { Matrix4, PerspectiveCamera, Vector3, Vector4, WebGLRenderTarget } from 'three';

// Reflect only the coast above the waterline. The ocean shader projects
// world positions with this matrix and applies its own ripple distortion.
export function createReflection(sea) {
  const target = new WebGLRenderTarget(512, 320);
  target.texture.name = 'Coastal reflection';
  const mirror = new PerspectiveCamera();
  const matrix = new Matrix4(), lastPose = new Matrix4(), lastLens = new Matrix4();
  const focus = new Vector3(), plane = new Vector4(), corner = new Vector4();
  let lastLevel, lastTime = -Infinity;

  function render(renderer, scene, camera) {
    if (!sea.visible) return;
    const level = sea.getWorldPosition(focus).y;
    camera.updateWorldMatrix(true, false);
    const pose = camera.matrixWorld, lens = camera.projectionMatrix;
    if (pose.elements[13] <= level + .001) return;
    const now = performance.now();
    // Waves still animate in the main pass. Refresh drifting clouds slowly
    // when stopped, but track camera movement and zoom immediately.
    if (now - lastTime < 800 && level === lastLevel && mirror.layers.mask === camera.layers.mask &&
        lastPose.equals(pose) && lastLens.equals(lens)) return;

    mirror.position.setFromMatrixPosition(pose);
    mirror.position.y = 2*level - mirror.position.y;
    mirror.up.setFromMatrixColumn(pose, 1);
    mirror.up.y *= -1;
    focus.setFromMatrixColumn(pose, 2).negate();
    focus.y *= -1;
    mirror.lookAt(focus.add(mirror.position));
    mirror.layers.mask = camera.layers.mask;
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.updateMatrixWorld();

    // Lengyel oblique near plane. Transform world Y - level = 0 into
    // reflected view space and scale it against the opposite far corner.
    const world = mirror.matrixWorld.elements;
    plane.set(world[1], world[5], world[9], world[13] - level);
    corner.set(Math.sign(plane.x), Math.sign(plane.y), 1, 1)
      .applyMatrix4(camera.projectionMatrixInverse);
    const span = plane.dot(corner);
    if (span <= 1e-6) return; // No visible water.
    plane.multiplyScalar(2 / span);
    const projection = mirror.projectionMatrix.copy(lens);
    const m = projection.elements;
    m[2] = plane.x; m[6] = plane.y; m[10] = plane.z + 1; m[14] = plane.w;
    mirror.projectionMatrixInverse.copy(projection).invert();

    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const { shadowMap, xr } = renderer;
    const { autoUpdate, needsUpdate } = shadowMap, enabled = xr.enabled;
    try {
      sea.visible = false;
      xr.enabled = shadowMap.autoUpdate = shadowMap.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene, mirror);
      matrix.multiplyMatrices(projection, mirror.matrixWorldInverse);
      lastPose.copy(pose);
      lastLens.copy(lens);
      lastLevel = level;
      lastTime = now;
    } finally {
      sea.visible = true;
      xr.enabled = enabled;
      shadowMap.autoUpdate = autoUpdate;
      shadowMap.needsUpdate = needsUpdate;
      renderer.setRenderTarget(previous, face, mip);
    }
  }

  return { texture:target.texture, matrix, render, dispose:() => target.dispose() };
}
