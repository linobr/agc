import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const canvas = 0xf1e4c7, orange = 0xe95c22, sun = 0xffad38, ink = 0x142d34;
const slate = 0x264855, leather = 0x904829, brass = 0xf4bd61, moss = 0x68836b;
const legLength = .35;

// Bake the small details into their moving part. A buckle or lace costs no
// additional draw, and each walk session owns just one material.
function outfit() {
  const material = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.63, metalness:.055 });
  const pieces = [];
  function add(shape, color, x, y, z) {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    const { r, g, b } = new THREE.Color(color);
    const colors = new Float32Array(3 * geometry.attributes.position.count);
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = r;
      colors[i+1] = g;
      colors[i+2] = b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(geometry.translate(x,y,z));
  }
  function box(color, x, y, z, w, h, d, bevel = 0) {
    add(bevel ? new RoundedBoxGeometry(w,h,d,1,bevel) : new THREE.BoxGeometry(w,h,d), color,x,y,z);
  }
  function oval(color, x, y, z, w, h, d, segments = 10) {
    add(new THREE.SphereGeometry(1,segments,Math.ceil(segments*.6)).scale(w,h,d), color,x,y,z);
  }
  function roll(color, x, y, z, radius, length) {
    add(new THREE.CylinderGeometry(radius,radius,length,12).rotateZ(Math.PI/2), color,x,y,z);
  }
  function joint(parent, name, x, y, z) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
    pieces.length = 0;
    mesh.name = name;
    mesh.position.set(x,y,z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  return { box, oval, roll, joint };
}

