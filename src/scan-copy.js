import {
  BoxGeometry, DataTexture, DoubleSide, EdgesGeometry, Group, LineBasicMaterial,
  LineSegments, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SRGBColorSpace,
  LinearFilter, Vector3,
} from 'three';
import { renderSurface } from './scan-cutout.js';
import { selectSurface, surfaceGeometry } from './scan-cutout-mesh.js';
import { makeLaunchpadModel } from './launchpad-model.js';

const width = 192, side = width / 2;
const cache = new WeakMap();
const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

// Store only the orthographic selection in source-local coordinates. A saved
// game recaptures the colours and depth from the original scan, without AI.
export function describeCopy({root,scan}, {point, normal, diameter}, mask) {
  // A cropped layer can reveal a different surface underneath an occluder.
  // Never reconstruct a new selection from a layer the user did not see.
  if (scan.cleanup.mode !== 'original' || scan.analysis.records.some(r =>
      r.mesh.geometry !== r.geometry || r.mesh.material !== r.material))
    throw Error('Copies need the original surface. Choose Original in Advanced → Scan and remove any enhancement, or turn off the copy to use a marker.');
  if (!(diameter > 1e-5 && diameter < 1e5)) throw Error('Choose a smaller, visible item.');
  const up = Math.abs(normal.y) > .9 ? new Vector3(0,0,-1) : new Vector3(0,1,0);
  root.updateWorldMatrix(true, false);
  const scale = 1 / (diameter * 1.8);
  const m = new Matrix4().lookAt(normal, new Vector3(), up).transpose()
    .multiply(new Matrix4().makeTranslation(-point.x, -point.y, -point.z))
    .multiply(root.matrixWorld);
  // First three rows in row-major order. The final row is always 0,0,0,1.
  const frame = m.transpose().toArray().slice(0,12).map(v => v * scale);
  const result = { frame, speed: 1 };
  if (mask) {
    const size = Math.sqrt(mask.length);
    let bits = '';
    for (let y = 0; y < side; y++) {
      const row = Math.floor((y + .5) * size / side) * size;
      for (let x = 0; x < side; x += 4) {
        let n = 0;
        for (let bit=0;bit<4;bit++) n |= mask[row + Math.floor((x + bit + .5) * size / side)] << bit;
        bits += n.toString(16);
      }
    }
    result.mask = bits;
  }
  return result;
}

function sample(renderer, {root,scan}, copy) {
  const frame = new Matrix4().set(...copy.frame, 0,0,0,1);
  const {pixels, depth} = renderSurface(root, new Vector3(), new Vector3(0,0,1), 1, { renderer, frame, width, source:scan.analysis.records });
  const labels = new Uint8Array(width * width);
  for (let y=0; y<width; ++y) for (let x=0; x<width; ++x) {
    const i = (y>>1) * side + (x>>1);
    labels[y*width+x] = copy.mask
      ? (parseInt(copy.mask[i>>2],16) >> (i&3)) & 1
      : Math.hypot(x+.5-side,y+.5-side) <= side / 1.8;
  }
  // Reject empty, occluded or disconnected selections on reload too.
  const mask = selectSurface(labels, depth, width);
  const geometry = surfaceGeometry(mask, depth, width, 1, new Quaternion());
  const size = geometry.boundingBox.getSize(new Vector3());
  const factor = 1 / size.length();
  geometry.scale(factor,factor,factor);
  for (let i=0; i<mask.length; ++i) if (!mask[i]) pixels.fill(0, i*4, i*4+4);
  return { geometry, pixels };
}

// Cache CPU arrays only. A preview and its committed item own different GPU
// resources so discarding one cannot corrupt the other.
export function prepareCopy(renderer, model, copy) {
  const root = model.root;
  let items = cache.get(root);
  if (!items) cache.set(root, items = new Map());
  const id = JSON.stringify([copy.frame,copy.mask]);
  if (!items.has(id)) {
    const data = sample(renderer, model, copy);
    if (items.size >= 12) items.delete(items.keys().next().value);
    items.set(id, data);
  }
  return items.get(id);
}

export function makeScanCopy(renderer, model, object) {
  const pad = object.type === 'launchpad';
  const group = pad ? makeLaunchpadModel(true) : new Group();
  const {geometry,pixels} = prepareCopy(renderer, model, object.scanCopy);
  const texture = new DataTexture(pixels, width, width);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.flipY = true;
  texture.needsUpdate = true;
  const body = new Mesh(geometry.clone(), new MeshBasicMaterial({
    map:texture, side:DoubleSide, alphaTest:.25,
  }));
  const rotor = new Group();
  rotor.add(body);
  group.add(rotor);
  body.rotation.order = 'YXZ';
  body.rotation.x = pad ? -Math.PI/2 : -.65;
  body.name = 'Scan surface copy';
  let active = true, speed = object.scanCopy.speed;
  group.userData.resizeCopy = o => {
    // Undo the gameplay volume's non-uniform scale. A turning item should
    // keep its shape even when the player resizes its contact area.
    const [x,y,z] = o.size;
    const d = pad ? Math.min(x*.84,z*.84,y*5) : Math.min(x,y,z);
    rotor.scale.set(d/x,d/y,d/z);
    speed = o.scanCopy.speed;
  };
  group.userData.disposeCopy = () => texture.dispose();
  if (pad) {
    const setPad = group.userData.setPadState;
    group.userData.setPadState = (enabled,selected) => {
      active = enabled;
      body.material.color.setScalar(enabled ? 1 : .25);
      setPad(enabled,selected);
    };
    group.userData.spin = dt => {
      if (!active || !speed || reducedMotion?.matches) return false;
      body.rotation.y = (body.rotation.y + 2.7 * dt * speed) % (Math.PI*2);
      return true;
    };
  } else {
    const outline = new LineSegments(new EdgesGeometry(new BoxGeometry()), new LineBasicMaterial({color:0xff5200}));
    group.add(outline);
    group.userData.animate = (time,selected,enabled) => {
      body.rotation.y = reducedMotion?.matches ? 0 : time * 1.65 * speed;
      body.material.color.setScalar(enabled ? 1 : .25);
      outline.visible = selected;
    };
    group.userData.animate(0,false,object.enabled);
  }
  group.traverse(n => { n.userData.gameId = object.id; });
  return group;
}
