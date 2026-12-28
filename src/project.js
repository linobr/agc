import { DEFAULT_CLEANUP, DEFAULT_PRESENTATION, validateCleanup, validatePresentation } from './scan-cleanup.js';
import { validateGameplay } from "./gameplay.js";
import { containsKey, validSceneryPlan } from './prompt-plan.mjs';
import { itemSize } from './item-model.js';
const hasItems = scenery => Array.isArray(scenery) && scenery.some(item=>item?.kind==='item');
// Choose the editable schema. Only the storage boundary needs the shared model table.
const hasBranchRules = gameplay => Array.isArray(gameplay) && gameplay.some(o => o &&
  (Object.hasOwn(o, 'checkpointGate') || Object.hasOwn(o, 'optional')));
const hasLocks = gameplay => Array.isArray(gameplay) && gameplay.some(o => o &&
  (Object.hasOwn(o, 'gate') || Object.hasOwn(o, 'requireCheckpoints')));
const hasCopy = gameplay => Array.isArray(gameplay) && gameplay.some(o => o?.scanCopy !== undefined);
const hasEnemy = gameplay => Array.isArray(gameplay) && gameplay.some(object => object?.type === "enemy");
const hasShape = gameplay => Array.isArray(gameplay) && gameplay.some(object => object?.shape !== undefined);
const hasLaunchpad = gameplay => Array.isArray(gameplay) && gameplay.some(object => object?.type === 'launchpad');
const hasAsset = scenery => Array.isArray(scenery) && scenery.some(item => item?.kind === 'asset');
const hasPortal = objects => Array.isArray(objects) && objects.some(object => object?.portal !== undefined);
const portalId = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const hasCheckpoint = gameplay => Array.isArray(gameplay) && gameplay.some(object => object?.type === 'checkpoint');
export const validTimeLimit = seconds => Number.isInteger(seconds) && seconds >= 10 && seconds <= 600;
export const MAX_SCENERY = 48;
export function projectVersion(gameplay, route, presentation, timeLimit, scenery, objects) {
  if (hasItems(scenery)) return 16;
  if (hasBranchRules(gameplay)) return 15;
  if (hasLocks(gameplay)) return 14;
  if (hasCopy(gameplay)) return 13;
  if (hasPortal(objects)) return 12;
  if (hasAsset(scenery)) return 11;
  if (hasLaunchpad(gameplay)) return 10;
  if (scenery?.length) return 9;
  if (hasCheckpoint(gameplay) || timeLimit) return 8;
  if (hasShape(gameplay) || presentation?.lighting === 'moonlight') return 7;
  return hasEnemy(gameplay) || route?.length ? 6 : 5;
}

