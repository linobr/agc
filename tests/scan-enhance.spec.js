import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { activateScan, analyzeScan, DEFAULT_CLEANUP, deriveScan, validateCleanup } from '../src/scan-cleanup.js';
import { checkEnhancementBudget, createVisual } from '../src/scan-enhance.js';
import { analyzeWalk } from '../src/walk.js';
import { archivePlayableGame, PLAYABLE_TEMPLATE_MARKER, readPlayableData } from '../src/playable-export.js';
import { MAX_PROJECT_BYTES, parseProject } from '../src/project.js';
import { scanHealth } from '../src/scan-intelligence.js';
import { advanced, roomFile } from './fixture.js';

const settings = { version: 1, detail: true, smooth: false, patch: false };
async function enhanced(root, options = {}) {
  const analysis = await analyzeScan(root);
  const cleanup = validateCleanup({ ...DEFAULT_CLEANUP, enhance: { ...settings, ...options } });
  const scan = { analysis, cleanup, proxies: {} };
  scan.visual = await createVisual(scan);
  activateScan(analysis, null, 'original', null, scan.visual);
  return scan;
}

test('smooths light across UV seams, retains creases, colours and small parts, and restores shared resources', async () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 0,0,1, 1,0,0, 1,0,0, 0,0,1, 1,.1,1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0,0, 0,.5, .5,0, .8,.2, .2,.8, 1,1], 2));
  g.setAttribute('color', new THREE.Uint8BufferAttribute([255,0,0, 0,255,0, 0,0,255, 255,128,0, 128,0,255, 255,255,255], 3, true));
  const texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ flatShading: true, map: texture, vertexColors: true });
  const floor = new THREE.Mesh(g, material);
  const item = new THREE.Mesh(new THREE.BoxGeometry(.01,.01,.01), material);
  item.position.x = 2;
  const root = new THREE.Group().add(floor, item);
  const scan = await enhanced(root);
  expect(scan.visual.triangles).toBe(14);
  expect(scan.visual.textured).toBe(1);
  expect(item.material === floor.material && item.material !== material).toBe(true);
  expect(floor.material.flatShading).toBe(false);
  expect(material.flatShading).toBe(true);
  expect(floor.material.map === texture).toBe(true);
  const shader = { fragmentShader: '#include <map_fragment>' };
  floor.material.onBeforeCompile(shader);
  expect(shader.fragmentShader).toContain('vec3 softer');
  const out = floor.geometry.attributes;
  const normal = i => new THREE.Vector3().fromBufferAttribute(out.normal, i);
  expect(normal(1).distanceTo(normal(4))).toBeLessThan(1e-6);
  expect(normal(1).x).toBeLessThan(-.01);
  expect(out.uv.array).toEqual(g.attributes.uv.array);
  for (let i=0; i<g.attributes.color.count; i++)
    expect(out.color.getX(i)).toBeCloseTo(g.attributes.color.getX(i), 6);
  for (const f of item.geometry.attributes.normal.array) expect([0,1]).toContain(Math.abs(f));
  const disposed = [];
  for (const [name, resource] of Object.entries({ texture, material, g, copy: floor.material, mesh: floor.geometry }))
    resource.addEventListener('dispose', () => disposed.push(name));
  activateScan(scan.analysis, null, 'original');
  scan.visual.dispose();
  expect(disposed.sort()).toEqual(['copy','mesh']);
  expect(floor.geometry === g && floor.material === material && item.material === material).toBe(true);
  expect(g.attributes.normal).toBeUndefined();
});

function ring(radius) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0,1,0, -1,-1,0, 1,-1,0, 0,radius,0, -radius,-radius,0, radius,-radius,0
  ], 3));
  g.setIndex([0,1,4, 0,4,3, 1,2,5, 1,5,4, 2,0,3, 2,3,5]);
  const floor = new THREE.Mesh(g);
  floor.rotation.x = -Math.PI / 2;
  return new THREE.Group().add(floor);
}

test('only patches tiny closed triangles and keeps the exact walk mesh through transforms, gaps and crop edges', async () => {
  const root = ring(.004);
  root.position.set(3,2,1);
  root.scale.setScalar(2);
  const walk = scan => analyzeWalk([{ kind:'model', root, scan }], { minArea:0 }).triangles.map(({a,b,c}) => [a,b,c]);
  const before = walk();
  const scan = await enhanced(root, { patch: true });
  expect(scan.visual.filled).toBe(1);
  expect(scan.visual.triangles).toBe(7);
  expect(scanHealth({ kind:'model', root, scan, triangleCount:7 }).text).toContain('6 base triangles');
  expect(walk(scan)).toEqual(before);
  root.position.y += 1;
  expect(walk(scan)[0][0].y).toBeCloseTo(3);
  expect((await enhanced(ring(.1), { patch:true })).visual.filled).toBe(0);
  const cleanup = { ...scan.cleanup, mode:'cleaned', crop:{ operation:'keep', min:[-2,-2,-2], max:[2,2,2] } };
  const derived = await deriveScan(scan.analysis, cleanup);
  const visual = await createVisual({ ...scan, derived, cleanup });
  expect(visual.filled).toBe(0);
});

