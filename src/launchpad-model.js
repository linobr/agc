import * as THREE from 'three';

const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const turn = Math.PI * 2;
const angles = [0, turn / 3, 2 * turn / 3];
const offset = .29, radius = .155;
const bearings = angles.map(a => [offset * Math.cos(a), offset * Math.sin(a)]);

function circle(x, y, r) {
  const shape = new THREE.Shape();
  shape.absarc(x, y, r, 0, turn);
  return shape;
}

// Tangent curves between the three round ends leave a concave waist at the hub.
function rotorShape() {
  const shape = new THREE.Shape();
  const waist = 2 * radius - offset;
  for (const [i, a] of angles.entries()) {
    const [x, y] = bearings[i];
    shape.absarc(x, y, radius, a - turn / 3, a + turn / 3);
    const [nx, ny] = bearings[(i + 1) % 3];
    const mid = a + turn / 6;
    shape.quadraticCurveTo(waist * Math.cos(mid), waist * Math.sin(mid),
      nx + radius * Math.cos(a), ny + radius * Math.sin(a));
    shape.holes.push(circle(x, y, .075));
  }
  return shape;
}

// Unit coordinates match the gameplay volume. Keep the launch glyph and
// contact ring stationary while the three bearings rotate around the axle.
export function makeLaunchpadModel(surface = false) {
  const root = new THREE.Group();
  const cyan = 0x44faff, violet = 0x8056ff, ink = 0x1b1943;
  const parts = [];
  let spinning = true, highlighted = false;
  function add(parent, geometry, y, color, lit = false) {
    const material = lit ? new THREE.MeshBasicMaterial({ color })
      : new THREE.MeshStandardMaterial({ color, roughness: .42, metalness: .16 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    parent.add(mesh);
    parts.push([material, color]);
    return material;
  }
  const flat = shapes => new THREE.ShapeGeometry(shapes, 12).rotateX(-Math.PI / 2);
  const circleBand = (r, outer) => new THREE.RingGeometry(r, outer, 48).rotateX(-Math.PI / 2);
  const elevation = surface ? -.26 : -.37;
  const rim = add(root, circleBand(.461, .489), elevation, cyan, true);
  if (surface) {
    // The spinner is already part of the scan. Mark only its edge, leaving
    // the object's actual geometry and textures visible through the centre.
    add(root, circleBand(.45, .5), elevation - .02, ink, true);
    // Allow picking the open centre without rendering over the scan.
    const hit = new THREE.Mesh(new THREE.CircleGeometry(.45, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = elevation;
    root.add(hit);
  } else {
    const rotor = new THREE.Group();
    root.add(rotor);
    const rings = (inner, outer) => flat(bearings.map(([x,y]) => {
      const ring = circle(x, y, outer);
      ring.holes.push(circle(x, y, inner));
      return ring;
    }));
    add(root, new THREE.CylinderGeometry(.49, .5, .12, 48), -.44, ink);
    const body = new THREE.ExtrudeGeometry(rotorShape(), {
      depth: .36, curveSegments: 8, bevelThickness: .075, bevelSize: .009, bevelSegments: 1,
    }).rotateX(-Math.PI / 2);
    add(rotor, body, -.18, violet);
    add(rotor, rings(.075, .13), .26, ink);
    add(rotor, rings(.085, .107), .27, cyan, true);
    add(root, new THREE.CylinderGeometry(.128, .131, .82, 32), .03, ink);
    add(root, circleBand(.106, .119), .45, violet, true);
    root.userData.spin = dt => {
      if (!spinning || reducedMotion?.matches) return false;
      rotor.rotation.y = (rotor.rotation.y + 1.7 * dt) % turn;
      return true;
    };
  }
  const arrows = [-.043, .025].map(y => new THREE.Shape([
    [-.069, y - .027], [0, y + .021], [.069, y - .027],
    [.069, y + .010], [0, y + .056], [-.069, y + .010],
  ].map(([x, z]) => new THREE.Vector2(x, z))));
  const glyph = flat(arrows);
  if (surface) glyph.translate(0, 0, .35);
  add(root, glyph, surface ? elevation : .46, 0xe1ffff, true);

  root.userData.setPadState = (enabled, selected) => {
    if (enabled === spinning && highlighted === selected) return;
    spinning = enabled;
    highlighted = selected;
    for (const [material, color] of parts) material.color.set(color).multiplyScalar(enabled ? 1 : .26);
    if (selected) rim.color.set(0xff6400);
  };
  return root;
}