export const DEFAULT_WALK = Object.freeze({ slope:40, stepHeight:0.2, minArea:0.1, spawnMode:"auto", spawn:null });
export const MAX_PROJECT_VERSION = 17;
export const MAX_PROJECT_BYTES = 2 * 1024 * 1024;
export const MAX_GLB_BYTES = 250 * 1024 * 1024;
export const fileName = (name) => name.split(/[\\/]/).at(-1);
const validScanName = name => typeof name === "string" && name.length <= 255 && /^[^\\/:]+\.glb$/i.test(name);
export function checkScanName(name) {
  if (!validScanName(name))
    throw new Error("Rename the scan to a .glb filename of up to 255 characters without a colon, then try again.");
  if (containsKey(name))
    throw new Error("The filename looks like an API key. Rename the GLB before importing.");
}
export async function scanMetadata(file, bytes) {
  const name = fileName(file.name);
  checkScanName(name);
  const digest = globalThis.crypto?.subtle
    ? await crypto.subtle.digest("SHA-256", bytes)
    : null;
  return {
    fileName: name,
    byteLength: file.size,
    sha256: digest
      ? Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
      : null,
  };
}
function requireValue(condition, field) {
  if (!condition) throw new Error(`Invalid AGC project: ${field}.`);
}
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function vector(value, length, field) {
  requireValue(Array.isArray(value) && value.length === length &&
    value.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e6), field);
}
function pose(value, field) {
  requireValue(isRecord(value), field);
  vector(value.position, 3, `${field} position`);
  vector(value.quaternion, 4, `${field} rotation`);
  requireValue(Math.abs(Math.hypot(...value.quaternion) - 1) < 0.001, `${field} rotation must be normalized`);
  vector(value.scale, 3, `${field} scale`);
  requireValue(value.scale.every((n) => Math.abs(n) >= 0.01 && Math.abs(n) <= 10000), `${field} scale is outside the supported range`);
  return { position: value.position, quaternion: value.quaternion, scale: value.scale };
}
// The original GLB is needed on reopen. Its centring transform must be
// representable in both the initial and edited project poses.
export function checkImportPose(root, position) {
  const transform = { ...serializePose(root), position: position.toArray() };
  if (transform.position.some(n => !Number.isFinite(n) || Math.abs(n) > 1e6))
    throw new Error("Scan coordinates are too far from the origin. Recenter the model near (0, 0, 0) and export it again.");
  pose(transform, "scan transform");
}
// In memory, item.glb stays directly usable by the renderer and history.
// Only repeated, byte-identical canonical GLBs need the v17 disk format.
export function projectForStorage(project) {
  if (project.version !== 16 || !hasItems(project.scenery)) return project;
  const indices = new Map();
  let shared = false;
  const scenery = project.scenery.map(item => {
    if (item.kind !== 'item') return item;
    const { glb, ...placement } = item;
    requireValue(!Object.hasOwn(placement, 'modelIndex'), 'ambiguous item reference');
    if (indices.has(glb)) shared = true;
    else indices.set(glb, indices.size);
    return { ...placement, modelIndex: indices.get(glb) };
  });
  return shared ? { ...project, version: 17, itemModels: [...indices.keys()], scenery } : project;
}

function expandSharedItems(project) {
  const { itemModels, scenery } = project;
  requireValue(Array.isArray(scenery) && scenery.length <= MAX_SCENERY &&
    Array.isArray(itemModels) && itemModels.length > 0 && itemModels.length < scenery.length &&
    itemModels.every(value => typeof value === 'string') && new Set(itemModels).size === itemModels.length,
    'version 17 requires a unique item model table');
  const used = new Set();
  let count = 0;
  project.scenery = scenery.map(item => {
    if (item?.kind !== 'item') return item;
    const { modelIndex, ...placement } = item;
    requireValue(Number.isInteger(modelIndex) && modelIndex >= 0 && modelIndex < itemModels.length &&
      !Object.hasOwn(placement, 'glb'), 'invalid shared item reference');
    used.add(modelIndex);
    count++;
    return { ...placement, glb: itemModels[modelIndex] };
  });
  requireValue(used.size === itemModels.length && count > used.size, 'missing or unused shared item model');
  // Always run v16 validation for every placement, including the cumulative
  // texture budget. Never resolve a reference against local browser storage.
  delete project.itemModels;
  project.version = 16;
}

