import * as THREE from 'three';

// The controller uses a 1.8 m capsule. Keep the visual inside its footprint.
export function makePlayer() {
  const player = new THREE.Group();
  player.name = 'player';
  const shell = 0xfffaf0, joints = 0x183947, pack = 0xf17135;
  function part(geometry, color, x, y, z) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.65 }));
    mesh.position.set(x, y, z);
    player.add(mesh);
    return mesh;
  }
  const capsule = (radius, length) => new THREE.CapsuleGeometry(radius, length, 4, 12);
  part(capsule(0.23, 0.28), shell, 0, 0, 0);
  part(capsule(0.25, 0.14), pack, 0, 0.52, 0);
  part(capsule(0.236, 0.05), joints, 0, 0.52, -0.061).scale.set(1.04, 0.66, 1);
  part(new THREE.BoxGeometry(0.32, 0.37, 0.16), joints, 0, 0, 0.195);
  part(new THREE.BoxGeometry(0.27, 0.27, 0.08), pack, 0, 0.016, 0.26);
  const limbs = [];
  for (const side of [-1, 1]) {
    part(new THREE.SphereGeometry(0.032, 8, 6), 0xb7ffff, side * 0.085, 0.54, -0.28);
    const arm = part(capsule(0.082, 0.31), shell, side * 0.258, -0.045, 0);
    const leg = part(capsule(0.102, 0.40), joints, side * 0.124, -0.56, 0);
    limbs.push({ side, arm, leg });
  }
  let phase = 0;
  player.userData.move = (dt, x, z, grounded) => {
    const moving = x || z;
    if (moving) player.rotation.y = Math.atan2(-x, -z);
    phase = moving ? phase + dt * 11 : 0;
    for (const { side, arm, leg } of limbs) {
      leg.rotation.x = side * (grounded ? Math.sin(phase) * 0.54 : 0.32);
      arm.rotation.x = -leg.rotation.x;
      arm.rotation.z = grounded ? 0 : side * 0.9;
    }
  };
  return player;
}