// The controller owns a 1.8 m capsule and places this root 90 cm above the
// ground. Animate only its children so the camera and physics stay steady.
export function makePlayer() {
  const player = new THREE.Group(), hips = new THREE.Group();
  player.name = 'player';
  player.add(hips);
  const { box, oval, roll, joint } = outfit();
  const sides = [-1,1];

  // Canvas jacket, harness, dry bag and a lashed bedroll on top.
  box(canvas, 0,.215,0, .376,.374,.272,.082);
  box(slate, 0,.015,0, .335,.146,.244,.064);
  box(ink, 0,.078,0, .377,.056,.279,.025);
  box(brass, 0,.078,-.143, .072,.042,.012);
  box(orange, 0,.39,0, .32,.077,.29,.038);
  box(ink, 0,.214,.163, .326,.376,.148,.048);
  box(orange, 0,.207,.223, .275,.302,.1,.043);
  box(leather, 0,.216,.271, .27,.022,.022);
  box(sun, 0,.294,.263, .272,.103,.042,.02);
  box(leather, 0,.243,.286, .046,.121,.012);
  box(brass, 0,.208,.295, .055,.041,.009);
  box(ink, 0,.208,.301, .027,.015,.004);
  roll(moss, 0,.399,.192, .062,.376);
  for (const side of sides) {
    box(ink, side*.112,.228,-.12, .04,.298,.042,.012);
    box(brass, side*.112,.235,-.145, .045,.026,.012);
    box(leather, side*.093,.126,.27, .026,.151,.018);
    roll(leather, side*.116,.399,.192, .065,.027);
    roll(slate, side*.189,.399,.192, .039,.004);
    roll(moss, side*.192,.399,.192, .022,.004);
  }
  const body = joint(hips,'Field jacket',0,0,0);

  // Keep the familiar orange helmet and visor, with ear cups and a narrow
  // reflective band visible from the chase camera.
  oval(orange, 0,.019,0, .233,.271,.225,20);
  oval(ink, 0,-.017,-.083, .222,.18,.178,18);
  oval(0x214250, 0,-.015,-.105, .212,.157,.166,18);
  oval(sun, 0,.088,0, .238,.024,.234,18);
  for (const side of sides) {
    oval(0xb7ffff, side*.078,-.014,-.257, .023,.038,.017);
    roll(ink, side*.224,-.023,0, .081,.041);
    roll(canvas, side*.248,-.023,0, .059,.014);
    roll(sun, side*.256,-.023,0, .03,.007);
  }
  const head = joint(body,'Helmet',0,.651,-.008);

  const limbs = sides.map(side => {
    const label = side === 1 ? 'R' : 'L';
    oval(canvas, 0,-.091,0, .083,.177,.086);
    oval(orange, 0,.002,0, .085,.091,.09);
    const arm = joint(body,label+' shoulder',side*.236,.299,0);
    oval(canvas, 0,-.075,0, .066,.142,.073);
    box(leather, 0,-.152,0, .129,.056,.129,.022);
    oval(ink, 0,-.21,-.009, .064,.082,.071);
    oval(slate, -side*.035,-.197,-.057, .031,.046,.037);
    const elbow = joint(arm,label+' elbow',0,-.214,0);

    box(slate, 0,-.165,0, .171,.45,.185,.074);
    box(ink, side*.078,-.171,0, .044,.125,.136,.02);
    const thigh = joint(hips,label+' hip',side*.098,0,0);
    box(slate, 0,-.148,0, .149,.405,.154,.066);
    box(ink, 0,-.009,-.064, .147,.144,.075,.034);
    box(leather, 0,-.28,0, .16,.145,.172,.043);
    box(canvas, 0,-.23,0, .162,.037,.174,.018);
    const knee = joint(thigh,label+' knee',0,-legLength,0);
    box(leather, 0,-.019,-.031, .165,.147,.241,.052);
    box(ink, 0,-.09,-.034, .173,.04,.258,.017);
    box(ink, 0,-.052,-.122, .168,.073,.094,.032);
    for (const at of [-.101,-.07]) box(brass, 0,.045,at, .103,.015,.015);
    const boot = joint(knee,label+' boot',0,-legLength,0);
    return { side, arm, elbow, thigh, knee, boot };
  });

  let phase = 0, stride = 0, sprint = 0, air = 0, landing = 0, wasGrounded = true;
  player.userData.move = (dt, x, z, grounded, sprinting = false) => {
    const moving = !!(x || z);
    if (moving) player.rotation.y = Math.atan2(-x, -z);
    const t = Math.min(.1, Math.max(0,dt));
    const damp = THREE.MathUtils.damp;
    stride = damp(stride, moving ? 1 : 0, 16,t);
    sprint = damp(sprint, moving && sprinting ? 1 : 0, 10,t);
    if (!wasGrounded && grounded) landing = air;
    wasGrounded = grounded;
    landing = damp(landing, 0, 15,t);
    air = damp(air, grounded ? 0 : 1, 21,t);
    phase = stride < .001 ? 0 : (phase + t * (11 + 4*sprint) * (1 - air)) % (2*Math.PI);
    const swing = Math.sin(phase), step = stride * (1 - air);
    hips.position.y = -.12 - .025 * step * swing*swing - .052 * landing;
    body.rotation.set(-.045*stride - .085*sprint - .09*air - .035*landing,
      .105*swing*step, .027*swing*step);
    head.rotation.set(-.8*body.rotation.x, -.8*body.rotation.y, -.9*body.rotation.z);

    for (const { side, arm, elbow, thigh, knee, boot } of limbs) {
      const beat = side * swing * step;
      arm.rotation.x = beat * (.47 + .18*sprint) - .24*sprint - side*.24*air;
      arm.rotation.z = side * (.035 + .22*air);
      elbow.rotation.x = .16 + .2*step + .48*sprint + .32*air;

      // Aim the two equal leg segments at an ankle target. The stance boot
      // stays flat on the ground, the returning one clears it toe first.
      const lift = Math.max(0, -side * Math.cos(phase)) ** 2 * step;
      // Land the supporting foot immediately. The torso settles more slowly.
      const airborne = grounded ? 0 : air;
      const drop = hips.position.y + .79 - lift * (.103 + .088*sprint) - airborne * (.147 + side*.049);
      const forward = -beat * (.187 + .046*sprint) + side * .123 * air;
      const bend = Math.acos(Math.min(1, Math.hypot(drop,forward) / (2 * legLength)));
      thigh.rotation.x = Math.atan2(forward,drop) + bend;
      knee.rotation.x = -2 * bend;
      boot.rotation.x = -(thigh.rotation.x + knee.rotation.x) - .25*lift - .23*airborne;
    }
  };
  player.userData.move(0,0,0,true);
  return player;
}