export function parseProject(text) {
  requireValue(typeof text === "string", "expected JSON text");
  // A UTF-16 code unit takes at most three bytes in UTF-8.
  requireValue(text.length <= MAX_PROJECT_BYTES && (text.length <= MAX_PROJECT_BYTES / 3 ||
    new TextEncoder().encode(text).byteLength <= MAX_PROJECT_BYTES), "settings exceed the 2 MB limit");
  let p;
  try { p = JSON.parse(text); }
  catch { throw new Error("Invalid AGC project: the file is not valid JSON."); }
  requireValue(isRecord(p) && p.format === "agc-project", "expected format agc-project");
  if (!Number.isInteger(p.version) || p.version < 1 || p.version > MAX_PROJECT_VERSION) {
    const label = typeof p.version === "number" ? `: ${p.version}` : "";
    throw new Error(`Unsupported AGC project version${label}. This editor supports versions 1 through ${MAX_PROJECT_VERSION}.`);
  }
  if (p.version === 17) expandSharedItems(p);
  requireValue(Array.isArray(p.objects) && p.objects.length <= 500, "objects must be an array with at most 500 entries");
  // Check the declared version before migration clears gameplay in v1 and v2.
  const usesV6 = p.route !== undefined || hasEnemy(p.gameplay);
  const usesV7 = hasShape(p.gameplay) || p.presentation?.lighting === 'moonlight';
  const usesV8 = hasCheckpoint(p.gameplay) || p.timeLimit !== undefined;
  requireValue((p.version === 16) === hasItems(p.scenery), 'embedded items need version 16');
  if (p.version < 16) requireValue((p.version === 15) === hasBranchRules(p.gameplay), 'bonus pickups and checkpoint gates need version 15');
  if (p.version < 15) requireValue((p.version === 14) === hasLocks(p.gameplay), 'gates or required checkpoints need version 14');
  if (p.version === 13) requireValue(hasCopy(p.gameplay), 'version 13 requires a scan copy');
  else if (p.version < 13) requireValue(!hasCopy(p.gameplay), 'scan copies require version 13');
  if (p.version === 12) requireValue(hasPortal(p.objects), 'version 12 requires a portal pair');
  else if (p.version < 12) requireValue(!hasPortal(p.objects), 'portals require version 12 or later');
  if (p.version === 11) requireValue(hasAsset(p.scenery), 'version 11 requires a library asset');
  else if (p.version < 11) requireValue(!hasAsset(p.scenery), 'library assets require version 11 or later');
  if (p.version === 10) requireValue(hasLaunchpad(p.gameplay), 'version 10 requires a jump pad');
  else if (p.version < 10) requireValue(!hasLaunchpad(p.gameplay), 'jump pads require version 10 or later');
  if (p.version === 9 || (p.version >= 10 && p.scenery !== undefined)) {
    requireValue(Array.isArray(p.scenery) && p.scenery.length >= 1 && p.scenery.length <= MAX_SCENERY,
      'scenery requires 1–' + MAX_SCENERY + ' scenery objects');
  } else requireValue(p.scenery === undefined, 'scenery requires version 9 or later');
  if (p.version === 8) requireValue(usesV8, 'version 8 requires a checkpoint or time limit');
  else if (p.version < 8) requireValue(!usesV8, 'checkpoints and time limits require version 8 or later');
  if (p.timeLimit !== undefined) requireValue(validTimeLimit(p.timeLimit), 'time limit must be 10–600 whole seconds');
  if (p.version === 7) requireValue(usesV7, "version 7 requires a collectible shape or moonlight");
  else if (p.version < 7) requireValue(!usesV7, "collectible shapes and moonlight require version 7 or later");
  if (p.version === 6) requireValue(usesV6, "version 6 requires an enemy or a route");
  else if (p.version < 6) requireValue(!usesV6, "enemies and routes require version 6 or later");
  if (p.version === 1) { p.walk = { ...DEFAULT_WALK }; p.version = 2; }
  if (p.version === 2) { p.gameplay = []; p.version = 3; }
  if (p.version === 3) {
    for (const o of p.objects) if (o?.kind === "model") o.cleanup = structuredClone(DEFAULT_CLEANUP);
    p.presentation = { ...DEFAULT_PRESENTATION }; p.version = 4;
  }
  if (p.version === 4) {
    for(const o of p.objects) if(o?.kind==='model') {
      requireValue(o.cleanup && ['original','cleaned'].includes(o.cleanup.mode), 'v4 cleanup settings');
      o.cleanup={...o.cleanup,crops:[],optimization:structuredClone(DEFAULT_CLEANUP.optimization),proxy:structuredClone(DEFAULT_CLEANUP.proxy)};
    }
    p.version=5;
  }
  p.presentation = validatePresentation(p.presentation);
  const w = p.walk;
  requireValue(isRecord(w), 'walk settings');
  for (const [key,min,max] of [['slope',0,50],['stepHeight',0,0.4],['minArea',0,10]])
    requireValue(typeof w[key] === 'number' && Number.isFinite(w[key]) && w[key]>=min && w[key]<=max, `walk ${key}`);
  requireValue(['auto','manual'].includes(w.spawnMode), 'walk spawn mode');
  if (w.spawn !== null) vector(w.spawn,3,'walk spawn');
  requireValue(w.spawnMode !== 'manual' || w.spawn !== null, 'manual spawn coordinates');
  p.walk = { slope:w.slope, stepHeight:w.stepHeight, minArea:w.minArea, spawnMode:w.spawnMode, spawn:w.spawn === null ? null : [...w.spawn] };
  const ids = new Set();
  const portals = new Map();
  let hasModel = false;
  const objects = p.objects.map((o) => {
    requireValue(isRecord(o) && typeof o.id === "string" && o.id.trim().length > 0 &&
      o.id.length <= 100 && !ids.has(o.id), "object IDs must be unique non-blank strings");
    ids.add(o.id);
    requireValue(typeof o.name === "string" && o.name.length <= 500, "object name");
    requireValue(["model", "primitive"].includes(o.kind), "object kind");
    requireValue(["static", "dynamic"].includes(o.bodyType), "body type");
    requireValue(["box", "compound"].includes(o.collider), "collider shape");
    const entry = {
      id: o.id, name: o.name, kind: o.kind, bodyType: o.bodyType, collider: o.collider,
      transform: pose(o.transform, "object transform"), initial: pose(o.initial, "reset transform"),
    };
    if (o.portal !== undefined) {
      requireValue(o.kind === 'primitive', 'only primitives can carry a portal ID');
      requireValue(typeof o.portal === 'string' && portalId.test(o.portal), 'portal ID must be a version 4 UUID');
      entry.portal = o.portal;
      portals.set(o.portal, (portals.get(o.portal) || 0) + 1);
    }
    if (o.kind === "model") {
      requireValue(!hasModel, "only one scan is supported");
      hasModel = true;
      entry.cleanup = validateCleanup(o.cleanup);
      const s = o.source;
      requireValue(isRecord(s) && validScanName(s.fileName), "scan filename must be a GLB basename, without a path");
      checkScanName(s.fileName);
      requireValue(Number.isInteger(s.byteLength) && s.byteLength > 0 && s.byteLength <= MAX_GLB_BYTES, "scan size");
      requireValue(s.sha256 === null || (typeof s.sha256 === "string" && /^[a-f0-9]{64}$/.test(s.sha256)), "scan checksum");
      entry.source = { fileName: s.fileName, byteLength: s.byteLength, sha256: s.sha256 };
    } else {
      requireValue(typeof o.color === "string" && /^#[a-f0-9]{6}$/i.test(o.color), "primitive color");
      entry.color = o.color;
    }
    return entry;
  });
  // Keep both ends editable. Recheck whether the pair can operate when
  // the actual geometry and player start are available in the editor.
  for (const count of portals.values()) requireValue(count === 2, 'each portal ID needs exactly two pads');
  // Validate saved geometry with the same bounds as incoming suggestions.
  // Scenery is visual only and cannot act as a gameplay rule target.
  const sceneIds = new Set(ids);
  if (p.scenery) {
    requireValue(hasModel, 'scenery requires a scan');
    let textures=0;
    for (const item of p.scenery) {
      requireValue(isRecord(item) && Object.keys(item).length === (item.kind === 'asset' ? 8 : 7), 'scenery fields');
      const { id, position, yaw, ...design } = item;
      requireValue(typeof id === 'string' && /^[a-z0-9_-]{1,100}$/i.test(id) && !sceneIds.has(id), 'scenery ID');
      sceneIds.add(id);
      vector(position, 3, 'scenery position');
      requireValue(Number.isFinite(yaw) && Math.abs(yaw) <= 2 * Math.PI, 'scenery rotation');
      if(item.kind==='item') {
        requireValue(typeof item.label==='string' && item.label.trim() && item.label.length<=65 &&
          !containsKey(item.label) && Number.isFinite(item.scale) && item.scale>=.5 && item.scale<=2, 'item name or size');
        textures+=itemSize(item.glb).textures;
        requireValue(textures<=16,'too many embedded item textures');
        continue;
      }
      requireValue(validSceneryPlan({ groups: [{ ...design, count: 1, placement: 'auto' }] }),
        design.kind === 'asset' ? 'unknown library asset or invalid settings' : 'scenery design');
    }
  }
  if (hasCopy(p.gameplay)) requireValue(hasModel, 'scan copies require a scan');
  validateGameplay(p.gameplay, sceneIds);
  if (p.route !== undefined) {
    requireValue(Array.isArray(p.route) && p.route.length >= 2 && p.route.length <= 128,
      "route must contain 2 to 128 foot positions");
    for (const point of p.route) vector(point, 3, "route foot position");
    requireValue(p.gameplay.some(o => o.type === "collectible") &&
      p.gameplay.some(o => o.type === "goal" && o.requireAll),
      "route requires a collectible and a goal that requires all collectibles");
  }
  // Only active pickups and a prefix of the ordered flags. Never accept
  // coordinates or arbitrary rule state from a saved run.
  if (p.resume !== undefined) {
    const flags = p.version>=15 && p.gameplay.some(o=>o.requireCheckpoints)
      ? p.gameplay.filter(o=>o.type==='checkpoint' && o.enabled).map(o=>o.id) : [];
    const allowed=new Set(p.gameplay.filter(o=>o.type==='collectible' && o.enabled).map(o=>o.id));
    let next=0;
    requireValue(p.version>=14 && !p.timeLimit && p.gameplay.some(o=>o.gate) &&
      !p.gameplay.some(o=>o.rules.length || p.version===14 && o.requireCheckpoints) &&
      Array.isArray(p.resume) && p.resume.length>0 && p.resume.length<=allowed.size+flags.length &&
      p.resume.every(id=>allowed.delete(id) || (next<flags.length && id===flags[next++])),
      'resume requires unique pickup IDs and ordered checkpoint IDs in an untimed gate mission');
  }
  const e = p.editor;
  requireValue(isRecord(e) && typeof e.collidersVisible === "boolean", "collider visibility");
  requireValue(["select", "translate", "rotate", "scale"].includes(e.tool), "editor tool");
  requireValue(e.selectedId === null || ids.has(e.selectedId), "selected object");
  requireValue(e.firstPerson===undefined || typeof e.firstPerson==='boolean', 'initial player view');
  if (e.bridgePath !== undefined) {
    requireValue(Array.isArray(e.bridgePath) && e.bridgePath.length >= 2 && e.bridgePath.length <= 4, 'walk guide');
    for (const point of e.bridgePath) vector(point, 3, 'walk guide point');
    for (let i = 1; i < e.bridgePath.length; i++) {
      const [x, , z] = e.bridgePath[i], previous = e.bridgePath[i - 1];
      const length = Math.hypot(x - previous[0], z - previous[2]);
      requireValue(length >= .01 && length <= 64, 'walk guide length');
    }
  }
  requireValue(isRecord(e.camera), "camera");
  const { position, target, near, far } = e.camera;
  vector(position, 3, "camera position");
  vector(target, 3, "camera target");
  requireValue(Number.isFinite(near) && Number.isFinite(far) && near > 0 && far > near && far <= 1e9,
    "camera clipping planes");
  // The perspective depth coefficient must stay nonzero at WebGL's float precision.
  const depth = Math.fround(2 * near * far / (far - near));
  requireValue(Number.isFinite(depth) && depth > 0, "camera clipping planes cannot produce a valid projection");
  const project = {
    format: p.format, version: p.version, presentation: p.presentation,
    gameplay: p.gameplay, walk: p.walk, objects,
    ...(p.resume && {resume:p.resume}),
    ...(p.scenery && { scenery: p.scenery }),
    ...(p.timeLimit === undefined ? {} : { timeLimit: p.timeLimit }),
    ...(p.route === undefined ? {} : { route: p.route }),
    editor: { selectedId: e.selectedId, tool: e.tool, collidersVisible: e.collidersVisible,
      ...(e.firstPerson && {firstPerson:true}),
      ...(e.bridgePath && { bridgePath: e.bridgePath }),
      camera: { position, target, near, far } },
  };
  // Inspect decoded, retained values, including JSON escapes, before any
  // imported name or message reaches the editor or the offline player.
  if (containsKey(JSON.stringify(projectForStorage(project)))) {
    throw new Error("Remove the API key from the project file before opening it.");
  }
  return project;
}
export function serializePose(root) {
  return { position: root.position.toArray(), quaternion: root.quaternion.toArray(), scale: root.scale.toArray() };
}
export function restorePose(root, pose) {
  root.position.fromArray(pose.position);
  root.quaternion.fromArray(pose.quaternion);
  root.scale.fromArray(pose.scale);
  root.updateMatrixWorld(true);
}
