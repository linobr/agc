import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Called once per fixed WalkPlayer step, before sampling pickups and goals.
// Expand each face by the same 30 cm as the walking capsule. A step is under
// 4 cm even at a sprint, so it cannot cross the entire expanded barrier.
export function constrainGates(session, player, previous) {
  session.gateBlocked = false;
  if (session.collected.size >= session.total) return false;
  const p = player.position;
  for (const gate of session.gates) {
    if (!session.enabled.get(gate.id)) continue;
    const [x, y, z] = gate.position, [width, height, depth] = gate.size;
    if (p.y >= y + height / 2 || p.y + 1.8 <= y - height / 2) continue;
    const rx = width / 2 + .3, rz = depth / 2 + .3;
    if (Math.abs(p.x - x) >= rx || Math.abs(p.z - z) >= rz) continue;
    // Resolve only the incoming axis so the player can slide along the face.
    // For a newly activated gate, use the closest exit from the volume.
    const dx = previous.x - x, dz = previous.z - z;
    if (rx - Math.abs(dx) < rz - Math.abs(dz)) {
      p.x = x + (dx < 0 ? -rx : rx);
      player.velocity.x = 0;
    } else {
      p.z = z + (dz < 0 ? -rz : rz);
      player.velocity.z = 0;
    }
    session.gateBlocked = true;
  }
  return session.gateBlocked;
}

// Unit coordinates follow the editable trigger bounds. Bake timber, braces and
// brass fittings into two meshes so opening only toggles the middle section.
export function makeGateModel() {
  const root = new THREE.Group(), pieces = [];
  const oak = 0x935336, dark = 0x583829, brass = 0xe3ae57, iron = 0x303842;
  function beam(color, x, y, z, w, h, d, angle = 0) {
    const part = new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y, z);
    const tint = new THREE.Color(color);
    const rgb = new Float32Array(part.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    part.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    pieces.push(part);
  }
  function assemble(name) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .74, metalness: .06,
    }));
    pieces.length = 0;
    mesh.name = name;
    root.add(mesh);
    return mesh;
  }
  beam(dark, 0, .403, 0, .99, .106, .86);
  beam(oak, 0, .47, 0, 1, .035, 1);
  for (const x of [-.447, .447]) {
    beam(oak, x, -.073, 0, .086, .854, .84);
    for (const y of [-.433, .285]) {
      beam(iron, x, y, 0, .1, .093, .96);
      beam(brass, x, y, 0, .103, .019, 1);
    }
  }
  const frame = assemble('gate-frame');
  for (let i = 0; i < 10; i++)
    beam([0xb67847, 0xc38753, 0xa86d45][i % 3], (i - 4.5) * .08, -.075, 0, .076, .79, .33);
  for (const side of [-1, 1]) {
    const x = .202 * side;
    beam(dark, x, -.075, 0, .64, .056, .52, side * .99);
    for (const y of [-.36, .21]) {
      beam(oak, x, y, 0, .39, .08, .62);
      beam(iron, .333 * side, y, 0, .144, .044, .7);
      beam(brass, .295 * side, y, 0, .02, .02, .77, Math.PI / 4);
    }
  }
  beam(iron, 0, -.075, 0, .158, .158, .67, Math.PI / 4);
  beam(brass, 0, -.075, 0, .12, .12, .76, Math.PI / 4);
  beam(dark, 0, -.075, 0, .078, .078, .8, Math.PI / 4);
  const doors = assemble('gate-doors');
  const signal = new THREE.Mesh(new THREE.BoxGeometry(.075, .075, .97).rotateZ(Math.PI / 4),
    new THREE.MeshBasicMaterial());
  signal.position.y = .403;
  root.add(signal);
  root.userData.setGateState = (open, enabled, selected) => {
    doors.visible = !open;
    signal.material.color.set(selected ? 0xff4500 : open ? 0x51fac1 : 0xffb12a);
    for (const part of [frame, doors]) {
      part.material.color.setScalar(enabled ? 1 : .3);
      part.material.emissive.set(selected ? 0x652000 : 0x000000);
    }
  };
  root.userData.setGateState(false, true, false);
  return root;
}