test('bounded smoothing adjusts internal bumps, pins borders, and never accumulates on repeated enhancement', async () => {
  const g = new THREE.PlaneGeometry(1,1,8,8);
  g.attributes.position.setZ(0,.025);
  g.attributes.position.setZ(40,.004);
  const root = new THREE.Mesh(g);
  const scan = await enhanced(root, { smooth:true });
  expect(scan.visual.moved).toBeGreaterThan(0);
  const x = g.index.array.findIndex(v => v === 40);
  const z = root.geometry.attributes.position.getZ(root.geometry.index.getX(x));
  expect(z).toBeGreaterThan(.002);
  expect(z).toBeLessThan(.004);
  expect(g.attributes.position.getZ(40)).toBeCloseTo(.004, 7);
  expect(root.geometry.attributes.position.getZ(root.geometry.index.getX(0))).toBeCloseTo(.025,7);
  const again = await createVisual(scan);
  expect(again.layers[0].geometry.attributes.position.array).toEqual(root.geometry.attributes.position.array);
});

test('smoothing protects a shallow ridge and keeps the lighting on opposite sides of a fold distinct', async () => {
  const ridge = new THREE.PlaneGeometry(1,1,8,8);
  const p = ridge.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, -Math.abs(p.getX(i)) * Math.tan(Math.PI / 18));
  p.setZ(0, .025); // Keep the ridge inside the bounding box.
  const mesh = new THREE.Mesh(ridge);
  await enhanced(mesh, { smooth:true });
  const middle = ridge.index.array.indexOf(40);
  expect(mesh.geometry.attributes.position.getZ(mesh.geometry.index.getX(middle))).toBeCloseTo(0, 7);

  const fold = new THREE.BufferGeometry();
  fold.setAttribute('position', new THREE.Float32BufferAttribute([
    0,0,0, 1,0,0, 0,1,0, 0,0,0, 0,-1,1, 1,0,0
  ], 3));
  const folded = new THREE.Mesh(fold);
  await enhanced(folded);
  const normals = folded.geometry.attributes.normal;
  expect(normals.getY(0)).toBeLessThan(.12);
  expect(normals.getY(3)).toBeGreaterThan(.6);
});

test('texture detail softens grain, boosts coherent detail and rejects mip bleed at atlas boundaries', async ({page}) => {
  await page.goto('/');
  const pixels = await page.evaluate(async () => {
    const { THREE, renderer } = window.agcDebug;
    const { createVisual } = await import('/agc/src/scan-enhance.js');
    const { analyzeScan } = await import('/agc/src/scan-cleanup.js');
    const map = new THREE.DataTexture(new Uint8Array(64), 4, 4);
    map.minFilter = THREE.NearestMipmapNearestFilter;
    const material = new THREE.MeshBasicMaterial({ map, toneMapped:false, transparent:true, blending:THREE.NoBlending });
    const plane = new THREE.PlaneGeometry(2, 2);
    const analysis = await analyzeScan(new THREE.Mesh(plane, material));
    const visual = await createVisual({ analysis, cleanup: { mode:'original', enhance:{ detail:true } } });
    const { geometry, material: enhanced } = visual.layers[0];
    const scene = new THREE.Scene().add(new THREE.Mesh(geometry, enhanced));
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 2);
    camera.position.z = 1;
    const previous = renderer.getRenderTarget();
    const target = new THREE.WebGLRenderTarget(4, 4);
    // One screen pixel per texel. Supply each mip explicitly for reproducible contrast.
    const gray = (value, alpha = 177) => [value, value, value, alpha];
    function draw(mid, coarse) {
      map.mipmaps = [gray(128), mid, coarse].map((rgba, i) => {
        const width = 4 >> i, data = new Uint8Array(width * width * 4);
        for (let j = 0; j < data.length; j += 4) data.set(rgba, j);
        return { width, height:width, data };
      });
      map.needsUpdate = true;
      renderer.render(scene, camera);
      const pixel = new Uint8Array(4);
      renderer.readRenderTargetPixels(target, 1, 1, 1, 1, pixel);
      return [...pixel];
    }
    try {
      renderer.setRenderTarget(target);
      return {
        flat: draw(gray(128), gray(128)),
        grain: draw(gray(120), gray(120)),
        detail: draw(gray(120), gray(112)),
        colourEdge: draw(gray(120), [24,140,121,177]),
        alphaEdge: draw(gray(120), gray(112,0))
      };
    } finally {
      renderer.setRenderTarget(previous);
      visual.dispose();
      target.dispose();
      plane.dispose();
      material.dispose();
      map.dispose();
    }
  });
  expect(pixels.flat[0]).toBeGreaterThan(128);
  expect(pixels.flat[3]).toBe(177);
  expect(pixels.grain[0]).toBeLessThan(pixels.flat[0]);
  expect(pixels.detail[0]).toBeGreaterThan(pixels.flat[0]);
  expect(pixels.colourEdge).toEqual(pixels.flat);
  expect(pixels.alphaEdge).toEqual(pixels.flat);
});

