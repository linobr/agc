import * as THREE from 'three';

// Keep each pickup to a single coloured mesh. The editor scales this unit
// model into the existing contact volume, which stays fixed during animation.
function modelGeometry(shape) {
  const vertices = [], colours = [];
  const brass = 0xffb32a, gold = 0xffdd64, bronze = 0x9a4812;
  function part(geometry, tint, x = 0, y = 0, z = 0) {
    const { r, g, b } = new THREE.Color(tint);
    const points = geometry.getAttribute('position');
    const index = geometry.index;
    for (let i = 0; i < (index?.count ?? points.count); i++) {
      const j = index ? index.getX(i) : i;
      vertices.push(points.getX(j) + x, points.getY(j) + y, points.getZ(j) + z);
      colours.push(r, g, b);
    }
  }
  if (shape === 'coin') {
    // Both faces have a recessed-looking rim and a diamond-shaped stamp.
    const disc = (r, h, sides = 16) => new THREE.CylinderGeometry(r, r, h, sides).rotateX(Math.PI / 2);
    part(disc(.47, .105), brass);
    part(disc(.41, .12), bronze);
    part(disc(.38, .14), gold);
    part(disc(.265, .165, 4), bronze);
    part(disc(.205, .18, 4), brass);
  } else if (shape === 'star') {
    const rim = Array.from({ length: 10 }, (_, i) => {
      const a = i * Math.PI / 5, r = i % 2 ? .225 : .47;
      return new THREE.Vector3(-Math.sin(a) * r, Math.cos(a) * r, 0);
    });
    for (let i = 0; i < 10; i++) {
      const a = rim[i], b = rim[(i + 1) % 10];
      part(new THREE.BufferGeometry().setFromPoints([
        a, b, new THREE.Vector3(0, 0, .18), b, a, new THREE.Vector3(0, 0, -.18),
      ]), i % 2 ? brass : 0xffef87);
    }
  } else if (shape === 'chest') {
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const lid = (r, w) => new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2);
    part(box(.84, .425, .54), 0x992f17, 0, -.1275);
    part(lid(.27, .84), 0xda5630, 0, .085);
    part(box(.86, .055, .565), 0x462039, 0, .064);
    part(box(.86, .055, .565), bronze, 0, -.323);
    for (const x of [-.31, .31]) {
      part(lid(.293, .085), gold, x, .085);
      part(box(.085, .435, .586), brass, x, -.13);
    }
    part(box(.19, .2, .04), gold, 0, .035, .293);
    part(box(.05, .085, .02), 0x392441, 0, .035, .319);
  } else {
    part(new THREE.OctahedronGeometry(.5), 0xffb10a);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

export function makeCollectibleModel(shape,bonus=false) {
  const root = new THREE.Group(), geometry = modelGeometry(shape);
  const body = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: .57, metalness: .12,
    emissive: shape === 'chest' ? 0x321500 : shape ? 0x6f3905 : 0x884b00,
  }));
  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(shape ? new THREE.BoxGeometry() : geometry),
    new THREE.LineBasicMaterial(),
  );
  root.add(body, outline);
  if (bonus) {
    // A ring identifies the bonus even when its shape matches a key. It
    // follows the item and never changes the contact volume or the floor.
    const ring=new THREE.Mesh(new THREE.RingGeometry(.64,.81,32),
      new THREE.MeshBasicMaterial({color:0x41fcff,side:THREE.DoubleSide}));
    ring.rotation.x=-Math.PI/2;
    ring.position.y=-.42;
    root.add(ring);
  }
  root.userData.animate = (elapsed, selected, enabled) => {
    const time = reducedMotion?.matches ? 0 : elapsed;
    // Keep the star readable from the elevated play camera, even mid-spin.
    body.rotation.x = shape === 'star' ? -.35 : 0;
    body.rotation.y = shape === 'chest' ? -.2 + .1 * Math.sin(time * 1.8)
      : shape === 'star' ? .55 * Math.sin(time * 2) : time * 1.65;
    body.position.y = shape ? Math.sin(time * 3) * .025 : 0;
    if (body.material.transparent !== !enabled) {
      body.material.transparent = !enabled;
      body.material.opacity = enabled ? 1 : .25;
      body.material.needsUpdate = true;
    }
    outline.visible = selected || !shape;
    outline.material.color.set(selected ? 0xff4400 : 0xe8ae26);
    if (!shape) outline.rotation.y = body.rotation.y;
  };
  root.userData.animate(0, false, true);
  return root;
}
