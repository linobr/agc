import * as THREE from 'three';

// A hovering, six-sided sentry with a single luminous lens. Coordinates in
// metres, with the origin at the centre of its 0.7 × 1.2 × 0.7 contact volume.
export function makeEnemyModel() {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const shell = 0xd72f58, dark = 0x2b1d43, light = 0xffe682;
  function part(geometry, color, x, y, z, glow = false) {
    const material = glow ? new THREE.MeshBasicMaterial({ color })
      : new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.57 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    body.add(mesh);
    return mesh;
  }
  const hex = (top, bottom, height) => new THREE.CylinderGeometry(top, bottom, height, 6);
  part(hex(0.1, 0.30, 0.2), shell, 0, 0.27, 0);
  part(hex(0.29, 0.29, 0.23), dark, 0, 0.055, 0);
  part(hex(0.3, 0.15, 0.21), shell, 0, -0.165, 0);
  part(hex(0.15, 0.09, 0.1), dark, 0, -0.32, 0);
  part(new THREE.OctahedronGeometry(0.09), light, 0, 0.43, 0, true);
  const lens = part(new THREE.SphereGeometry(0.1, 8, 6), light, 0, 0.055, 0.27, true);
  lens.scale.set(1.25, 0.9, 0.55);
  part(new THREE.BoxGeometry(0.041, 0.12, 0.015), dark, 0, 0.055, 0.322);
  const fins = [-1, 1].map(side => {
    const fin = part(new THREE.OctahedronGeometry(0.065), 0xff5978, side * 0.277, 0, 0);
    fin.scale.set(1, 3.4, 1.4);
    return fin;
  });
  const halo = part(new THREE.TorusGeometry(0.135, 0.021, 4, 8), 0xff735b, 0, -0.41, 0, true);
  halo.rotation.x = Math.PI / 2;
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.43, 24),
    new THREE.MeshBasicMaterial({ color: 0xff4400, side: THREE.DoubleSide }));
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = -0.58;
  root.add(marker);
  root.userData.animate = (state, selected, enabled) => {
    const t = state?.time || 0;
    body.rotation.y = state?.heading ?? 0;
    body.position.y = Math.sin(t * 4) * 0.04;
    fins[0].rotation.z = 0.18 + Math.sin(t * 6) * 0.12;
    fins[1].rotation.z = -fins[0].rotation.z;
    halo.scale.setScalar(1 + Math.sin(t * 7) * 0.15);
    marker.visible = selected;
    if (lens.material.transparent !== !enabled) for (const { material } of body.children) {
      material.transparent = !enabled;
      material.opacity = enabled ? 1 : 0.35;
    }
  };
  return root;
}