test('bad normals repaired by Auto Clean are used by the material without changing the original', async () => {
  const root = new THREE.Mesh(new THREE.PlaneGeometry().deleteAttribute('normal'), new THREE.MeshStandardMaterial({ flatShading:true }));
  const analysis = await analyzeScan(root);
  const cleanup = { ...DEFAULT_CLEANUP, auto:true, mode:'cleaned' };
  const derived = await deriveScan(analysis, cleanup);
  const visual = await createVisual({ analysis, cleanup, derived });
  activateScan(analysis, derived, 'cleaned', null, visual);
  expect(root.material.flatShading).toBe(false);
  expect(root.geometry.attributes.normal.count).toBeGreaterThan(0);
  activateScan(analysis, null, 'original');
  expect(root.material.flatShading).toBe(true);
  expect(root.geometry.attributes.normal).toBeUndefined();
});

test('enhancement recipes are optional and fail validation before unsafe allocation', () => {
  expect(validateCleanup(DEFAULT_CLEANUP)).toEqual(DEFAULT_CLEANUP);
  for (const enhance of [null, {}, { ...settings, version:2 }, { ...settings, smooth:1 }, { ...settings, other:true }])
    expect(() => validateCleanup({ ...DEFAULT_CLEANUP, enhance })).toThrow('enhancement');
  expect(() => checkEnhancementBudget([{ attributes:{ position:{ count: 3000000, itemSize:3 } } }])).toThrow('smaller mesh');
});

test('standalone ZIP retains the enhancement recipe and embeds the original GLB byte-for-byte', async () => {
  const project = parseProject(await readFile(new URL('../public/examples/pine-island.agc',import.meta.url),'utf8'));
  const source = await readFile(new URL('../public/examples/pine-island.glb',import.meta.url));
  project.objects[0].cleanup.enhance = { ...settings, smooth:true, patch:true };
  const marker = '<script id="agcOfflineGame">';
  const zip = await archivePlayableGame(marker + PLAYABLE_TEMPLATE_MARKER + '</script>', JSON.stringify(project), source);
  const header = Buffer.from(await zip.slice(0,30).arrayBuffer());
  const start = 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  const html = await zip.slice(start, start + header.readUInt32LE(18)).text();
  const data = readPlayableData(html.slice(marker.length, -'</script>'.length), MAX_PROJECT_BYTES);
  expect(parseProject(new TextDecoder().decode(data.project))).toEqual(project);
  expect(source.equals(data.scan)).toBe(true);
});

test('enhance, compare, undo, save and reopen without touching the walk state or source materials', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.locator('#fileInput').setInputFiles(roomFile());
  await advanced(page,'scanPanel');
  await page.evaluate(() => { window.previousWalk = agcDebug.walk.data; });
  const original = () => page.evaluate(() => {
    const { mesh, geometry, material } = agcDebug.objects[0].scan.analysis.records[0];
    return mesh.geometry === geometry && mesh.material === material;
  });
  await page.locator('#enhanceOptionsButton').click();
  await page.locator('#enhanceSmooth').check();
  await page.locator('#enhancePatch').check();
  await page.locator('#enhanceScan').click();
  await expect(page.locator('#enhanceStatus')).toContainText('Smooth lighting');
  expect(await original()).toBe(false);
  await expect(page.locator('#draftsBtn')).toHaveText('Draft saved');
  const draft = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('agc.draft.v1.'));
    return JSON.parse(localStorage[key]).project.objects[0].cleanup.enhance;
  });
  expect(draft).toEqual({ ...settings, smooth:true, patch:true });
  await page.locator('#enhanceCompare').click();
  await expect(page.locator('#enhanceCompare')).toHaveText('Show after');
  expect(await original()).toBe(true);
  await page.locator('#enhanceCompare').click();
  expect(await original()).toBe(false);
  const download = page.waitForEvent('download');
  await page.locator('#exportBtn').click();
  const file = test.info().outputPath('enhanced.agc');
  await (await download).saveAs(file);
  const project = JSON.parse(await readFile(file, 'utf8'));
  expect(project.objects[0].cleanup.enhance).toEqual({ ...settings, smooth:true, patch:true });
  await page.locator('#cleanupUndo').click();
  await expect(page.locator('#enhanceCompare')).toBeHidden();
  expect(await original()).toBe(true);
  expect(await page.evaluate(() => !!previousWalk && agcDebug.walk.data === previousWalk)).toBe(true);
  await page.reload();
  await page.locator('#projectInput').setInputFiles(file);
  await page.locator('#projectScanInput').setInputFiles(roomFile());
  await expect(page.locator('#projectStatus')).toContainText('Project opened');
  await advanced(page,'scanPanel');
  await expect(page.locator('#enhanceCompare')).toBeVisible();
  await expect(page.locator('#enhancePatch')).toBeChecked();
  expect(await original()).toBe(false);
  await page.locator('#cleanupReset').click();
  await expect(page.locator('#enhanceCompare')).toBeHidden();
  expect(await original()).toBe(true);
  expect(errors).toEqual([]);
});
