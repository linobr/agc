import { test, expect } from '@playwright/test';
import { Group, Vector3 } from 'three';
import { design, frame } from '../src/walk-build.js';
import { coastalLayout, createCoast, softwareGraphics } from '../src/coastal-world.js';

test('software rendering uses the lighter coast without downgrading unknown graphics drivers', () => {
  const detect = name => softwareGraphics({
    getExtension: () => name ? { UNMASKED_RENDERER_WEBGL:1 } : null,
    getParameter: () => name,
  });
  expect(detect('ANGLE (Google, Vulkan SwiftShader Device (Subzero))')).toBe(true);
  expect(detect('Mesa llvmpipe (LLVM)')).toBe(true);
  expect(detect('ANGLE Metal Renderer')).toBe(false);
  expect(detect(null)).toBe(false);
});

function build(direction, large) {
  const start = new Vector3(-4,2,7);
  const path = frame(start, direction, 0);
  if (!large) path.halfWidth = .59;
  const { parts, target } = design(path, { near:2, overlap:.1, y:2, span:7 }, 'island', 100, true, large);
  const objects = parts.map(({ name, position, scale }) => {
    const root = new Group();
    root.position.fromArray(position);
    root.scale.fromArray(scale);
    return { kind:'primitive', bodyType:'static', name, root };
  });
  const end = path.point(target-.012,1.999).toArray();
  return { objects, walk:{ bridgePath:[start.toArray(), end] } };
}

test('the visual layer follows saved island approaches from four sides without editing the scene', () => {
  for (const direction of ['front','back','left','right']) for (const large of [true,false]) {
    const { objects, walk } = build(direction,large);
    const transforms = () => objects.map(o => [o.root.visible, o.root.position.toArray(), o.root.scale.toArray()]);
    const original = transforms();
    const layout = coastalLayout(objects, walk, null, []);
    expect(layout.size).toBe(large ? 12 : 5);
    const deck = layout.pieces[0];
    expect(deck.position[0]).toBeCloseTo(0);
    expect(deck.position[2]).toBeCloseTo(layout.size/2 + 3.55);
    expect(deck.scale[0]).toBe(large ? 2 : 1.18);
    expect(layout.pieces.filter(p=>p.name==='Post')).toHaveLength(8);
    expect(layout.pieces.filter(p=>p.name==='Rail')).toHaveLength(4);
    expect(transforms()).toEqual(original);
  }
});

test('ordinary projects, edited connections and lighting opt-outs keep the original rendering', () => {
  const { objects, walk } = build('front',true);
  const view = () => coastalLayout(objects, walk, null, []);
  expect(coastalLayout(objects, {}, null, [])).toBeUndefined();
  for (const lighting of ['neutral','original']) expect(createCoast({ objects, walk, lighting })).toBeUndefined();
  const deck = objects.find(o=>o.name==='Bridge deck');
  deck.root.rotation.x = .012;
  expect(view()).toBeUndefined();
  deck.root.rotation.x = 0;
  deck.root.position.x += .05;
  expect(view()).toBeUndefined();
  deck.root.position.x -= .05;
  expect(view()).toBeDefined();
  objects.find(o=>o.name==='Island meadow').name = 'My lawn';
  expect(view()).toBeUndefined();
});
