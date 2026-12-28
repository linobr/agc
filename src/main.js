import { surfaceFrom, pickupSummary, crystalSummary } from './surface-rules.js';
import { startSurface, crystalRoutes, proveSurface, repairSurface, supportArea, SurfaceMismatch } from './surface-game.js';
import { reviewSurface } from './surface-review.js';
import { tidalScene } from './tidal-scene.js';
import { surfaceView } from './surface-view.js';
import { riverScene } from './river-scene.js';
import { crossingFrom } from './route-layout.js';
import { buildWorld, bridgeRevision, proveCrossing, rehearse, replaceMissingAsset } from './brief-world.js';
import { terrainFile } from './brief-terrain.js';
import { constrainGates } from './gate.js';
import { bridgeGuide } from './bridge-guide.js';
import { createCoast, softwareGraphics } from './coastal-world.js';
import { coastalFork } from './coastal-fork.js';
import { detailLevel } from './coastal-climate.js';
import { attachedTo } from './prop-actions.js';
import { FrameMeter } from './scan-intelligence.js';
import { proxyForEntry } from './scan-optimize.js';
import { ScanEditor, prepareScan, disposeScan } from './scan-editor.js';
import { DEFAULT_PRESENTATION, validatePresentation, coastSettings } from './scan-cleanup.js';
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { localGlbResourceURL, readLocalGlb } from "./glb.js";
import { convertModel, inspectModelFile, modelAccept, originalModelName, projectModelFile } from "./model-files.js";
import { scanScale, scaleForLength, scaledPose } from "./room-scale.js";
import * as CANNON from "cannon-es";
import "./style.css";
import "./inspector.css";
import "./prompt-chat.css";
import "./mobile-editor.css";
import "./mobile-play.css";
import "./scan-enhance.css";
import "./brief.css";
import { initMobileEditor } from './mobile-editor.js';
import { initInspector } from "./inspector.js";
import { analyzeWalk, chaseCamera, WalkPlayer, triangleOverlay } from "./walk.js";
import { initTouchControls } from './touch-controls.js';
import { initLookControls, rotateGround } from './look-controls.js';
import { makePlayer } from './player-model.js';
import { createPortalGame, createStarterGame, matchesRoute, verifiedPortalGame } from './starter-game.js';
import { gameGuidance, towards } from './route-guidance.js';
import { portalRoute, walkDestination } from './portal-guide.js';
import { PORTAL_RADIUS } from './portals.js';
import { findEnemyPosition } from './enemies.js';
import { initGameAudio } from './game-audio.js';
import { initDrafts } from './drafts.js';
import { watchEditorUpdate } from './editor-update.js';
import { createSceneryLayer, sceneryName } from './scenery-layer.js';
import { prepareBuild, buildPreview } from './build-layer.js';
import { textureEditor } from './scan-texture.js';
import { makeScanCopy, prepareCopy } from './scan-copy.js';
import { prepareItems, forgetItems } from './item-model.js';
import { initScanItems } from './scan-items.js';
import { initPromptEditor } from './prompt-editor.js';
import { detectLandmarks } from './landmarks.js';
import { containsKey } from './prompt-plan.mjs';
import { islandPreview } from './island-preview.js';
import { GAME_LIMITS, GameSession } from "./gameplay.js";
import { GameplayEditor } from "./gameplay-editor.js";
import { inspectGameReadiness } from "./game-readiness.js";
import { setLibraryRenderer } from './library-codecs.js';
import { prepareAssets, onlineDownloadsNeeded, assetBytes, releaseUnusedAssets, requirePreparedAssets } from './asset-loader.js';
import { MAX_EMBEDDED_SCAN_BYTES, archivePlayableGame, readPlayableData } from "./playable-export.js";
import { DEFAULT_WALK, MAX_PROJECT_BYTES, fileName, checkImportPose, scanMetadata, parseProject, projectForStorage, projectVersion, serializePose, restorePose } from "./project.js";

const $ = (id) => document.getElementById(id);
const offlineGame = $("agcOfflineGame");
let offlineAssets;
const canvas = $("sceneCanvas"),
  viewport = $("viewport");
const helpDialog = $("helpDialog");
const gameAudio = initGameAudio($('gameSound'), canvas);
const touchInput = matchMedia('(any-pointer: coarse)');
const scene = new THREE.Scene();
scene.background = new THREE.Color("#eef0ec");
const camera = new THREE.PerspectiveCamera(42, 1, 0.02, 500);
camera.position.set(5.5, 4.2, 7.5);
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
});
setLibraryRenderer(renderer);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
// A stationary editor can keep its last frame. Controls can also move the
// camera between RAF callbacks (wheel, touch, programmatic focus).
let redraw = true;
function requestDraw() { redraw = true; }
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.addEventListener('change', requestDraw);
orbit.enableDamping = true;
orbit.dampingFactor = 0.07;
orbit.target.set(0, 1, 0);
orbit.maxDistance = 120;
const transform = new TransformControls(camera, renderer.domElement);
transform.addEventListener('change', requestDraw);
transform.setSize(0.75);
scene.add(transform.getHelper());
transform.addEventListener("dragging-changed", (e) => {
  orbit.enabled = !e.value;
});
transform.addEventListener("objectChange", syncInspector);

const hemisphere = new THREE.HemisphereLight(0xffffff, 0xb3bcc4, 2.0);
scene.add(hemisphere);
const key = new THREE.DirectionalLight(0xfff4df, 3.2);
key.position.set(5, 9, 5);
scene.add(key);
const fill = new THREE.DirectionalLight(0xddeaff, 1.25);
fill.position.set(-5, 4, -4);
scene.add(fill);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400),
  new THREE.MeshStandardMaterial({ color: "#e6e8e3", roughness: 0.92 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.015;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(40, 80, "#aab5aa", "#d2d7d0");
grid.position.y = 0;
grid.material.opacity = 0.55;
grid.material.transparent = true;
scene.add(grid);
const floor = new CANNON.Body({
  type: CANNON.Body.STATIC,
  shape: new CANNON.Plane(),
  position: new CANNON.Vec3(0, 0, 0),
});
floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
world.allowSleep = true;
world.broadphase = new CANNON.SAPBroadphase(world);
world.addBody(floor);

let presentation = { ...DEFAULT_PRESENTATION };
let shownLook,tideCache;
function applyPresentation(value = presentation) {
  presentation = validatePresentation(value);
  renderLighting(presentation);
  $("lightingMode").value=value.lighting; $("exposure").value=value.exposure; $("backgroundMode").value=value.background;
  $("coastTime").value=presentation.coastTime ?? "fixed";
  $("coastWeather").value=presentation.coastWeather ?? (presentation.coastBoards==="wet" ? "afterRain" : "clear");
  $("coastQuality").value=presentation.coastQuality ?? "auto";
  const off=["neutral","original"].includes(presentation.lighting);
  for(const id of ["coastTime","coastWeather","coastQuality"]) $(id).disabled=off;
  $("coastHint").textContent=off ? "Choose Studio or Moonlight to enable the island atmosphere." :
    "Visible on connected islands in Walk Test, Game Test and exported games.";
}
// Preview the lights without changing the authored settings used for saving.
function renderLighting(value) {
  shownLook=value;
  requestDraw();
  const original = value.lighting === "original", neutral = value.lighting === "neutral";
  hemisphere.color.set(original ? 0xf5f8ff : 0xffffff);
  hemisphere.groundColor.set(original ? 0x879083 : 0xb3bcc4);
  hemisphere.intensity = neutral ? 2.4 : 2;
  key.color.set(original ? 0xfff4df : 0xffffff); key.intensity = original ? 3.2 : neutral ? 1.2 : 2.8;
  fill.color.set(original ? 0xddeaff : 0xffffff); fill.intensity = original ? 1.25 : neutral ? 0.6 : 1.5;
  renderer.toneMappingExposure = value.exposure;
  scene.background.set(value.background === "dark" ? "#252b32" : "#eef0ec");
  ground.material.color.set(value.background === "dark" ? "#343c43" : "#e6e8e3");
  if (value.coastTime === 'sunset') {
    key.color.set(0xffb76e); fill.color.set(0xffaea0);
    hemisphere.color.set(0xffdec4); scene.background.set('#ffc4a0');
  }
  if (value.lighting === 'moonlight') {
    hemisphere.color.set(0x8198fa); hemisphere.groundColor.set(0x54427a); hemisphere.intensity = 0.84;
    key.color.set(0xa4caff); key.intensity = 1.45;
    fill.color.set(0xb693f7); fill.intensity = 0.65;
    scene.background.set(value.background === 'dark' ? '#0a1531' : '#344e73');
    ground.material.color.set('#1f3454');
  }
  if(value.coastTint==='warm') key.color.set(0xffb068);
}
for (const id of ["lightingMode","exposure","backgroundMode","coastTime","coastWeather","coastQuality"]) $(id).onchange=()=> {
  try {
    applyPresentation({...presentation,lighting:$("lightingMode").value, exposure:Number($("exposure").value), background:$("backgroundMode").value,
      coastTime:$("coastTime").value, coastBoards:presentation.coastBoards, ...coastSettings($("coastWeather").value), coastQuality:$("coastQuality").value});
    prompts?.refresh();
  }
  catch(error) { notify(error.message); applyPresentation(); }
};
applyPresentation();
let objects = [],
  selected = null,
  tool = "select",
  collidersVisible = false,
  testMode = false,
  dragging = null,
  dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  dragOffset = new THREE.Vector3(),
  loadToken = 0,
  toastTimer,
  pendingProject = null, pendingDraft = null, pendingApproval = null;
let drafts, activeExport = null;
let activeScanAnalysis = null, activeModelDownload = null;
let walkSettings = { ...DEFAULT_WALK }, spawnMode = false;
let walkData = null, walkPlayer = null, walkSignature = '', walkView = null, walkAccumulator = 0;
let savedPickups=[];
let gameSession = null, gameRespawnVersion = 0, starter = null;
let trialSeconds = 0, trialLost = false;
// The editor's selection is the authored default. Players may override it
// in the offline launch menu without changing the project.
function setTimeLimit(seconds = 0) {
  for (const menu of [$('gameMode'), $('offlineMode')]) {
    menu.querySelector('[data-custom]')?.remove();
    if (seconds && ![...menu.options].some(option => Number(option.value) === seconds)) {
      const option = new Option('Time trial · ' + seconds + ' s', String(seconds));
      option.dataset.custom = '';
      menu.add(option);
    }
    menu.value = String(seconds);
  }
}
$('gameMode').onchange = () => updateGameReadiness();
let gameRoute = null, routeKey = '', mapFit = null;
const preview = offlineGame ? null : islandPreview(renderer, $('islandPreview'), async () => {
  const response = await fetch(`${import.meta.env.BASE_URL}examples/pine-island.glb`, { mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error('Preview unavailable');
  return decodeGLB(await response.arrayBuffer());
});
const sceneryLayer = createSceneryLayer(scene, cleanNode);
const gameplayEditor = new GameplayEditor(scene, {
  copy: o => makeScanCopy(renderer, objects.find(e => e.kind === 'model'), o),
  busy: () => !!walkPlayer || testMode || !$("loadingOverlay").hidden,
  select: () => select(null, true),
  walk: () => walkData,
  scenery: () => sceneryLayer.items,
  route: () => gameRoute,
  position: () => walkData?.spawn || new THREE.Vector3(0,0,0),
  enemyPosition: () => findEnemyPosition(walkData, gameplayEditor.definitions, gameRoute, sceneryLayer.items),
  notify,
  change: updateStats,
});
const showPanel = initInspector({
  endTest: resetTest,
  openExample,
  onNavigate(id) {
    requestDraw();
    if (id==='promptPanel' && !walkData && objects.some(o=>o.kind==='model') &&
        !gameplayEditor.busy() && !pendingProject) rebuildWalk();
    prompts?.navigate(id === 'promptPanel');
    if (id !== 'walkPanel' && spawnMode) setSpawnMode(false);
    if (id !== 'scanPanel' && scanEditor.preview) {
      scanEditor.cancelPreview();
      notify('Crop preview closed. Your scan is unchanged.');
    }
  },
});
if (!offlineGame) initMobileEditor(showPanel);
const constructionPreview = buildPreview(scene, camera, orbit, cleanNode);
const syncTexture = offlineGame ? null : textureEditor(() => objects.find(e => e.kind==='model'),download);
const scanner = offlineGame ? null : initScanItems({
  renderer, decodeGLB, cleanNode, download,
  insert: (data) => prompts.insertItem(data),
  entry: () => objects.find(entry => entry.kind === 'model' && entry.scan), camera,
  scanUnits: model => model.autoScale === model.root.scale.x ? model.autoScale : 1,
  getSpawn: () => walkData?.spawn, isRoom: model => scanScale(model.scan.analysis.bounds.dimensions).room,
});
const prompts = offlineGame ? null : initPromptEditor({
  scanner,
  async verifyItem(scenery) {
    const project=projectData();
    project.scenery=scenery;
    project.version=16;
    serializeProject(project);
    await prepareItems(scenery,decodeGLB);
  },
  createGame: createFromBrief,
  play: () => startWalk(true),
  save: () => saveProject(),
  edit: () => showPanel('promptPanel'),
  revision(changes) {
    const draft=bridgeRevision(projectData(),changes);
    if (draft.resizeDeck) checkDeck(draft.resizeDeck,draft.definitions,false,draft.timeLimit);
    else if(draft.definitions && objects.some(o=>o.generated)) {
      if (!walkData?.spawn) throw Error('Recalculate the walk surfaces first.');
      const project=projectData();
      rehearse({...walkData},{...project,gameplay:draft.definitions,timeLimit:draft.timeLimit??project.timeLimit});
    }
    return draft;
  },
  captureBuildView: constructionPreview.captureView,
  captureDeck: edit=>({objects:projectData().objects.filter(o=>edit.objects.some(e=>e.id===o.id))}),
  enhance() {
    showPanel('scanPanel');
    if ($('enhanceScan').disabled) return notify('This model is too large to enhance. Try a smaller scan.');
    $('enhanceScan').click();
    $('enhanceScan').scrollIntoView({block:'nearest'});
  },
  openExample,
  openingProject: () => !!pendingProject,
  notify,
  showTool,
  highlight(id) {
    requestDraw();
    if (id) {
      if (selected || gameplayEditor.selected) select(null);
      if (tool !== 'select') setTool('select');
    }
    sceneryLayer.highlight(id);
    $('focusBtn').disabled = !!walkPlayer || (!selected && !id);
    if (!selected) $('selectionLabel').textContent = 'No object selected';
    for (const chip of $('objectList').querySelectorAll('[data-scenery]')) {
      chip.classList.toggle('selected', chip.dataset.scenery === id);
      if (chip.dataset.scenery === id) $('selectionLabel').textContent = chip.textContent;
    }
  },
  reveal: () => showPanel('promptPanel', false),
  display: proposal => {
    renderLighting(proposal?.presentation || presentation);
    gameplayEditor.showPreview(proposal?.definitions ? proposal : null);
    sceneryLayer.preview(proposal?.additions, proposal?.replaceId);
    constructionPreview.show(proposal?.construction || proposal?.resizeDeck, walkData?.spawn, proposal?.spawnChange?.spawn);
  },
  async planBuild(intent, groups, extra, options) {
    const change = await prepareBuild(intent, { walk: walkData, walkSettings, entries: objects, route: extra?.route || gameRoute,
      definitions: extra?.definitions || gameplayEditor.definitions, timeLimit:Number($('gameMode').value), scenery: sceneryLayer.items, groups }, options);
    options.signal.throwIfAborted();
    const project = projectData();
    if (change.spawnChange) Object.assign(project.walk, change.spawnChange);
    project.objects.push(...change.construction.objects);
    project.editor.bridgePath = change.construction.waypoints;
    if (change.scenery?.length) project.scenery = change.scenery;
    else if (change.scenery) delete project.scenery;
    if (extra?.presentation) project.presentation = extra.presentation;
    if (change.definitions) project.gameplay=change.definitions;
    if (extra?.definitions) {
      project.gameplay = extra.definitions;
      project.route = extra.route || undefined;
      if (extra.timeLimit !== undefined) project.timeLimit = extra.timeLimit || undefined;
    }
    project.version = projectVersion(project.gameplay, project.route, project.presentation, project.timeLimit, project.scenery, project.objects);
    serializeProject(project);
    return change;
  },
  busy: () => gameplayEditor.busy() || !!pendingProject,
  read: () => ({ walk: walkData, generated:objects.some(o=>o.generated),
    surface:surfaceFrom(objects.find(o=>o.generated)?.source?.fileName), sceneName: objects.find(entry => entry.kind === 'model')?.name, definitions: gameplayEditor.definitions, scenery: sceneryLayer.items, route: gameRoute, starter, presentation,
    spawnChange:{ spawnMode:walkSettings.spawnMode, spawn:walkSettings.spawn?.slice() || null },
    timeLimit: Number($('gameMode').value) }),
  write: state => {
    if(state.resizeDeck) checkDeck(state.resizeDeck,state.definitions,true,state.timeLimit);
    if (state.construction && state.scenery) requirePreparedAssets(state.scenery);
    if (state.construction) applyConstruction(state.construction, state.spawnChange);
    if (state.scenery) {
      sceneryLayer.load(state.scenery);
      updateStats();
    }
    if (state.presentation) {
      applyPresentation(state.presentation);
      drafts?.schedule();
    }
    if (!state.definitions) return;
    setSpawnMode(false);
    if (state.spawnChange && !state.construction) {
      Object.assign(walkSettings, structuredClone(state.spawnChange));
      updateSpawn();
    }
    if (state.timeLimit !== undefined) setTimeLimit(state.timeLimit);
    starter = state.starter || null;
    gameplayEditor.load(state.definitions);
    setGameRoute(state.route);
    updateGameReadiness();
  },
});
const scanEditor = new ScanEditor(scene, {
  requestDraw,
  entry: () => objects.find(e=>e.kind==='model'),
  walkState: () => ({ready:!!walkData, spawn:!!walkData?.spawn, reason:$('walkStatus').textContent}),
  entries: () => objects,
  walkSettings: () => ({...walkSettings,slope:Number($('walkSlope').value),minArea:Number($('walkArea').value),stepHeight:Number($('walkStep').value)}),
  setWalkSettings: values => {Object.assign(walkSettings,values);$('walkSlope').value=values.slope;$('walkArea').value=values.minArea;$('walkStep').value=values.stepHeight;},
  busy: () => testMode || !!walkPlayer || !$("loadingOverlay").hidden || !!pendingProject,
  loading: showLoading,
  progress: message => { $("loadProgress").textContent=message; },
  // Long scan edits can outlast the draft timer while the editor is busy.
  loaded: () => { finishLoading(); drafts?.schedule(); },
  visualChanged: entry => {
    entry.triangleCount = scanEditor.renderCount(entry);
    syncInspector(); updateStats();
  },
  changed: entry => {
    disposeWalk();
    entry.triangleCount = scanEditor.renderCount(entry);
    refreshCollider(entry); syncInspector(); rebuildWalk(); updateStats(); focus(entry);
    return walkData ? "Collider bounds and walkability rebuilt; spawn revalidated." : `Collider bounds rebuilt. Walkability unavailable: ${$("walkStatus").textContent}`;
  },
});
const walkHelpers = new THREE.Group(), walkKeys = new Set();
const canLook = () => !!walkPlayer && !gameSession?.won && !gameSession?.paused &&
  !trialLost && !document.hidden && !document.querySelector('dialog[open]');
const look = initLookControls(canvas, canLook);
function changeView(toggle = false) {
  if (toggle) look.toggle();
  else {
    look.reset();
    if(walkView?.firstPerson) look.toggle();
    look.yaw = walkView?.initialYaw ?? 0;
  }
  if (walkView?.tide) resize();
  $('lookView').setAttribute('aria-pressed', String(look.firstPerson));
}
function viewButton(toggle) {
  if (!canLook()) return;
  changeView(toggle);
  canvas.focus({ preventScroll: true });
}
$('lookView').onclick = () => viewButton(true);
$('lookReset').onclick = () => viewButton(false);
function clearWalkInput() {
  look.cancel();
  walkKeys.clear();
  touches.clear();
}
function moving(key, arrow) {
  return Number(walkKeys.has(key) || walkKeys.has(arrow) || touches.held.has(key));
}
const touches = initTouchControls(document.querySelector('.touch-controls'), canLook, key => {
  if (guideStep) stopFollowing();
  if (key === 'jump') walkKeys.add('jump');
});
scene.add(walkHelpers);
const raycaster = new THREE.Raycaster(),
  pointer = new THREE.Vector2(),
  planeHit = new THREE.Vector3();
canvas.addEventListener('webglcontextrestored', () => { redraw = true; preview?.invalidate(); walkView?.coast?.refresh(); });
document.addEventListener('visibilitychange', requestDraw);
const resize = () => {
  const r = viewport.getBoundingClientRect();
  if (!r.width || !r.height) return;
  camera.aspect = r.width / r.height;
  // Only forks own their framing here. On the coast, changing the pixel
  // budget also calls resize and must preserve the outdoor field of view.
  if(walkView?.tide && !walkView.surfaceRun?.island)
    camera.fov=look.firstPerson?42:(camera.aspect<.85?72:59);
  if (walkView?.fork) camera.fov = Math.min(86,Math.max(46,54/camera.aspect));
  camera.updateProjectionMatrix();
  // Limit the backing buffer on high-density tablets and large phones.
  // Text and touch controls stay at native resolution.
  const maxScale = touchInput.matches ? Math.sqrt(800000 / (r.width * r.height)) : 1.6;
  const budget = walkView?.coast?.pixelBudget ?? walkView?.shorePixels ?? Infinity;
  const scale = Math.min(devicePixelRatio || 1, 1.6, Math.max(1, maxScale), Math.sqrt(budget / (r.width * r.height)));
  renderer.setDrawingBufferSize(r.width, r.height, scale);
  redraw = true;
  preview?.invalidate();
};
new ResizeObserver(resize).observe(viewport);
resize();

function notify(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}
function showTool(next) {
  document
    .querySelectorAll(".rail-tool[data-tool]")
    .forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === next);
      b.setAttribute("aria-pressed", String(b.dataset.tool === next));
    });
}
function setTool(next) {
  if (walkPlayer || testMode) return;
  setSpawnMode(false);
  tool = next;
  showTool(next);
  transform.setMode(
    next === "translate" ? "translate" : next === "rotate" ? "rotate" : "scale",
  );
  transform.enabled = !!selected && !testMode && next !== "select";
  renderer.domElement.style.cursor =
    next === "select" ? "default" : "crosshair";
}
function cleanNode(node) {
  node.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
        m.dispose();
      }
    }
  });
}
function updateStats() {
  requestDraw();
  $("objectCount").textContent = objects.length + sceneryLayer.items.length;
  const meshes = objects.reduce((n, o) => n + o.meshes, sceneryLayer.meshCount);
  $("meshStats").textContent = meshes + (meshes === 1 ? ' mesh' : ' meshes');
  $("projectName").textContent =
    objects.length === 1
      ? objects[0].name
      : objects.length
        ? `${objects.length} objects`
        : "Untitled scene";
  $("emptyState").hidden = Boolean(objects.length || gameplayEditor.definitions.length);
  preview?.invalidate();
  renderObjectList();
  updateGameReadiness();
}
function boundsFor(root) {
  root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(root);
  if (b.isEmpty()) throw new Error("The GLB contains no visible mesh.");
  const size = b.getSize(new THREE.Vector3());
  if (
    ![size.x, size.y, size.z].every(Number.isFinite) ||
    Math.max(size.x, size.y, size.z) > 10000
  )
    throw new Error(
      "Model dimensions are invalid or outside the supported range.",
    );
  return { box: b, size, center: b.getCenter(new THREE.Vector3()) };
}
function localBoundsFor(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(),
    box = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position?.count) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const relative = inv.clone().multiply(o.matrixWorld);
    box.union(o.geometry.boundingBox.clone().applyMatrix4(relative));
  });
  if (box.isEmpty()) throw new Error("The GLB contains no visible mesh.");
  return {
    box,
    size: box.getSize(new THREE.Vector3()),
    center: box.getCenter(new THREE.Vector3()),
  };
}
function centeredPosition(root) {
  const box = boundsFor(root);
  const position = root.position.clone().sub(box.center);
  position.y += box.size.y / 2;
  return position;
}
function createEntry(root, name, kind, position) {
  root.position.copy(position);
  root.updateMatrixWorld(true);
  const entry = {
    id: THREE.MathUtils.generateUUID(),
    root,
    name,
    kind,
    bodyType: "static",
    collider: "box",
    meshes: 0,
    triangleCount: 0,
    initial: {
      position: root.position.clone(),
      quaternion: root.quaternion.clone(),
      scale: root.scale.clone(),
    },
    body: null,
    overlay: null,
  };
  root.traverse((o) => {
    if (o.isMesh) {
      entry.meshes++;
      entry.triangleCount += o.geometry.index
        ? o.geometry.index.count / 3
        : (o.geometry.attributes.position?.count || 0) / 3;
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
    new THREE.LineBasicMaterial({
      color: "#d17d48",
      transparent: true,
      opacity: 0.95,
    }),
  );
  edges.visible = false;
  edges.renderOrder = 5;
  entry.overlay = edges;
  return entry;
}
function addEntry(root, name, kind = "model", position = centeredPosition(root)) {
  const entry = createEntry(root, name, kind, position);
  scene.add(root, entry.overlay);
  objects.push(entry);
  select(entry);
  updateStats();
  focus(entry);
  refreshCollider(entry);
  syncInspector();
  return entry;
}
function removeEntry(entry) {
  scanEditor.cancelPreview();
  disposeWalk();
  if (!entry) return;
  detachEntry(entry);
  scanEditor.cropping=false;
  updateStats();
}
function detachEntry(entry) {
  if (entry.body) world.removeBody(entry.body);
  scene.remove(entry.root, entry.overlay);
  disposeScan(entry.scan);
  cleanNode(entry.root);
  entry.overlay.geometry.dispose();
  entry.overlay.material.dispose();
  objects = objects.filter((o) => o !== entry);
  if (selected === entry) {
    selected = null;
    transform.detach();
    select(null);
  }
}
let projectNotice = {};
function projectMessage(message, { kind, replaceKind } = {}) {
  if (replaceKind && projectNotice.kind !== replaceKind) return;
  // A new identity invalidates pending replies even when the kind and text repeat.
  projectNotice = { kind };
  $("projectStatus").textContent = message;
  $("projectStatus").classList.add('has-message');
}
function clearPendingProject() {
  pendingProject = pendingDraft = pendingApproval = null;
  $("chooseProjectScan").hidden = true;
  $("cancelProject").hidden = true;
}
function readScan(file, token) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => {
      if (token !== loadToken || !event.lengthComputable) return;
      $("progressBar").style.width = `${20 + (event.loaded / event.total) * 45}%`;
      $("loadProgress").textContent = `Reading model · ${Math.round(event.loaded / 1048576)} / ${Math.ceil(event.total / 1048576)} MB`;
    };
    reader.onerror = () => reject(new Error("The file could not be read. Try selecting it again."));
    reader.onload = () => {
      if (token === loadToken) {
        $("progressBar").style.width = "72%";
        $("loadProgress").textContent = "Checking and decoding mesh and materials…";
      }
      resolve(reader.result);
    };
    reader.readAsArrayBuffer(file);
  });
}
function showLoading(message) {
  scanner?.reset();
  cancelExport();
  // A replacement can reset every inspector field after the GLB finishes
  // loading. Prevent edits to the old scene during that handover.
  document.querySelector('.inspector').inert = true;
  $("loadingOverlay").hidden = false;
  $("loadProgress").textContent = message;
  $("progressBar").style.width = "50%";
}
function finishLoading() {
  requestDraw();
  $("loadingOverlay").hidden = true;
  document.querySelector('.inspector').inert = false;
  prompts?.refresh();
}
async function withScanAnalysis(task) {
  const analysis = new AbortController();
  activeScanAnalysis = analysis;
  const cancel = $("cancelScanAnalysis");
  cancel.hidden = false;
  cancel.disabled = false;
  $("loadProgress").textContent = "Preparing scan analysis…";
  try {
    return await task(analysis.signal, message => {
      if (activeScanAnalysis === analysis && !analysis.signal.aborted) $("loadProgress").textContent = message;
    });
  } finally {
    if (activeScanAnalysis === analysis) {
      activeScanAnalysis = null;
      cancel.hidden = true;
    }
  }
}
function prepareImportedScan(root, cleanup) {
  return withScanAnalysis((signal, progress) => prepareScan(root, cleanup, progress, { signal }));
}

async function restoreScanCopies(model, copies, token) {
  await withScanAnalysis(async (signal, progress) => {
    // Give the browser time to paint progress and process a cancel tap before
    // each GPU readback, and one more turn before replacing the old scene.
    const pause = async () => {
      await new Promise(resolve => setTimeout(resolve, 16));
      signal.throwIfAborted();
      if (token !== loadToken) throw new DOMException("Opening cancelled", "AbortError");
    };
    for (const [i, object] of copies.entries()) {
      progress(`Restoring scan item ${i + 1} of ${copies.length}…`);
      await pause();
      prepareCopy(renderer, model, object.scanCopy);
    }
    await pause();
  });
}

function cancelScanAnalysis() {
  if (!activeScanAnalysis || activeScanAnalysis.signal.aborted) return;
  $("cancelScanAnalysis").disabled = true;
  $("loadProgress").textContent = "Cancelling scan analysis…";
  activeScanAnalysis.abort();
}
async function decodeGLB(bytes) {
  const json = readLocalGlb(bytes);
  const manager = new THREE.LoadingManager().setURLModifier(localGlbResourceURL);
  const gltf = await new GLTFLoader(manager).parseAsync(bytes, "");
  // Floor textures viewed at a grazing angle lose detail with isotropic
  // filtering. Respect nearest-neighbour art and cap mobile sampler cost.
  const maxAnisotropy = Math.min(touchInput.matches ? 2 : 4, renderer.capabilities.getMaxAnisotropy());
  gltf.scene.traverse(mesh => {
    const map = mesh.material?.map;
    if (map?.magFilter === THREE.LinearFilter && map.minFilter === THREE.LinearMipmapLinearFilter &&
        map.anisotropy < maxAnisotropy) map.anisotropy = maxAnisotropy;
    const association = gltf.parser.associations.get(mesh);
    if (association?.meshes != null) mesh.userData.agcMeshName = json.meshes?.[association.meshes]?.name;
    const primitive = json.meshes?.[association?.meshes]?.primitives?.[association?.primitives];
    if (primitive && primitive.attributes.NORMAL === undefined) mesh.userData.agcMissingNormals = true;
  });
  try { boundsFor(gltf.scene); localBoundsFor(gltf.scene); }
  catch (error) { cleanNode(gltf.scene); throw error; }
  return gltf.scene;
}
let choosingReplacement = false;
function chooseReplacement() {
  // The dialog's close event arrives after Escape. An overlapping drop must
  // never attach a second file to the same confirmation.
  if (choosingReplacement) return 'cancel';
  choosingReplacement = true;
  const dialog = $('replaceDialog');
  $('replaceCopyHint').hidden = !gameplayEditor.definitions.some(o => o.scanCopy);
  clearWalkInput();
  return new Promise(resolve => {
    $('saveBeforeScan').textContent = 'Save current project';
    $('scanSaveConfirm').hidden = $('scanSaveError').hidden = true;
    $('scanCopySaved').checked = false;
    lockScanChange(false);
    dialog.returnValue = '';
    dialog.addEventListener('close', () => {
      choosingReplacement = false;
      resolve(dialog.returnValue);
    }, { once: true });
    dialog.showModal();
  });
}
function lockScanChange(locked) {
  for (const choice of $('replaceDialog').querySelectorAll('button[value="keep"], button[value="fresh"]'))
    choice.disabled = locked;
}
$('saveBeforeScan').onclick = () => {
  const downloaded = saveProject(true);
  $('scanSaveError').hidden = !!downloaded;
  $('scanSaveConfirm').hidden = !downloaded;
  $('scanCopySaved').checked = false;
  lockScanChange(true);
  if (!downloaded) return;
  drafts?.exported(true);
  $('saveBeforeScan').textContent = 'Download again';
  $('scanCopySaved').focus();
};
$('scanCopySaved').onchange = event => lockScanChange(!event.target.checked);
for (const button of $('replaceDialog').querySelectorAll('button[value]')) {
  button.onclick = () => $('replaceDialog').close(button.value);
}
async function importFile(file) {
  if (!file || !$("loadingOverlay").hidden) return;
  if (objects.length >= 500 && !objects.some(o => o.kind === "model"))
    return notify("A project can hold up to 500 scene objects.");
  let format;
  try { format = inspectModelFile(file); }
  catch (error) { projectMessage(error.message); notify(error.message); return; }
  const replacing = objects.some(o => o.kind === 'model');
  const canKeep = replacing && !offlineGame &&
    (gameplayEditor.definitions.length > 0 || sceneryLayer.items.length || objects.some(o => o.kind === 'primitive'));
  const choice = canKeep ? await chooseReplacement() : replacing ? 'fresh' : 'keep';
  if (choice !== 'fresh' && choice !== 'keep') return;
  scanEditor.cancelPreview();
  const token = ++loadToken;
  clearPendingProject();
  const converted = format !== 'glb';
  showLoading((converted ? 'Converting ' : 'Reading ') + fileName(file.name));
  let root;
  try {
    if (converted) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (token !== loadToken) return;
      file = await convertModel(file);
      if (token !== loadToken) return;
    }
    const bytes = await readScan(file, token);
    if (token !== loadToken) return;
    const source = await scanMetadata(file, bytes);
    if (token !== loadToken) return;
    root = await decodeGLB(bytes);
    if (token !== loadToken) { cleanNode(root); return; }
    const position = centeredPosition(root);
    checkImportPose(root, position);
    const scan = await prepareImportedScan(root);
    if (token !== loadToken) { disposeScan(scan); cleanNode(root); return; }
    if (replacing && !canKeep && drafts && !await drafts.confirmReplacement()) {
      disposeScan(scan);
      cleanNode(root);
      projectMessage('Scan change cancelled. Your current scene is unchanged.');
      return;
    }
    if (choice === 'fresh') {
      await resetScene();
    } else {
      resetTest();
      starter = null;
      mapFit = null;
      prompts?.reset(!replacing);
      if (replacing && gameplayEditor.definitions.some(o => o.scanCopy))
        gameplayEditor.load(gameplayEditor.definitions.map(({scanCopy, ...object}) => object));
      for (const old of [...objects].filter(o => o.kind === 'model')) removeEntry(old);
    }
    forgetItems(sceneryLayer.items,cleanNode);
    const entry = addEntry(root, source.fileName.replace(/\.glb$/i, ""), 'model', position);
    entry.source = source;
    entry.scan = scan;
    if (bytes.byteLength <= MAX_EMBEDDED_SCAN_BYTES) entry.exportScanBytes = bytes;
    else entry.exportScanFile = file;
    scanEditor.update();
    walkSettings.spawnMode = "auto"; walkSettings.spawn = null;
    rebuildWalk();
    const scaleInfo = scanScale(scan.analysis.bounds.dimensions);
    if (scan.cleanup.autoTune && (scan.analysis.triangles > scan.cleanup.proxy.target ||
        (scaleInfo.room && !walkData && scan.analysis.triangles > 4000))) await scanEditor.autoTune(true);
    // Only try a new scale on a standalone import. Restored projects, existing
    // game objects and scans that already have a usable start retain their size.
    const fitMessage = !offlineGame && !walkData?.spawn && scaleInfo.miniature && canFitMap(entry)
      ? fitMap(entry, true) : '';
    showPanel('promptPanel', false);
    if (objects.length === 1 && !gameplayEditor.definitions.length && !sceneryLayer.items.length) drafts?.beginScene();
    else drafts?.beginEditedScene();
    const reminder = converted
      ? 'Converted locally. Keep your ' + format.toUpperCase() + ' or download its GLB copy to reopen.'
      : entry.exportScanFile
      ? "Large ZIPs include scan.glb separately. Keep your original GLB to reopen the project."
      : "Keep the original GLB to reopen your saved project.";
    projectMessage(`${fitMessage || scaleInfo.message || 'Scan imported.'} ${reminder}`);
    scanner?.suggest();
    notify(fitMessage || `Imported ${source.fileName} · ${entry.meshes} ${entry.meshes === 1 ? 'mesh' : 'meshes'}`);
  } catch (error) {
    if (root && !objects.some(entry => entry.root === root)) cleanNode(root);
    if (token === loadToken) {
      const message = error.name === "AbortError" ? "Scan analysis cancelled." : (converted ? "Model import failed: " : "GLB decode failed: ") + error.message;
      projectMessage(message);
      notify(message);
    }
  } finally {
    if (token === loadToken) finishLoading();
  }
}
function primitiveRoot(color = new THREE.Color().setHSL(Math.random() * 0.12 + 0.34, 0.27, 0.63)) {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.05 }),
  ));
  return root;
}
function addPrimitive() {
  if (!$("loadingOverlay").hidden) return;
  if (objects.length >= 500) return notify("A project can hold up to 500 scene objects.");
  resetTest();
  addEntry(primitiveRoot(), `Test box ${objects.filter((o) => o.kind === "primitive").length + 1}`, "primitive");
  if (objects.some(entry => entry.kind === 'model')) rebuildWalk();
  notify("Test box added. Select Physics to try it.");
}
function resumeItems() {
  const defs=gameplayEditor.definitions;
  const extended=defs.some(o=>o.checkpointGate || o.optional);
  if (offlineGame || Number($('gameMode').value) || !defs.some(o=>o.gate) ||
      defs.some(o=>o.rules.length || (!extended && o.requireCheckpoints))) return [];
  const ids=new Set(gameSession ? (gameSession.won?[]:[...gameSession.collected,...gameSession.visited]) : savedPickups);
  const items=defs.filter(o=>o.enabled && o.type==='collectible' && ids.has(o.id)).map(o=>o.id);
  if (extended && defs.some(o=>o.requireCheckpoints)) {
    for(const flag of defs.filter(o=>o.type==='checkpoint' && o.enabled)) {
      if(!ids.has(flag.id)) break;
      items.push(flag.id);
    }
  }
  return items;
}
function projectData() {
  const savedView = walkView || constructionPreview.savedView;
  const timeLimit = Number($('gameMode').value);
  return {
    format: "agc-project", version: projectVersion(gameplayEditor.definitions, gameRoute, presentation, timeLimit, sceneryLayer.items, objects),
    ...(sceneryLayer.items.length && { scenery: structuredClone(sceneryLayer.items) }),
    ...(timeLimit ? { timeLimit } : {}),
    ...(gameRoute ? { route: gameRoute } : {}),
    ...(resumeItems().length ? {resume:resumeItems()} : {}),
    presentation: { ...presentation },
    gameplay: structuredClone(gameplayEditor.definitions),
    walk: { ...walkSettings },
    objects: objects.map((o) => ({
      id: o.id, name: o.name, kind: o.kind, ...(o.portal && { portal: o.portal }),
      bodyType: o.bodyType, collider: o.collider,
      transform: serializePose(testMode ? o.testStart : o.root),
      initial: serializePose(o.initial),
      ...(o.kind === "model" ? { cleanup: structuredClone(o.scan.cleanup), source: { fileName: o.source.fileName, byteLength: o.source.byteLength, sha256: o.source.sha256 } } : { color: `#${o.root.children[0].material.color.getHexString()}` }),
    })),
    editor: {
      selectedId: selected?.id || null, tool, collidersVisible,
      ...(objects.some(o=>o.firstPerson) && { firstPerson:true }),
      ...(walkData?.bridgePath && { bridgePath: walkData.bridgePath }),
      camera: { position: (savedView?.position || camera.position).toArray(), target: (savedView?.target || orbit.target).toArray(), near: walkView?.near ?? camera.near, far: walkView?.far ?? camera.far },
    },
  };
}

function serializeProject(project = projectData()) {
  // The parser cannot check world bounds without the mesh.
  for (const entry of objects) if (!testMode) boundsFor(entry.root);
  const text = JSON.stringify(projectForStorage(project), null, 2);
  if (containsKey(text)) throw new Error("Remove the API key from project names or rule text before saving or sharing.");
  parseProject(text); // Never export state this version cannot open.
  if (new TextEncoder().encode(text).byteLength > MAX_PROJECT_BYTES) {
    throw new Error("Project exceeds the 2 MB settings limit.");
  }
  return text;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function saveProject(duringSwitch = false) {
  scanEditor.cancelPreview();
  if (!duringSwitch && (!$("loadingOverlay").hidden || pendingProject)) {
    projectMessage("Finish or cancel opening the current file before saving.");
    return;
  }
  try {
    const text = serializeProject();
    const blob = new Blob([text], { type: "application/json" });
    download(blob, "scene.agc");
    const model = objects.find(o => o.kind === 'model');
    const reminder = model?.generated ? ' The terrain will reopen automatically.' : originalModelName(model?.source?.fileName) ? ' Keep the source file or download its GLB copy.' :
      model ? ' Keep the original GLB with it.' : '';
    const previewNote = !$('cancelPrompt').hidden ? ' Only applied changes are saved. The prompt preview is excluded.' : '';
    const message = 'Check Downloads for scene.agc.' + reminder + previewNote;
    projectMessage(message + (duringSwitch || !drafts ? '' : ' Saving local backup…'));
    if (!duringSwitch && drafts) {
      const notice = projectNotice;
      drafts.exported().then(result => {
        if (result && notice === projectNotice)
          projectMessage(message + ' ' + result.text, { kind: result.kind });
      });
    }
    return true;
  } catch (error) { projectMessage(`Could not save project: ${error.message}`); }
}
function reviewBeforePlay() {
  if ($('previewBadge').hidden && !$('cancelPrompt').hidden) {
    showPanel('promptPanel', false);
    $('cancelPrompt').focus();
    notify('Wait for the preview or cancel it first.');
    return true;
  }
  if ($('previewBadge').hidden) return false;
  $('previewBadge').click();
  notify('Apply or discard your preview first.');
  return true;
}
function cancelExport(message = 'Export cancelled. No ZIP was downloaded.') {
  if (!activeExport) return;
  activeExport.abort();
  activeExport = null;
  projectMessage(message);
  updateGameReadiness();
}
async function exportPlayable() {
  if (reviewBeforePlay()) return;
  if (scanEditor.preview) {
    showPanel('scanPanel', false);
    $('cropCancelPreview').focus();
    projectMessage('Apply or cancel the crop preview first. The ZIP always includes the full original scan.');
    return;
  }
  if (!$("loadingOverlay").hidden || pendingProject) {
    projectMessage("Finish or cancel opening the current file before exporting.");
    return;
  }
  if (activeExport || offlineGame) return;
  const job = activeExport = new AbortController();
  const { signal } = job;
  const cancel = $('cancelExport');
  cancel.textContent = 'Cancel export';
  cancel.hidden = false;
  if (document.activeElement === $('exportPlayableBtn')) cancel.focus({ preventScroll: true });
  $('exportPlayableBtn').hidden = $('exportPlayableBtn').disabled = true;
  const timeout = setTimeout(() => {
    if (activeExport === job) cancelExport('Export timed out loading the player. Try again.');
  }, 30000);
  try {
    invalidateWalk();
    const model = objects.find(entry => entry.kind === "model");
    const { blockers } = inspectGameReadiness(gameplayEditor.definitions, {
      hasScan: Boolean(model), hasWalkData: Boolean(walkData), hasSpawn: Boolean(walkData?.spawn),
      walkData, scenery: sceneryLayer.items, route: gameRoute, timeLimit: Number($('gameMode').value),
      reachedGoal: verifyLanding(), paths:checkPaths(true),
    });
    if (blockers.length) throw new Error(blockers[0]);
    const scan = model.exportScanBytes || model.exportScanFile;
    if (!scan) throw new Error("Reopen your original scan to export this game.");
    if (!model.source?.sha256) throw new Error("Reopen your scan over HTTPS or localhost before exporting.");
    const portable=projectData();
    delete portable.resume;
    const text = serializeProject(portable);
    // Camera moves and tool selection do not change the playable game.
    const original = drafts.fingerprint();
    const stillCurrent = () => {
      if (signal.aborted) return false;
      if (objects.includes(model) && original === drafts.fingerprint()) return true;
      cancelExport('Scene changed. Export again to include your edits.');
      return false;
    };
    projectMessage("Preparing the game and its GLB…");
    const response = await fetch(`${import.meta.env.BASE_URL}assets/agc-playable-template.html`, {
      mode: "same-origin", redirect: "error", signal,
    });
    if (!response.ok) throw new Error("Open the production build to export a playable HTML file.");
    const template = await response.text();
    clearTimeout(timeout);
    if (!stillCurrent()) return;
    const zip = await archivePlayableGame(template, text, scan, {
      assets: assetBytes(sceneryLayer.items), signal, onProgress: percent => { cancel.textContent = `Cancel export · ${percent}%`; },
    });
    if (!stillCurrent()) return;
    download(zip, "agc-playable.zip");
    projectMessage(model.exportScanFile
      ? "Extract both files. Open index.html and choose scan.glb from the same folder to play offline."
      : "Unzip and open index.html, or put it on a static website to share by link. The full model is embedded as a GLB.");
  } catch (error) {
    if (!signal.aborted) projectMessage(`Could not export playable ZIP: ${error.message}`);
  } finally {
    clearTimeout(timeout);
    if (activeExport === job) {
      const restoreFocus = document.activeElement === cancel;
      activeExport = null;
      updateGameReadiness();
      if (restoreFocus) $('exportPlayableBtn').focus({ preventScroll: true });
    }
  }
}
async function openProject(file, recovered = null, approval = null) {
  scanEditor.cancelPreview();
  if (!file || !$("loadingOverlay").hidden) return;
  const token = ++loadToken;
  clearPendingProject();
  showLoading("Reading project settings…");
  try {
    if (file.size > MAX_PROJECT_BYTES) throw new Error("AGC project settings must be smaller than 2 MB.");
    const project = parseProject(await file.text());
    if (token !== loadToken) return;
    const model = project.objects.find((o) => o.kind === "model");
    if (model && !offlineGame && model.source.sha256) {
      const generated = terrainFile(model.source.fileName);
      if (generated && generated.size===model.source.byteLength) {
        const bytes=await generated.arrayBuffer();
        if ((await scanMetadata(generated,bytes)).sha256===model.source.sha256 && token===loadToken)
          return await applyProject(project,{token,recovered,approval,file:generated,modelBytes:bytes,
            modelRoot:await decodeGLB(bytes),generated:true});
      }
    }
    if (model) {
      pendingProject = project;
      pendingDraft = recovered;
      pendingApproval = approval;
      $("chooseProjectScan").hidden = false;
      $("cancelProject").hidden = false;
      const original = originalModelName(model.source.fileName);
      $("chooseProjectScan").textContent = original ? 'Choose model or GLB copy' : 'Choose original GLB';
      $("pendingPrompt").textContent = original ? 'Choose your model or its GLB copy to continue.' : 'Choose the original GLB or cancel opening the project to continue.';
      projectMessage(original ? 'Choose ' + original + ' or ' + model.source.fileName + ' to reopen. Your current scene remains until loading succeeds.' :
        `Choose original GLB: ${model.source.fileName} (${model.source.byteLength} bytes). The scan is not embedded. Your current scene remains until loading succeeds. ${model.source.sha256 ? "SHA-256 will verify the scan." : "Filename and size only: this project has no checksum."}`);
    } else if (!await applyProject(project, { token, recovered, approval })) return false;
    return token === loadToken;
  } catch (error) {
    if (token === loadToken) projectMessage(`Could not open project: ${error.message}`);
  } finally {
    if (token === loadToken) finishLoading();
  }
}
async function openExample() {
  if (!$("loadingOverlay").hidden) return;
  if ((drafts?.check() || pendingProject) &&
      !window.confirm("Open the example and replace the current scene? Save your project first to keep it.")) return;
  const token = ++loadToken;
  const approval = drafts?.fingerprint();
  showLoading("Downloading the bundled example…");
  async function readExampleFile(name, type) {
    const response = await fetch(`${import.meta.env.BASE_URL}examples/${name}`, {
      mode: "same-origin", redirect: "error",
    });
    if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}.`);
    return new File([await response.blob()], name, { type });
  }
  let sceneFile, scanFile;
  try {
    [sceneFile, scanFile] = await Promise.all([
      readExampleFile("pine-island.agc", "application/json"),
      readExampleFile("pine-island.glb", "model/gltf-binary"),
    ]);
  } catch (error) {
    if (token === loadToken) projectMessage(`Could not download the example: ${error.message} The current scene is unchanged.`);
    return;
  } finally {
    if (token === loadToken) finishLoading();
  }
  if (token === loadToken && await openProject(sceneFile, null, approval) && pendingProject) {
    return openProjectScan(scanFile);
  }
}

function bindFileInput(id, onFile) {
  const input = $(id);
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await onFile(file);
    } finally {
      // Keep the browser's selected file alive until all asynchronous reads finish.
      if (input.files?.[0] === file) input.value = "";
    }
  });
}

async function openProjectScan(file) {
  if (!file || !pendingProject || !$("loadingOverlay").hidden) return;
  const project = pendingProject;
  const source = project.objects.find((o) => o.kind === "model").source;
  const token = ++loadToken;
  showLoading("Checking original scan…");
  let root;
  try {
    file = await projectModelFile(file, source);
    if (token !== loadToken) return;
    const bytes = await readScan(file, token);
    if (token !== loadToken) return;
    const metadata = await scanMetadata(file, bytes);
    if (token !== loadToken) return;
    if (source.sha256 && !metadata.sha256)
      throw new Error("Checksum verification requires HTTPS or localhost. Open the editor there and try again.");
    if (source.sha256 && metadata.sha256 !== source.sha256)
      throw new Error(originalModelName(source.fileName)
        ? 'The scan checksum does not match. Choose the unchanged model or its saved GLB copy.'
        : 'The scan checksum does not match. Choose the original, unchanged GLB.');
    root = await decodeGLB(bytes);
    if (token !== loadToken) { cleanNode(root); return; }
    // A project without a checksum can gain one after reopening over HTTPS.
    const verifiedProject = {
      ...project,
      objects: project.objects.map(o => o.kind === 'model' ? { ...o, source: metadata } : o),
    };
    // A similarly named imported scan must never enable a generated rule.
    const recipe=surfaceFrom(source.fileName) && terrainFile(source.fileName);
    const generated=!!(recipe && metadata.sha256 && recipe.size===metadata.byteLength &&
      (await scanMetadata(recipe,await recipe.arrayBuffer())).sha256===metadata.sha256);
    return await applyProject(verifiedProject, {
      generated,modelRoot: root, token, modelBytes: bytes, file, recovered: pendingDraft, approval: pendingApproval,
    });
  } catch (error) {
    if (token === loadToken) projectMessage(error.name === "AbortError"
      ? "Scan analysis cancelled. Choose the model again to retry, or cancel opening."
      : `Could not open project: ${error.message} The current scene is unchanged; retry or cancel.`);
  } finally {
    if (token === loadToken) finishLoading();
  }
}
// One in-memory undo point with the existing scan File or buffer.
function priorScene(replace) {
  const model=objects.find(o=>o.kind==='model');
  return {project:structuredClone(projectData()), generated:!!model?.generated,
    file:model?.exportScanFile, bytes:model?.exportScanBytes,
    prompt:$(replace?'gamePrompt':'firstIdea').value};
}
function offerSurfaceUndo(previous,de) {
  const undo=$('undoSurface'), created=drafts.fingerprint();
  undo.hidden=false;
  undo.textContent=de?'Spiel rückgängig machen':'Undo game';
  undo.onclick=async()=>{
    if (walkPlayer || testMode || pendingProject || !$('loadingOverlay').hidden) return;
    if (created!==drafts.fingerprint()) return projectMessage('Scene edited. Undo your changes first to protect them.');
    const token=++loadToken;
    showLoading('Restoring previous draft…');
    try {
      const bytes=previous.bytes ?? await previous.file?.arrayBuffer();
      if (token!==loadToken) return;
      const ok=await applyProject(previous.project,{token,approval:created,generated:previous.generated,
        file:previous.file,modelBytes:bytes,modelRoot:bytes?await decodeGLB(bytes):null});
      if (!ok) return;
      if (previous.project.objects.length) drafts.beginEditedScene();
      const input=$(previous.project.objects.some(o=>o.kind==='model')?'gamePrompt':'firstIdea');
      input.value=previous.prompt;
      input.dispatchEvent(new Event('input'));
      input.focus({preventScroll:true});
      projectMessage(de?'Vorheriger Entwurf wiederhergestellt.':'Previous draft restored.');
    } catch(error) { projectMessage(error.message); }
    finally { if (token===loadToken) finishLoading(); }
  };
}
async function createFromBrief(plan, signal, stage, replace=false) {
  if (pendingProject || walkPlayer || testMode || !replace && objects.some(o=>o.kind==='model'))
    throw Error('Finish opening your scene first. Your idea is still here.');
  const token=++loadToken, de=plan.language==='de';
  const cancel=()=>activeScanAnalysis?.abort();
  signal.addEventListener('abort',cancel,{once:true});
  const initial=drafts?.fingerprint();
  let previous,preparedLook;
  async function attemptGame() {
    signal.throwIfAborted();
    const before=plan.surface?.revision ? projectData() : undefined;
    const {project,bytes,file}=await buildWorld(plan,before);
    stage(de?'Modelle laden…':'Preparing models…');
    for (const assetId of new Set(plan.surface?.revision ? [] : project.scenery?.filter(o=>o.kind==='asset').map(o=>o.assetId))) {
      const group=project.scenery.filter(o=>o.assetId===assetId);
      try { await prepareAssets(group,{signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])}); }
      catch {
        signal.throwIfAborted();
        group.forEach(replaceMissingAsset);
        plan.approximated.push(assetId==='lighthouse-small-v1' ?
          (de?'Lokaler Leuchtturm aus Grundformen.':'Built a simple lighthouse from shapes.') :
          (de?'Bäume ersetzen fehlende Palmen.':'Trees replace unavailable palms.'));
      }
    }
    const refreshVersion=()=>{project.version=projectVersion(project.gameplay,project.route,project.presentation,project.timeLimit,project.scenery,project.objects);};
    refreshVersion();
    serializeProject(project);
    stage(de?'Weg und Ziele prüfen…':'Testing the route and goals…');
    const modelRoot=await decodeGLB(bytes);
    // The review confirms a revision of this exact draft, not a switch
    // to another world. Keep the slot and reject stale edits at commit.
    const revision=!!plan.surface?.revision;
    const ok=await applyProject(project,{token,file,modelRoot,modelBytes:bytes,generated:true,signal,
      revision,approval:revision?initial:null,
      async verify(prepared) {
        if(initial!==drafts?.fingerprint()) throw Error('Scene changed. Please try again.');
        stage(de?'Spiel bis zum Ziel testen…':'Playing through to the finish…');
        const staged=prepared.map(({data,root,scan})=>({...data,root,scan}));
        if (plan.surface) {
          const walk=analyzeWalk(staged,project.walk);
          walk.spawn=new THREE.Vector3().fromArray(project.walk.spawn);
          let verifiedPairs;
          plan.surface.proof=proveSurface(walk,project,{...plan.surface.required,lighthouse:plan.lighthouse,de},
            pairs=>{verifiedPairs=pairs;});
          const rule=plan.surface.required;
          const options=tidalOptions(staged,project.scenery||[],project.gameplay,project.presentation,rule);
          preparedLook=buildTide(options,plan.surface.history);
          await reviewSurface(plan,signal,before,verifiedPairs);
          signal.throwIfAborted();
          if (initial!==drafts?.fingerprint()) throw Error('Scene changed. Please try again.');
          previous=priorScene(replace);
          return;
        }
        for (let attempt=0;attempt<3;attempt++) {
          try {
            rehearse(analyzeWalk(staged,project.walk),project);
            return;
          } catch(error) {
            // Move only problem obstacles. Never weaken the objective or
            // delete a required interaction to make the check succeed.
            const hurdles=prepared.filter(e=>e.data.name==='Hurdle');
            if (attempt===0 && hurdles.length) {
              for(const {data,root} of hurdles) {
                data.transform.position[0]=3;
                data.initial=structuredClone(data.transform);
                restorePose(root,data.transform);
              }
              plan.approximated.push(de?'Hürden auf eine Nebenspur verschoben.':'Moved hurdles to a side lane.');
            } else if(attempt<2 && project.gameplay.some(o=>o.type==='enemy'&&o.radius>1)) {
              for(const o of project.gameplay) if(o.type==='enemy') o.radius=.7;
              plan.approximated.push(de?'Patrouillenradius reduziert.':'Reduced patrol radius.');
            } else throw error;
          }
        }
      }});
    if (!ok) return;
    if(revision) drafts?.check();
    else drafts?.beginEditedScene();
    $('gamePrompt').value='';
    $('gamePrompt').oninput();
    projectMessage(de?'Spiel erstellt. Speichern sichert den Entwurf.':'Game created. Save to keep your game.');
    if (preparedLook) {
      tideCache=preparedLook;
      preparedLook=null;
    }
    if (previous) offerSurfaceUndo(previous,de);
    return project;
  }
  try {
    for (;;) {
      try { return await attemptGame(); }
      catch (error) {
        if (!plan.surface || !(error instanceof SurfaceMismatch)) throw error;
        if (!repairSurface(plan.surface,error))
          throw Error([...plan.surface.history,(de?'Offen · ':'Open · ')+error.message,
            de?'Entwurf unverändert.':'Draft kept.'].join(' '));
        stage(de?'Regel korrigieren und erneut spielen…':'Correcting rule and replaying…');
      }
    }
  } finally {
    preparedLook?.art.dispose();
    signal.removeEventListener('abort',cancel);
    finishLoading();
  }
}
async function applyProject(project, {
  generated=false, verify, signal, revision=false,
  modelRoot = null, token = loadToken, modelBytes = null, file = null, recovered = null, approval = null,
} = {}) {
  const prepared = [];
  let approved = true;
  try {
    // Validate geometry and transformed bounds before replacing the current scene.
    for (const data of project.objects) {
      const root = data.kind === "model" ? modelRoot : primitiveRoot(data.color);
      const preparedEntry = { data, root };
      prepared.push(preparedEntry);
      if (data.kind === "model") preparedEntry.scan = await prepareImportedScan(root, data.cleanup);
      restorePose(root, data.initial);
      boundsFor(root);
      restorePose(root, data.transform);
      boundsFor(root);
      localBoundsFor(root);
    }
    signal?.throwIfAborted();
    if (verify) await verify(prepared);
    // Reconstruct scan copies before discarding the old scene. The new scan
    // is available here and has already passed the project checksum check.
    const copies = project.gameplay.filter(o => o.scanCopy);
    if (copies.length && token === loadToken)
      await restoreScanCopies(prepared.find(e => e.root === modelRoot), copies, token);
    await prepareItems(project.scenery,decodeGLB);
    // Complete library checks before replacing or discarding any current work.
    if (project.scenery?.some(item => item.kind === 'asset')) {
      const count = offlineAssets === undefined ? onlineDownloadsNeeded(project.scenery) : 0;
      if (count) {
        approved = token === loadToken && window.confirm(
          `Download ${count} online model${count === 1 ? '' : 's'} to open this project? GitHub or tevy.dev receives the model file requests. Your scan and project stay here.`
        );
      }
      if (approved && token === loadToken) {
        const download = count ? new AbortController() : null;
        if (download) {
          activeModelDownload = download;
          $("loadProgress").textContent = "Downloading and verifying library models…";
        }
        try {
          await prepareAssets(project.scenery, { embedded: offlineAssets, allowOnline: count > 0, signal: download?.signal });
        } finally {
          if (activeModelDownload === download) activeModelDownload = null;
        }
      }
    }
  } catch (error) {
    for (const { root, scan } of prepared) { disposeScan(scan); cleanNode(root); }
    if (modelRoot && !prepared.some(({ root }) => root === modelRoot)) cleanNode(modelRoot);
    throw error;
  }
  // Wait until both the project and its scan have validated. A failed import
  // should not cost the current scene, or even ask whether to replace it.
  // The source may have changed while choosing a GLB or reviewing a prior scene.
  const current = () => !signal?.aborted && token === loadToken && (!drafts || drafts.isCurrent(recovered)) &&
    (!revision || approval===drafts?.fingerprint());
  const confirmed = approved && current() && (!drafts || approval === drafts.fingerprint() || await drafts.confirmReplacement());
  if (!confirmed || !current()) {
    for (const { root, scan } of prepared) { disposeScan(scan); cleanNode(root); }
    if (token === loadToken) {
      clearPendingProject();
      projectMessage(drafts && !drafts.isCurrent(recovered)
        ? "This copy changed or was deleted in another tab. Your scene is unchanged. Reopen Drafts to review it."
        : "Opening cancelled. Your scene is unchanged.");
    }
    return false;
  }
  resetTest();
  starter = null;
  mapFit = null;
  clearTide();
  $('undoSurface').hidden=true;
  $('undoSurface').onclick=null;
  $('createdGame').hidden=true;
  prompts?.reset(!generated && !!modelRoot && !objects.some(o => o.kind === 'model'));
  for (const entry of [...objects]) removeEntry(entry);
  sceneryLayer.load(project.scenery || []);
  releaseUnusedAssets(sceneryLayer.items);
  forgetItems(sceneryLayer.items,cleanNode);
  setTimeLimit(project.timeLimit);
  collidersVisible = !offlineGame && project.editor.collidersVisible;
  $("colliderToggle").classList.toggle("on", collidersVisible);
  for (const { data, root, scan } of prepared) {
    const entry = addEntry(root, data.name, data.kind);
    entry.id = data.id;
    entry.portal = data.portal;
    entry.source = data.source;
    entry.firstPerson = project.editor.firstPerson && data.kind === "model";
    entry.generated = generated && data.kind === "model";
    entry.scan = scan;
    if (!offlineGame && data.kind === "model") {
      if (modelBytes?.byteLength <= MAX_EMBEDDED_SCAN_BYTES) entry.exportScanBytes = modelBytes;
      else entry.exportScanFile = file;
    }
    entry.bodyType = data.bodyType;
    entry.collider = data.collider;
    entry.initial = {
      position: new THREE.Vector3().fromArray(data.initial.position),
      quaternion: new THREE.Quaternion().fromArray(data.initial.quaternion),
      scale: new THREE.Vector3().fromArray(data.initial.scale),
    };
    restorePose(root, data.transform);
    refreshCollider(entry);
  }
  savedPickups=offlineGame?[]:project.resume||[];
  gameplayEditor.load(project.gameplay);
  applyPresentation(project.presentation);
  scanEditor.cropping=false; scanEditor.update();
  setTool(project.editor.tool);
  select(objects.find((o) => o.id === project.editor.selectedId) || null);
  updateStats();
  // Clear pending orbit damping before restoring the saved view.
  orbit.enableDamping = false;
  orbit.update();
  camera.position.fromArray(project.editor.camera.position);
  orbit.target.fromArray(project.editor.camera.target);
  camera.near = project.editor.camera.near;
  camera.far = project.editor.camera.far;
  camera.updateProjectionMatrix();
  orbit.update();
  orbit.enableDamping = true;
  clearPendingProject();
  walkSettings = { ...project.walk };
  $("walkSlope").value = walkSettings.slope; $("walkArea").value = walkSettings.minArea; $("walkStep").value = walkSettings.stepHeight;
  rebuildWalk();
  if (walkData?.spawn && project.editor.bridgePath) walkData.bridgePath = project.editor.bridgePath;
  setGameRoute(project.route);
  updateGameReadiness();
  showPanel('promptPanel', false);
  if(!revision) drafts?.beginScene(recovered);
  projectMessage(recovered ? "Draft restored. Save Project to keep a copy."
    : generated ? "Generated world opened. Save Project keeps your edits."
    : originalModelName(project.objects.find(o => o.kind === 'model')?.source?.fileName)
      ? "Project opened. Keep your original model or its GLB copy."
      : "Project opened. Keep the original GLB and save your changes before leaving.");
  return true;
}
function select(entry, keepGameplay = false) {
  requestDraw();
  if (entry || keepGameplay) prompts?.controls.clear();
  if (!keepGameplay) gameplayEditor.select(null, false);
  selected = entry;
  transform.detach();
  $("noSelection").hidden = !!entry;
  $("objectProperties").hidden = !entry;
  $("transformPanel").hidden = !entry;
  $("focusBtn").disabled = !entry;
  $("groundBtn").disabled = !entry;
  $("resetTransformBtn").disabled = !entry;
  $("selectionLabel").textContent = entry ? entry.name : "No object selected";
  $("inspectorTitle").textContent = entry ? entry.name : "Scene";
  $("objectName").value = entry?.name || "";
  $("objectType").textContent = entry
    ? entry.kind === "primitive"
      ? "PRIMITIVE"
      : "GLB MODEL"
    : "EMPTY";
  document
    .querySelectorAll("[data-body]")
    .forEach((b) =>
      b.classList.toggle(
        "selected",
        b.dataset.body === (entry?.bodyType || "static"),
      ),
    );
  $("colliderShape").value = entry?.collider || "box";
  if (entry) setCollider(entry.collider);
  else $("collisionDimensions").textContent = "No collider yet";
  if (entry && !testMode && !walkPlayer && !spawnMode && tool !== "select") {
    transform.attach(entry.root);
    transform.enabled = true;
  }
  syncInspector();
  renderObjectList();
}
function renderObjectList() {
  const list = $("objectList");
  list.replaceChildren();
  for (const o of objects) {
    const b = document.createElement("button");
    b.className = `object-chip${o === selected ? " selected" : ""}`;
    b.innerHTML = `<span class="object-icon">${o.kind === "primitive" ? "◇" : "▧"}</span><span></span><em>${o.bodyType === "dynamic" ? "PHYSICS" : "STATIC"}</em>`;
    b.children[1].textContent = o.name;
    b.onclick = () => select(o);
    list.append(b);
  }
  sceneryLayer.items.forEach((item, index) => {
    const button = document.createElement('button');
    button.className = 'object-chip scenery-chip';
    button.classList.toggle('selected', prompts?.controls.activeId === item.id);
    button.dataset.scenery = item.id;
    button.textContent = sceneryName(item, index);
    button.onclick = () => prompts?.selectObject(item.id);
    list.append(button);
  });
}
function focus(entry = selected) {
  const root = entry?.root || sceneryLayer.rootFor(prompts?.controls.activeId);
  if (!root) return;
  const b = boundsFor(root),
    size = Math.max(...b.size.toArray());
  orbit.target.copy(b.center);
  const d = Math.max(size * 1.9, 2.8);
  camera.position.copy(b.center).add(new THREE.Vector3(d * 0.75, d * 0.55, d));
  camera.near = Math.max(0.01, d / 500);
  camera.far = Math.max(500, d * 30);
  camera.updateProjectionMatrix();
  orbit.update();
}
function refreshCollider(entry) {
  if (!entry) return;
  requestDraw();
  const checkScale = entry.kind === 'model' && !walkData && !testMode && !walkPlayer;
  const couldFit = checkScale && canFitMap(entry);
  const b = localBoundsFor(entry.root),
    worldCenter = entry.root.localToWorld(b.center.clone()),
    worldScale = entry.root.getWorldScale(new THREE.Vector3());
  entry.overlay.position.copy(worldCenter);
  entry.overlay.quaternion.copy(
    entry.root.getWorldQuaternion(new THREE.Quaternion()),
  );
  entry.overlay.scale.set(
    b.size.x * worldScale.x,
    b.size.y * worldScale.y,
    b.size.z * worldScale.z,
  );
  entry.overlay.visible = collidersVisible;
  entry.localCollider = { size: b.size.clone(), center: b.center.clone() };
  const s = b.size
    .clone()
    .multiply(
      new THREE.Vector3(
        Math.abs(worldScale.x),
        Math.abs(worldScale.y),
        Math.abs(worldScale.z),
      ),
    );
  $("collisionDimensions").textContent =
    `${s.x.toFixed(2)} × ${s.y.toFixed(2)} × ${s.z.toFixed(2)} units`;
  // The guide needs the new dimensions on reset, including when an earlier
  // edit already invalidated the walk data.
  invalidateWalk();
  if (checkScale && (couldFit !== canFitMap(entry) || (mapFit && mapFit.signature !== signature())))
    updateGameReadiness();
}
function syncInspector() {
  if (!selected) return;
  selected.root.updateMatrixWorld(true);
  const p = selected.root.position,
    r = selected.root.rotation,
    s = selected.root.scale;
  for (const input of document.querySelectorAll("[data-vector]")) {
    const v =
      input.dataset.vector === "position"
        ? p
        : input.dataset.vector === "scale"
          ? s
          : r;
    const n =
      input.dataset.vector === "rotation"
        ? THREE.MathUtils.radToDeg(v[input.dataset.axis])
        : v[input.dataset.axis];
    if (document.activeElement !== input) input.value = Number(n.toFixed(2));
  }
  refreshCollider(selected);
}
function applyInput(input) {
  if (!selected || testMode || walkPlayer) return;
  const key = input.dataset.axis,
    kind = input.dataset.vector,
    n = Number(input.value);
  const v =
    kind === "position"
      ? selected.root.position
      : kind === "scale"
        ? selected.root.scale
        : selected.root.rotation;
  const previous = v[key];
  try {
    if (input.value === '' || !Number.isFinite(n) || Math.abs(n) > 1e6)
      throw new Error("Enter a value between −1,000,000 and 1,000,000.");
    if (kind === "scale" && (Math.abs(n) < 0.01 || Math.abs(n) > 10000))
      throw new Error("Use a scale magnitude from 0.01 to 10,000.");
    v[key] = kind === "rotation" ? THREE.MathUtils.degToRad(n) : n;
    boundsFor(selected.root);
  } catch (error) {
    v[key] = previous;
    input.value = Number((kind === "rotation" ? THREE.MathUtils.radToDeg(previous) : previous).toFixed(2));
    notify(error.message);
  }
  syncInspector();
}
function setBodyType(type) {
  if (!selected || testMode || walkPlayer) return;
  selected.bodyType = type;
  if (selected.portal) rebuildWalk();
  document
    .querySelectorAll("[data-body]")
    .forEach((b) => b.classList.toggle("selected", b.dataset.body === type));
  $("objectList")
    .querySelectorAll(".object-chip")
    .forEach((b, i) => {
      if (objects[i] === selected)
        b.lastElementChild.textContent =
          type === "dynamic" ? "PHYSICS" : "STATIC";
    });
  $("objectType").textContent =
    selected.kind === "primitive" ? "PRIMITIVE" : "GLB MODEL";
}
function setCollider(name) {
  if (!selected) return;
  selected.collider = name;
  $("colliderNote").textContent =
    name === "compound"
      ? "Segmented bounds reduce some empty space; still an approximation."
      : "Fast box approximation. Scan detail is visual only.";
}
function groundSelected() {
  if (walkPlayer || testMode || !selected) return;
  const b = boundsFor(selected.root);
  selected.root.position.y -= b.box.min.y;
  selected.root.updateMatrixWorld(true);
  syncInspector();
}
function resetTransform() {
  if (walkPlayer || testMode || !selected) return;
  selected.root.position.copy(selected.initial.position);
  selected.root.quaternion.copy(selected.initial.quaternion);
  selected.root.scale.copy(selected.initial.scale);
  selected.root.updateMatrixWorld(true);
  syncInspector();
}

function makeBody(entry) {
  const b = localBoundsFor(entry.root),
    position = entry.root.position,
    shapeType = entry.collider,
    scale = entry.root.scale;
  const body = new CANNON.Body({
    mass: entry.bodyType === "dynamic" ? 1 : 0,
    type:
      entry.bodyType === "dynamic" ? CANNON.Body.DYNAMIC : CANNON.Body.STATIC,
    position: new CANNON.Vec3(position.x, position.y, position.z),
    material: new CANNON.Material({ friction: 0.58, restitution: 0.08 }),
  });
  body.quaternion.set(
    entry.root.quaternion.x,
    entry.root.quaternion.y,
    entry.root.quaternion.z,
    entry.root.quaternion.w,
  );
  const s = b.size
      .clone()
      .multiply(
        new THREE.Vector3(
          Math.abs(scale.x),
          Math.abs(scale.y),
          Math.abs(scale.z),
        ),
      ),
    c = b.center.clone().multiply(scale); // Body rotation already applies to this local offset.
  if (shapeType === "compound" && entry.kind === "model" && s.y > 0.3) {
    const segment = s.y / 3;
    for (let i = 0; i < 3; i++)
      body.addShape(
        new CANNON.Box(
          new CANNON.Vec3(
            Math.max(s.x * 0.42, 0.03),
            Math.max(segment * 0.48, 0.03),
            Math.max(s.z * 0.42, 0.03),
          ),
        ),
        new CANNON.Vec3(c.x, c.y - s.y / 2 + segment * (i + 0.5), c.z),
      );
  } else
    body.addShape(
      new CANNON.Box(
        new CANNON.Vec3(
          Math.max(s.x / 2, 0.025),
          Math.max(s.y / 2, 0.025),
          Math.max(s.z / 2, 0.025),
        ),
      ),
      new CANNON.Vec3(c.x, c.y, c.z),
    );
  return body;
}
function startTest() {
  scanner?.stopSuggestions();
  if (!$("loadingOverlay").hidden) return;
  scanEditor.cancelPreview();
  setSpawnMode(false);
  if (walkPlayer) stopWalk();
  if (testMode) return;
  testMode = true;
  gameplayEditor.lock(true);
  updateGameReadiness();
  for (const entry of objects) {
    entry.body = makeBody(entry);
    world.addBody(entry.body);
    entry.root.visible = true;
    entry.testStart = {
      position: entry.root.position.clone(),
      quaternion: entry.root.quaternion.clone(),
      scale: entry.root.scale.clone(),
    };
  }
  transform.detach();
  transform.enabled = false;
  orbit.enabled = true;
  $("toast").classList.remove("show");
  $("testBtn").textContent = "■ Stop test";
  $("testBanner").hidden = false;
  $("sceneStatus").textContent = "PHYSICS TEST";
  $("testBanner").style.display = "flex";
  $("resetTestBanner").onclick = resetTest;
}
function resetTest() {
  setSpawnMode(false);
  if (walkPlayer) stopWalk();
  if (!testMode) return;
  requestDraw();
  for (const e of objects) {
    if (e.body) world.removeBody(e.body);
    e.body = null;
    e.root.position.copy(e.testStart.position);
    e.root.quaternion.copy(e.testStart.quaternion);
    e.root.scale.copy(e.testStart.scale);
    e.testStart = null;
    e.root.visible = true;
    e.root.updateMatrixWorld(true);
    refreshCollider(e);
  }
  if (dragging) {
    dragging = null;
  }
  testMode = false;
  gameplayEditor.lock(false);
  $("testBtn").textContent = 'Physics Test';
  updateGameReadiness();
  $("testBanner").hidden = true;
  $("testBanner").style.display = "none";
  $("sceneStatus").textContent = "EDITOR MODE";
  transform.enabled = !!selected && tool !== "select";
  if (selected && tool !== "select") transform.attach(selected.root);
  orbit.enabled = true;
  syncInspector();
}
function canvasPointer(e) {
  const rect = canvas.getBoundingClientRect();
  pointer.set(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointer, camera);
}
// OrbitControls shares the canvas with selection and placement. Only a
// completed tap can edit the scene. A drag, pinch or cancellation cannot.
let tap = null;
function onPointerDown(e) {
  tap = null;
  if (walkPlayer || e.button !== 0 || !e.isPrimary || transform.dragging) return;
  if (!testMode) {
    tap = { id:e.pointerId, x:e.clientX, y:e.clientY, walk:walkData,
      moving:prompts?.controls.moving, picking:prompts?.picking, spawn:spawnMode };
    return;
  }
  canvasPointer(e);
  // Drag only the visible body under the cursor, regardless of list order.
  const entry = entryAt(scanHit());
  if (entry?.body && entry.body.mass > 0) {
    dragging = entry;
    entry.body.type = CANNON.Body.KINEMATIC;
    entry.body.mass = 0;
    entry.body.updateMassProperties();
    dragPlane.constant = -entry.body.position.y;
    raycaster.ray.intersectPlane(dragPlane, planeHit);
    dragOffset
      .set(
        entry.body.position.x,
        entry.body.position.y,
        entry.body.position.z,
      )
      .sub(planeHit);
    orbit.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
}
function scanHit() {
  return raycaster.intersectObjects(objects.map(o => o.root), true)[0];
}
function entryAt(hit) {
  let root = hit?.object;
  while (root && root.parent !== scene) root = root.parent;
  return objects.find(o => o.root === root) || null;
}
function editorTap(e) {
  canvasPointer(e);
  const hit = scanHit();
  if (prompts?.picking) return prompts.placePad(hit?.point);
  if (prompts?.controls.moving) return prompts.controls.place(hit?.point);
  if (spawnMode) {
    if (hit) { setManualSpawn(hit.point.clone().add(new THREE.Vector3(0,0.04,0)).toArray()); setSpawnMode(false); }
    return;
  }
  const gameHit = gameplayEditor.pick(raycaster);
  const item = sceneryLayer.pick(raycaster);
  const ownAction = item && gameHit && attachedTo(sceneryLayer.items.find(o => o.id === item.id),
    gameplayEditor.definitions.find(o => o.id === gameHit.id));
  if (item && (!hit || item.distance <= hit.distance) && (!gameHit || ownAction || item.distance < gameHit.distance)) {
    prompts?.selectObject(item.id);
    return;
  }
  if (gameHit && (!hit || gameHit.distance <= hit.distance)) {
    gameplayEditor.select(gameHit.id);
    showPanel('gamePanel');
    return;
  }
  if (!hit && tool !== 'select') return;
  prompts?.controls.clear();
  select(entryAt(hit));
}
function movedAway(e) {
  return Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > (e.pointerType === 'touch' ? 9 : 5);
}
function onPointerMove(e) {
  if (tap?.id === e.pointerId && movedAway(e)) tap = null;
  if (!dragging) return;
  canvasPointer(e);
  if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
    const p = planeHit.add(dragOffset);
    dragging.body.position.set(p.x, Math.max(0.3, p.y), p.z);
    dragging.body.velocity.setZero();
    dragging.body.angularVelocity.setZero();
  }
}
function onPointerUp(e) {
  const pick = tap?.id === e.pointerId && e.type === 'pointerup' && !movedAway(e) &&
    !walkPlayer && !testMode && !transform.dragging && walkData === tap.walk &&
    tap.moving === prompts?.controls.moving && tap.picking === prompts?.picking && tap.spawn === spawnMode;
  tap = null;
  if (pick) editorTap(e);
  if (!dragging) return;
  dragging.body.type = CANNON.Body.DYNAMIC;
  dragging.body.mass = 1;
  dragging.body.updateMassProperties();
  dragging.body.wakeUp();
  dragging = null;
  orbit.enabled = true;
}
canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointercancel", onPointerUp);
canvas.addEventListener("lostpointercapture", e => {
  if (tap?.id === e.pointerId) tap = null;
});
function signature() {
  return JSON.stringify(objects.map(e => [e.id, e.portal, e.portal ? e.bodyType : null, ...e.root.position.toArray(), ...e.root.quaternion.toArray(), ...e.root.scale.toArray()]));
}
// Extra triggers or sentries need not erase a generated path. Moving a
// checkpoint or the start does, even when the scene still passes validation.
function routeFingerprint() {
  return JSON.stringify([walkData?.spawn?.toArray(),
    gameplayEditor.definitions.filter(o => o.type === 'collectible' || o.type === 'goal')
      .map(o => [o.id, o.position, o.size, o.enabled, o.requireAll])]);
}
function setGameRoute(route) {
  gameRoute = matchesRoute(route, walkData?.spawn, gameplayEditor.definitions) ? route : null;
  routeKey = gameRoute ? routeFingerprint() : '';
}

function updateGuide(blockers, notes) {
  const model = objects.find(entry => entry.kind === 'model');
  syncTexture?.(model);
  const hasScan = Boolean(model);
  const empty = !objects.length && !gameplayEditor.definitions.length;
  const playing = Boolean(walkPlayer || testMode);
  const hasRules = gameplayEditor.definitions.some(o => o.type !== 'launchpad');
  const title = $('playState');
  const ready = !blockers.length && !notes.length;
  const issue = notes.find(note => note.sceneryId);
  $('sceneryNotice').hidden = !issue || playing || !!offlineGame;
  $('sceneryIssue').textContent = issue?.message || '';
  $('fixScenery').onclick = issue ? () => prompts?.selectObject(issue.sceneryId, true) : null;
  title.textContent = !hasScan ? 'No scan' : !walkData?.spawn ? 'Check spawn' :
    issue ? 'Review objects' : !hasRules ? 'Walk ready' : ready ? 'Ready to play' : 'Review game';
  title.dataset.ready = String(!issue && (ready || (!hasRules && !!walkData?.spawn)));
  const picked=playing?0:resumeItems().length;
  $('resumeGame').hidden=!picked;
  if(picked && gameplayEditor.definitions.some(o=>o.checkpointGate || o.optional)) {
    const flags=gameplayEditor.definitions.filter(o=>o.type==='checkpoint' && resumeItems().includes(o.id)).length;
    $('resumeGame').textContent='Resume · '+flags+' flags · '+(picked-flags)+' pickups';
  } else if(picked) $('resumeGame').textContent='Resume · '+picked+' / '+gameplayEditor.definitions.filter(o=>o.type==='collectible').length+' collected';
  $('gameBtn').disabled = playing || !hasScan || !hasRules;
  $('testBtn').disabled = !!walkPlayer || !objects.length;
  $('gameModeRow').hidden = !hasScan || (!hasRules && $('gameMode').value === '0') || playing;
  $('exportPlayableBtn').hidden = !!activeExport || !hasScan || !hasRules;
  $('cancelExport').hidden = !activeExport;
  $('welcomeGuide').hidden = hasScan || playing;
  // A stale success card hides the repair controls after a manual edit.
  if (!hasScan || playing || !hasRules || !ready) $('createdGame').hidden = true;
  $('promptPaused').hidden = !playing;
  $('openExampleBtn').hidden = empty;
  $('newSceneBtn').hidden = empty;
  $('aiTransfer').hidden = empty;
  $('aiSaveScan').hidden = !hasScan;
  const converted = originalModelName(model?.source?.fileName);
  const downloadLabel = converted ? 'Download GLB copy' : 'Download original GLB';
  if ($('downloadScan').textContent !== downloadLabel) {
    $('downloadScan').textContent = downloadLabel;
    $('downloadScan').title = converted ? 'Save the converted model to reopen your project' : 'Download the original GLB to reopen your saved project';
    $('aiSaveScan').textContent = converted ? 'Save GLB copy' : 'Save original GLB';
  }
  $('downloadScan').hidden = !model?.exportScanBytes && !model?.exportScanFile;
  $('exportPlayableBtn').disabled = !!activeExport || blockers.length > 0 || !model?.source?.sha256 || $('downloadScan').hidden;
  const exportNote = $('exportNote');
  const cropped = model?.scan?.cleanup.crop;
  exportNote.hidden = !hasScan || !!(model.source?.sha256 && model.exportScanBytes && !cropped);
  if (!exportNote.hidden) {
    const warning = cropped ? 'The ZIP includes the full original scan, even areas removed by cropping.' : '';
    const hint = !model.source?.sha256 ? 'Reopen the model over HTTPS or localhost to enable ZIP export.'
      : model.exportScanFile ? 'Large ZIP · Extract both files and choose scan.glb when the game opens.' : '';
    exportNote.textContent = [warning, hint].filter(Boolean).join(' ');
  }
  document.querySelector('[data-panel="scanPanel"]').disabled = !hasScan;
  $('nextStep').hidden = !hasScan || playing;
  const canCreate = !hasRules && !!walkData?.spawn;
  $('starterBtn').hidden = $('starterOptions').hidden = !canCreate;
  $('portalGameBtn').hidden = !canCreate || !portalRoute(walkData);
  const needsStart = !walkData?.spawn;
  $('promptPanel').hidden = !hasScan || playing || !!offlineGame;
  $('createTools').classList.toggle('needs-start', needsStart);
  $('stepTitle').textContent = needsStart ? 'Find a player start' : canCreate ? 'Quick start' : 'Next step';
  $('gamePrompt').setAttribute('aria-describedby', needsStart ? 'stepHint promptHelp' : 'promptHelp');
  prompts?.refresh(playing);
  if (mapFit && (mapFit.model !== model || mapFit.signature !== signature())) mapFit = null;
  const canFit = canFitMap(model);
  syncScanSize(model);
  $('fitScanBtn').hidden = !canFit;
  $('undoFitBtn').hidden = !!gameplayEditor.definitions.length || !mapFit || !!sceneryLayer.items.length;
  if (canFit) $('fitScanBtn').textContent = 'Fit scan to 40 m';
  if (starter && (!hasScan || starter.snapshot !== JSON.stringify(gameplayEditor.definitions))) starter = null;
  if (starter && walkData?.spawn && !walkData.spawn.equals(starter.spawn)) starter.hint = '';
  $('undoStarterBtn').hidden = !starter;
  const repair = $('repairBtn');
  repair.hidden = false;
  let hint;
  if (canFit && !walkData?.spawn) {
    const uncertainSize = !scanScale(model.overlay.scale.toArray().map(Math.abs)).miniature;
    hint = model.autoFitFailed
      ? 'Scaling alone did not find a floor. Check the scan orientation and place a start on clear ground to enable previews.'
      : uncertainSize ? 'No clear floor for a player start. Check the scan orientation and review the size in Walk settings.'
      : 'Fit the scan to find a player start and enable previews. Your original GLB stays unchanged.';
    repair.hidden = !model.autoFitFailed && !uncertainSize;
    repair.textContent = 'Check walk settings';
    repair.onclick = () => showPanel('walkPanel');
  } else if (!walkData) {
    hint = 'Recalculate the floor to find a player start and enable previews.';
    repair.textContent = 'Recalculate surfaces';
    repair.onclick = () => {
      if (!rebuildWalk()) showPanel('walkPanel');
    };
  } else if (!walkData.spawn) {
    hint = 'Place a player start on clear ground in Walk settings to enable previews.';
    repair.textContent = 'Check walk settings';
    repair.onclick = () => showPanel('walkPanel');
  } else if (hasRules && !ready) {
    hint = blockers[0] || notes[0]?.message || 'Check the placement of gameplay objects before exporting.';
    repair.textContent = 'Review gameplay';
    repair.onclick = () => {
      const target=checkPaths()?.target;
      const part=target && objects.find(o=>o.id===target);
      if(part) {
        select(part); showPanel('objectPanel'); focus(part);
      } else {
        showPanel('gamePanel');
        if(target && gameplayEditor.nodes.has(target)) {
          gameplayEditor.select(target);
          focus({root:gameplayEditor.nodes.get(target)});
          $('gameObjectSelect').focus();
        }
      }
    };
  } else {
    repair.hidden = true;
    hint = canCreate ? ($('portalGameBtn').hidden ? 'Or try a gem hunt with a return goal.' :
      'Take the portal, collect a gem across the bridge and bring it back.') :
      ((gameRoute || walkData?.bridgePath) && starter?.hint) || 'Start Game Test to try your route. Save Project keeps your edits.';
  }
  if ($('stepHint').textContent !== hint) $('stepHint').textContent = hint;
  // Keep actual actions and repairs visible without repeating the Play button.
  const onlySceneryNotes = !blockers.length && notes.every(note => note.sceneryId);
  if (hasRules && onlySceneryNotes && !starter && !canFit && !needsStart) $('nextStep').hidden = true;
}

function canResizeScan(model) {
  return !!model && objects.length === 1 && !gameplayEditor.definitions.length && !sceneryLayer.items.length;
}
function canFitMap(model) {
  return canResizeScan(model) && !mapFit && scanScale(model.overlay.scale.toArray().map(Math.abs)).canFit;
}
function syncScanSize(model) {
  const panel = $('scanSize');
  panel.hidden = !model;
  if (!model) return;
  const dims = model.overlay.scale.toArray().map(Math.abs);
  const info = scanScale(dims);
  const disabled = !canResizeScan(model);
  const id = model.id + ':' + dims.join(',');
  if (panel.dataset.size !== id) {
    panel.dataset.size = id;
    const [x, height, z] = dims.map(n => Number(n.toFixed(n < .1 ? 4 : 2)));
    $('measuredSize').textContent = x + ' × ' + z + ' m · ' + height + ' m high';
    $('actualLength').value = '';
    $('actualLength').placeholder = info.suggestedFactor ? String(Number((info.length * info.suggestedFactor).toFixed(3))) : 'Metres';
    $('scaleNotice').textContent = '';
  }
  $('sizeHint').textContent = disabled ? 'Set the scale before adding objects or gameplay.' :
    info.suggestedFactor ? 'These dimensions look like centimetres. Check the actual length before applying.' :
    'Enter the real length of the longer horizontal side of the bounding box. All axes scale together.';
  $('actualLength').disabled = $('applySize').disabled = disabled || !info.length;
  $('undoSize').hidden = disabled || !mapFit;
}
function refreshMap(model) {
  select(model);
  syncInspector();
  rebuildWalk();
  updateStats();
  focus(model);
}
function fitMap(model, automatic = false, length = 40) {
  const { root } = model;
  const bounds = boundsFor(root);
  const factor = scaleForLength(scanScale(model.overlay.scale.toArray().map(Math.abs)).length, length);
  let scale, position;
  try {
    ({ scale, position } = scaledPose(root, bounds, factor));
  } catch (error) {
    model.autoFitFailed = automatic;
    updateGameReadiness();
    return error.message;
  }
  const original = { model, position: root.position.clone(), scale: root.scale.clone(), settings: structuredClone(walkSettings), autoScale:model.autoScale };
  model.autoScale = automatic ? scale.x : null;
  root.scale.copy(scale);
  root.position.copy(position);
  walkSettings.spawnMode = 'auto';
  model.autoFitFailed = false;
  mapFit = { ...original, signature: signature() };
  refreshMap(model);
  if (automatic && !walkData?.spawn) {
    model.autoFitFailed = true;
    undoMapFit();
    return 'No player start found at 40 m. Original scale kept.';
  }
  if (automatic) return 'Auto-scaled to 40 m. Player start found.';
  if (length !== 40) return 'Scan scaled to ' + length + ' m. ' +
    (walkData?.spawn ? 'Player start found.' : 'Check walk settings or undo the scale.');
  return walkData?.spawn ? 'Map fitted. Start position found.' : 'Map fitted. Check walk settings or undo the scale.';
}
function undoMapFit() {
  const { model, position, scale, settings } = mapFit;
  model.autoScale = mapFit.autoScale;
  mapFit = null;
  model.root.position.copy(position);
  model.root.scale.copy(scale);
  walkSettings = settings;
  for (const [id, key] of [['walkSlope','slope'],['walkArea','minArea'],['walkStep','stepHeight']]) $(id).value = settings[key];
  refreshMap(model);
}
$('applySize').onclick = () => {
  const model = objects.find(o => o.kind === 'model');
  if (!canResizeScan(model) || gameplayEditor.busy() || pendingProject || walkPlayer || testMode || scanEditor.preview) return;
  const length = $('actualLength').valueAsNumber;
  if (!Number.isFinite(length) || length <= 0 || length > 10000) {
    $('scaleNotice').textContent = 'Enter a length above 0 and up to 10,000 metres.';
    return;
  }
  try {
    const message = fitMap(model, false, length);
    projectMessage(message);
    $('scaleNotice').textContent = message;
  } catch (error) { $('scaleNotice').textContent = error.message; }
};
$('undoSize').onclick = () => $('undoFitBtn').click();
$('fitScanBtn').onclick = () => {
  if (gameplayEditor.busy() || pendingProject || $('fitScanBtn').hidden) return;
  const message = fitMap(objects[0]);
  projectMessage(message);
  notify(message);
};
$('undoFitBtn').onclick = () => {
  if (!mapFit || $('undoFitBtn').hidden || gameplayEditor.busy() || pendingProject || mapFit.signature !== signature()) return;
  undoMapFit();
  $('scaleNotice').textContent = 'Previous size restored.';
  projectMessage('Previous map scale and walk settings restored. Your GLB is unchanged.');
};
$('starterBtn').onclick = () => startMission(false);
$('portalGameBtn').onclick = () => startMission(true);
function startMission(usePortal) {
  if (gameplayEditor.busy() || pendingProject || gameplayEditor.definitions.some(o => o.type !== 'launchpad')) return;
  const pads = gameplayEditor.definitions;
  const count = usePortal ? 1 : Number($('starterCount').value);
  if (pads.length + count + 1 > GAME_LIMITS.objects) {
    $('stepHint').textContent = `A game can have up to ${GAME_LIMITS.objects} objects. Remove jump pads or choose fewer gems to leave room for the goal.`;
    return;
  }
  invalidateWalk();
  if (!walkData?.spawn) return;
  const result = usePortal ? createPortalGame(walkData, sceneryLayer.items, pads)
    : createStarterGame(walkData, count, null, sceneryLayer.items, pads);
  if (!result) {
    $('stepHint').textContent = usePortal ? 'Could not verify the portal round trip. Check the pads and bridge in Walk Test.' :
      count === 1 ? 'No clear 2.25 m route. Move the spawn to an open area or place objects manually.' :
      'No verified round trip for this many gems. Try fewer gems or move the start to a more open area.';
    return;
  }
  setSpawnMode(false);
  result.definitions.push(...pads);
  starter = { snapshot: JSON.stringify(result.definitions), hint: result.hint, spawn: walkData.spawn.clone(), pads };
  gameplayEditor.load(result.definitions);
  setGameRoute(result.route);
  startWalk(true);
}
$('undoStarterBtn').onclick = () => {
  if (!starter || gameplayEditor.busy() || pendingProject) return;
  if (JSON.stringify(gameplayEditor.definitions) !== starter.snapshot) return;
  gameplayEditor.load(starter.pads || []);
  $('starterBtn').focus();
};

// Landing platforms are physical surfaces outside the scan's walk regions.
// Use a successful replay for this exact goal instead of a scan-only probe.
const crossings=new WeakMap();
function tidalOptions(entries,scenery,goals,settings,rule) {
  const quality=detailLevel(settings.coastQuality,touchInput.matches,softwareGraphics(renderer.getContext()));
  return {rule,objects:entries,scenery,goals,quality,presentation:settings,clean:cleanNode,
    reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
}
function tideKey(o) {
  return JSON.stringify([o.rule,o.presentation,o.quality.mobile,o.reduced,o.scenery,o.goals.map(g=>g.id),
    o.objects.map(({id,name,root,bodyType,kind})=>[id,name,bodyType,serializePose(root),
      kind==='primitive' && root.children[0].material.color.getHex()])]);
}
function buildTide(options,history) {
  return {key:tideKey(options),art:tidalScene({...options,history})};
}
function clearTide() {
  tideCache?.art.dispose();
  tideCache=null;
}
function currentTide() {
  if(shownLook.coastStyle!=='tidal' || ['original','neutral'].includes(shownLook.lighting)) {
    if(tideCache) clearTide();
    return;
  }
  const model=objects.find(o=>o.generated), rule=surfaceFrom(model?.source?.fileName);
  if(!rule?.value || model.root.position.lengthSq()>.000001 || Math.abs(model.root.quaternion.w)<.999999 ||
     model.root.scale.distanceToSquared(new THREE.Vector3(1,1,1))>.000001 ||
     model.scan?.cleanup?.crop) {clearTide();return;}
  const opts=tidalOptions(objects,sceneryLayer.items,gameplayEditor.definitions,shownLook,rule);
  if(tideCache?.key!==tideKey(opts)){
    clearTide();
    tideCache=buildTide(opts);
  }
  return tideCache.art;
}
function drawTide(art,dt) {
  const run=walkView?.surfaceRun;
  const paused=gameSession?.paused || document.hidden || document.querySelector('dialog[open]');
  if(walkView) art.update(paused?0:dt,run,walkPlayer,gameSession?.won);
  else art.update(0);
  const mute=[hemisphere,key,fill,ground,grid,...objects.filter(o=>art.hidden.has(o.id)).map(o=>o.root)];
  if(art.tower) mute.push(sceneryLayer.rootFor(art.tower.id));
  for(const def of gameplayEditor.definitions)
    if(def.type==='goal' && (walkView || gameplayEditor.selectedId!==def.id)) mute.push(gameplayEditor.nodes.get(def.id));
  const roots=objects.map(o=>o.root).concat(sceneryLayer.items.map(o=>sceneryLayer.rootFor(o.id)));
  art.render({renderer,scene,camera,mute,run,player:walkHelpers.getObjectByName('player'),roots});
}
function currentCrossing() {
  return crossingFrom(objects.find(o=>o.generated && o.kind==='model')?.source.fileName);
}
// Proofs belong to one collision mesh, spawn and rule set. A changed
// transform replaces walkData, so a previously valid route cannot leak.
const checkedPaths=new WeakMap();
function checkPaths(exporting=false) {
  const layout=currentCrossing();
  const surface=surfaceFrom(objects.find(o=>o.generated)?.source?.fileName);
  const toggle=$('gameRequireAll'),choice=surface?.choice;
  if(choice || toggle.disabled) {
    toggle.disabled=!!choice;
    toggle.labels[0].lastChild.textContent=choice ?
      ' '+crystalSummary(choice) : ' Require all collectibles';
  }
  if(!(layout || surface) || !walkData?.spawn) return;
  const key=JSON.stringify([walkData.spawn,gameplayEditor.definitions,$('gameMode').value,
    surface,surface && objects.map(o=>[o.id,o.name]),surface && sceneryLayer.items]);
  const cached=checkedPaths.get(walkData);
  // A mixed export needs a fresh win on the current collision data.
  if(cached?.key===key && !(exporting && surface?.members)) return cached.result;
  let result;
  try {
    if (surface && walkPlayer) return exporting && surface.members ?
      {failure:'Return to the editor before exporting.'} : cached?.result;
    if (surface?.members) result=crystalRoutes(walkData,projectData(),surface);
    else if (surface) {
      const data=projectData();
      const pickups=data.gameplay.filter(o=>o.type==='collectible');
      proveSurface(walkData,data,{...surface,pickups,
        lighthouse:data.gameplay.some(o=>o.id.startsWith('agc-prop:'))});
      result={surface:true,contacts:new Set(data.gameplay.map(o=>o.id))};
    } else {
      const outcomes=proveCrossing(walkData,projectData(),layout);
      result={contacts:new Set(outcomes.flatMap(o=>[o.goal,...o.flags,...o.items]))};
    }
  } catch(error) {
    result={failure:error.message,target:error.target};
  }
  checkedPaths.set(walkData,{key,result});
  return result;
}
function verifyLanding() {
  if(!walkData?.bridgePath || !walkData.spawn || !objects.some(o=>o.generated)) return;
  const key=JSON.stringify([walkData.spawn,gameplayEditor.definitions,$('gameMode').value]);
  if(crossings.get(walkData)?.key!==key) {
    let goal;
    try {
      const project=projectData();
      if(project.gameplay.filter(o=>o.type==='goal').length===1 &&
         !project.gameplay.some(o=>o.rules.some(r=>r.action.type==='finishGame'))) {
        rehearse({...walkData},project);
        goal=project.gameplay.find(o=>o.type==='goal').id;
      }
    } catch { /* Keep the original placement warning on a changed route. */ }
    crossings.set(walkData,{key,goal});
  }
  return crossings.get(walkData).goal;
}
function updateGameReadiness() {
  if (gameRoute && routeKey !== routeFingerprint()) setGameRoute(null);
  drafts?.schedule();
  const paths=checkPaths();
  const { blockers, notes } = inspectGameReadiness(gameplayEditor.definitions, {
    hasScan: objects.some(entry => entry.kind === 'model'),
    hasWalkData: Boolean(walkData),
    hasSpawn: Boolean(walkData?.spawn),
    walkData, scenery: sceneryLayer.items, route: gameRoute, timeLimit: Number($('gameMode').value),
    reachedGoal: verifyLanding(), paths,
  });
  updateGuide(blockers, notes);
  const summary = $('gameReadinessSummary');
  const status = blockers.length ? 'Review before testing' : paths?.detail ||
    (notes.length ? 'Review object placement and rules' : 'Ready for a playtest');
  summary.dataset.state = blockers.length || notes.length ? 'review' : 'ready';
  if (summary.textContent !== status) summary.textContent = status;
  const list = $('gameReadinessMessages');
  const items = blockers.map(message => {
    const item = document.createElement('li');
    item.textContent = message;
    return item;
  });
  for (const { objectId, sceneryId, message } of notes) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = message;
    button.onclick = () => {
      if (gameplayEditor.busy()) return notify('Return to the editor to inspect the object.');
      if (sceneryId) return prompts?.selectObject(sceneryId);
      const root = gameplayEditor.nodes.get(objectId);
      if (!root) return;
      gameplayEditor.select(objectId);
      focus({ root });
      $('gameObjectSelect').focus();
    };
    item.append(button);
    items.push(item);
  }
  list.replaceChildren(...items);
  list.hidden = !items.length;
}
function disposeWalk() {
  requestDraw();
  for (const node of [...walkHelpers.children]) { walkHelpers.remove(node); cleanNode(node); }
  walkData = null; walkSignature = '';
  $('walkRegions').textContent = 'Regions: not calculated';
  $('walkTiming').textContent = '';
  $('spawnStatus').textContent = 'Spawn unvalidated. Recalculate walk surfaces.';
  updateGameReadiness();
}
function invalidateWalk() {
  if (walkData && !walkPlayer && !testMode && signature() !== walkSignature) {
    // Never save a computed start from the previous transform. Authored
    // coordinates remain available for manual validation after editing.
    if (walkSettings.spawnMode === 'auto') walkSettings.spawn = null;
    disposeWalk();
    $("walkStatus").textContent = 'Scene changed. Recalculate walk surfaces before Walk Test.';
    scanEditor.updateProxyStatus();
  }
}
// Validate the complete collision set before adding or removing any parts.
// Rebuild once per operation, even for bridges with many rails and supports.
function applyConstruction({ objects: parts, present, waypoints, view }, spawnChange) {
  const ids = new Set(parts.map(o => o.id));
  const existing = objects.filter(o => ids.has(o.id));
  if ((present && (existing.length || objects.length + parts.length > 500)) ||
      (!present && (existing.length !== parts.length || existing.some(o => o.kind !== 'primitive'))))
    throw new Error('The scene changed. Preview the connection again.');
  const additions = [];
  let checked;
  try {
    for (const data of present ? parts : []) {
      const root = primitiveRoot(data.color);
      restorePose(root, data.transform);
      const entry = createEntry(root, data.name, 'primitive', root.position);
      entry.id = data.id;
      entry.portal = data.portal;
      additions.push(entry);
    }
    checked = analyzeWalk(objects.filter(o => !ids.has(o.id)).concat(additions), walkSettings);
    // Validate the exact start from the preview or undo snapshot before
    // detaching any objects. An automatic start must also survive reload.
    const expected = spawnChange ? new THREE.Vector3(...spawnChange.spawn) : walkData.spawn;
    const spawn = (spawnChange || walkSettings).spawnMode === 'manual' ? expected : checked.autoSpawn;
    if (!spawn?.equals(expected) || !checked.validateSpawn(spawn).valid)
      throw new Error('This connection would move or block your start. Choose another side.');
  } catch (error) {
    for (const entry of additions) { cleanNode(entry.root); cleanNode(entry.overlay); }
    throw error;
  }
  const route = gameRoute;
  constructionPreview.keepView(view);
  setSpawnMode(false);
  disposeWalk();
  for (const entry of existing) detachEntry(entry);
  for (const entry of additions) {
    scene.add(entry.root, entry.overlay);
    objects.push(entry);
    refreshCollider(entry);
  }
  if (spawnChange) Object.assign(walkSettings, structuredClone(spawnChange));
  installWalk(checked);
  if (waypoints) checked.bridgePath = waypoints;
  setGameRoute(route);
  syncInspector();
  updateStats();
}
function checkDeck(edit,definitions,commit=false,timeLimit) {
  const staged=objects.map(entry=>{
    const data=edit.objects.find(d=>d.id===entry.id);
    if (!data) return entry;
    const root=entry.root.clone();
    restorePose(root,data.transform);
    return {...entry,root};
  });
  const checked=analyzeWalk(staged,walkSettings);
  const spawn=walkData?.spawn;
  if(!spawn || !checked.validateSpawn(spawn).valid) throw Error('This change would block the start.');
  const project=projectData();
  if (definitions) project.gameplay=definitions;
  if(timeLimit!==undefined) project.timeLimit=timeLimit;
  if(verifiedPortalGame(walkData,gameplayEditor.definitions)) {
    const replay={...checked,spawn,bridgePath:walkData.bridgePath};
    if(!verifiedPortalGame(replay,project.gameplay))
      throw Error('This change blocks the portal round trip. The previous crossing is unchanged.');
  }
  if(objects.some(e=>e.generated) && (project.editor.bridgePath || currentCrossing())) {
    project.objects=project.objects.map(o=>edit.objects.find(item=>item.id===o.id) || o);
    rehearse(checked,project);
  }
  if(!commit) return;
  const route=gameRoute, path=walkData.bridgePath;
  for (const data of edit.objects) {
    const entry=objects.find(o=>o.id===data.id);
    restorePose(entry.root,data.transform);
    entry.root.children[0].material.color.set(data.color);
    refreshCollider(entry);
  }
  disposeWalk();
  installWalk(checked);
  if(path) checked.bridgePath=path;
  setGameRoute(route);
  syncInspector();
  updateStats();
}
function rebuildWalk() {
  if (walkPlayer || testMode) return false;
  const previousRoute = walkSignature === signature() ? gameRoute : null;
  disposeWalk();
  try {
    const slope = Number($("walkSlope").value), minArea = Number($("walkArea").value), stepHeight = Number($("walkStep").value);
    if (!Number.isFinite(slope) || slope<0 || slope>50 || !Number.isFinite(minArea) || minArea<0 || minArea>10)
      throw new Error('Use slope 0–50° and minimum area 0–10 m².');
    if (!Number.isFinite(stepHeight) || stepHeight<0 || stepHeight>0.4) throw new Error('Use step height 0–0.4 m.');
    const unchanged = walkSettings.slope === slope && walkSettings.minArea === minArea && walkSettings.stepHeight === stepHeight;
    Object.assign(walkSettings,{slope,minArea,stepHeight});
    if (!objects.some(e => e.kind === 'model')) throw new Error('Import a 3D model first.');
    const valid = installWalk(analyzeWalk(objects, { slope, minArea, stepHeight }));
    if (valid && objects.some(o=>o.generated) && objects.some(o=>o.name==='Bridge deck') &&
        walkData.spawn.x===0 && walkData.spawn.z===0) {
      const landing=objects.find(o=>o.name==='Island meadow');
      if(landing && landing.root.position.x===walkData.spawn.x && landing.root.position.z<walkData.spawn.z) {
        const {position,scale}=landing.root;
        walkData.bridgePath=[walkData.spawn.toArray(),[position.x,position.y+scale.y/2+.04,position.z]];
        if(!verifyLanding()) delete walkData.bridgePath;
      }
    }
    if (unchanged && previousRoute) setGameRoute(previousRoute);
    return valid;
  } catch (error) { disposeWalk(); $("walkStatus").textContent = error.message; scanEditor.updateProxyStatus(); return false; }
}
function installWalk(data) {
  walkData = data;
  walkSignature = signature();
  for (const pair of data.portals) for (const at of pair) {
    // Visual rings sit outside the collision meshes and the object picker.
    for (const r of [.27, PORTAL_RADIUS]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - .035, r, 48),
        new THREE.MeshBasicMaterial({ color: 0xbfffff, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.name = 'portal';
      ring.position.copy(at).y += .015;
      walkHelpers.add(ring);
    }
  }
  const surfaces = triangleOverlay(walkData.candidates, 0x20c777);
  surfaces.name = 'surfaces'; walkHelpers.add(surfaces);
  const colliders = triangleOverlay(walkData.triangles, 0xec803b, true);
  colliders.name = 'colliders'; walkHelpers.add(colliders);
  if (walkSettings.spawnMode === 'auto') walkSettings.spawn = walkData.autoSpawn?.toArray() || null;
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.15,12,8), new THREE.MeshBasicMaterial({color:0x3377ff}));
  marker.name = 'spawn'; walkHelpers.add(marker);
  updateSpawn();
  $('walkStatus').textContent = `${objects.some(e=>proxyForEntry(e)) ? "Collision Proxy · " : ""}${walkData.candidates.length} walkable candidates · ${walkData.area.toFixed(1)} m² · ${walkData.triangles.length} collision triangles. ${walkData.autoSpawn ? 'Spawn found. Heuristic only.' : 'No safe spawn found. Align/scale scan or adjust thresholds and recalculate.'} ${walkData.duplicates} duplicates removed; ${walkData.filteredRegions} small regions filtered.`;
  const timing = walkData.timings;
  $('walkTiming').textContent = `Analysis ${timing.walkabilityMs.toFixed(1)} ms · Regions ${timing.regionMs.toFixed(1)} ms · Collider ${timing.colliderMs.toFixed(1)} ms`;
  showWalkHelpers();
  scanEditor.updateProxyStatus();
  return !!walkData.spawn;
}
function setSpawnMode(enabled) {
  spawnMode = enabled;
  $('spawnPlace').setAttribute('aria-pressed',String(enabled));
  $('spawnPlace').textContent = enabled ? 'Click a surface…' : 'Place Spawn';
  if (enabled) { transform.detach(); transform.enabled = false; }
  else if (selected && !testMode && !walkPlayer && tool !== 'select') { transform.attach(selected.root); transform.enabled = true; }
}
function setManualSpawn(position) {
  if (walkPlayer || testMode) return;
  walkSettings.spawnMode = 'manual'; walkSettings.spawn = position;
  updateSpawn();
}
function updateSpawn() {
  const position = walkSettings.spawn ? new THREE.Vector3().fromArray(walkSettings.spawn) : null;
  ['spawnX','spawnY','spawnZ'].forEach((id,i) => { $(id).value = position ? Number(position.getComponent(i).toFixed(4)) : ''; });
  if (!walkData) { $('spawnStatus').textContent = 'Spawn unvalidated. Recalculate walk surfaces.'; return false; }
  const result = walkData.validateSpawn(position);
  const moved = result.valid && !walkData.spawn?.equals(position);
  if (moved || !result.valid) delete walkData.bridgePath;
  walkData.spawn = result.valid ? position : null;
  walkData.activeRegion = result.valid ? walkData.regions.find(r=>r.id===result.regionId) : null;
  if (!offlineGame && (moved || !walkData.landmarks || !result.valid))
    walkData.landmarks = result.valid ? detectLandmarks(objects, walkData) : [];
  const marker = walkHelpers.getObjectByName('spawn');
  if (marker && position && position.toArray().every(Number.isFinite)) {
    marker.position.copy(position); marker.material.color.set(result.valid ? 0x3377ff : 0xee3333);
  }
  const region = walkData.activeRegion;
  $('walkRegions').textContent = `Regions: ${walkData.regions.length} · Active: ${region ? region.id : 'none'} · ${region ? region.area.toFixed(2) : '0'} m²${region ? ` · ${region.triangleCount} triangles · height ${region.minHeight.toFixed(2)}–${region.maxHeight.toFixed(2)} m` : ''}`;
  $('spawnStatus').textContent = `${walkSettings.spawnMode === 'manual' ? 'Manual' : 'Auto'}: ${result.reason}${result.valid ? '' : ' Walk Test cannot start.'}`;
  showWalkHelpers();
  scanEditor.updateProxyStatus();
  updateGameReadiness();
  return result.valid;
}
$('spawnPlace').onclick = () => { if (!walkPlayer && !testMode) setSpawnMode(!spawnMode); };
$('spawnAuto').onclick = () => {
  if (walkPlayer || testMode) return;
  walkSettings.spawnMode = 'auto'; walkSettings.spawn = walkData?.autoSpawn?.toArray() || null;
  setSpawnMode(false); updateSpawn();
};
for (const id of ['spawnX','spawnY','spawnZ']) $(id).onchange = () => {
  const values = ['spawnX','spawnY','spawnZ'].map(id=>$(id).value === '' ? NaN : Number($(id).value));
  if (!values.every(n=>Number.isFinite(n) && Math.abs(n)<=1e6)) { $('spawnStatus').textContent = 'Use finite spawn coordinates within ±1,000,000.'; return; }
  setManualSpawn(values);
};
function showWalkHelpers() {
  requestDraw();
  for (const o of walkHelpers.children) {
    const toggle = o.name === 'surfaces' ? 'walkSurfaces' : o.name === 'colliders' ? 'walkColliders' : 'walkMarkers';
    o.visible = o.name === 'portal' || ($(toggle).checked && (o.name !== 'spawn' || (!!walkSettings.spawn && !walkPlayer)));
  }
}
// Walk Test uses the existing editor buttons, even when the inspector
// is off-screen. Restore their exact positions on exit or input change.
const walkActions = [$('walkBtn'), $('walkRespawn')].map(button => {
  const home = document.createComment('walk action');
  button.before(home);
  return { button, home };
});
function positionWalkActions() {
  for (const { button, home } of walkActions) {
    if (touchInput.matches && walkPlayer && !gameSession) $('walkActions').append(button);
    else if (button.parentElement === $('walkActions')) home.after(button);
  }
}
touchInput.addEventListener('change', positionWalkActions);
const follow = $('followPath');
let guideStep;
function stopFollowing() {
  guideStep = null;
  follow.setAttribute('aria-pressed', 'false');
}
function updateFollow() {
  if (follow.hidden || guideStep) return;
  const points = walkData.bridgePath;
  const near = ([x, y, z]) => Math.hypot(walkPlayer.position.x - x, walkPlayer.position.z - z) <= .3 &&
    Math.abs(walkPlayer.position.y - y) < .6;
  const returning = near(points.at(-1));
  const disabled = !returning && !near(points[0]);
  if (follow.disabled !== disabled) follow.disabled = disabled;
  setHudText('followPath', returning ? 'Walk back' : follow.disabled ? 'Restart to follow' : 'Follow path');
}
follow.onclick = () => {
  if (!walkPlayer || gameSession || !walkData?.bridgePath) return;
  if (guideStep) stopFollowing();
  else {
    const returning = follow.textContent === 'Walk back';
    const portal = walkView.portal;
    try { guideStep = bridgeGuide(walkData.bridgePath, returning, portal); }
    catch (error) { return notify(error.message); }
    if (portal) {
      const target = returning ? portal.home : portal.end;
      look.yaw = Math.atan2(target.x - walkPlayer.position.x, walkPlayer.position.z - target.z);
      look.pitch = 0;
    }
    follow.textContent = 'Stop walking';
    follow.setAttribute('aria-pressed', 'true');
  }
  canvas.focus({ preventScroll: true });
};
$('resumeGame').onclick=()=>startWalk(true,resumeItems());
function startWalk(withGame = false, collected=[]) {
  scanner?.stopSuggestions();
  if (withGame && reviewBeforePlay()) return;
  const route=withGame && checkPaths();
  if (route?.failure && !route.canTest) {
    showPanel('promptPanel');
    $('repairBtn').focus();
    return;
  }
  scanEditor.cancelPreview();
  if (!$("loadingOverlay").hidden || pendingProject) {
    if (pendingProject) projectMessage("Choose the requested model or cancel opening before testing.");
    return;
  }
  resetTest();
  invalidateWalk();
  if (!walkData || !updateSpawn()) {
    const message = !objects.some(e => e.kind === 'model') ? 'Import a 3D model first.' :
      !walkData ? 'Recalculate walk surfaces first.' : $('spawnStatus').textContent;
    notify(message);
    showPanel('walkPanel');
    return;
  }
  setSpawnMode(false);
  walkView = { position: camera.position.clone(), target: orbit.target.clone(), near: camera.near, far: camera.far, follow: chaseCamera(walkData) };
  walkView.firstPerson=objects.some(o=>o.firstPerson);
  walkView.portal = portalRoute(walkData);
  const source=objects.find(o=>o.generated || offlineGame && o.kind==='model')?.source?.fileName;
  walkView.fork=crossingFrom(source);
  if (walkView.fork) {
    if(source.startsWith('agc-v3-island-') && !['original','neutral'].includes(presentation.lighting)) {
      const quality=detailLevel(presentation.coastQuality,touchInput.matches,softwareGraphics(renderer.getContext()));
      walkView.shorePixels=quality.pixels;
      walkView.river=coastalFork({layout:walkView.fork,objects,scene,presentation,quality,
        camera,scenery:sceneryLayer,tasks:gameplayEditor.definitions});
    } else walkView.river=riverScene(walkView.fork,source);
    scene.add(walkView.river);
    resize();
  }
  walkView.seaside=/^agc-v[123]-island-/.test(source);
  walkView.surface=/^agc-v[123]-(desert|island)-/.test(source)?'sand':/^agc-v[123]-mountain-/.test(source)?'stone':'room';
  gameSession = withGame ? new GameSession(gameplayEditor.definitions) : null;
  const surface=surfaceFrom(objects.find(o=>o.generated)?.source?.fileName);
  walkView.tide=currentTide();
  if (withGame && surface) {
    walkView.surfaceRun=startSurface(surface,walkData,objects,gameSession);
    if(!walkView.tide) walkView.floorView=surfaceView(walkView.surfaceRun,objects,scene,camera);
    walkView.seaside=true;
  }
  if(walkView.tide) {
    walkView.shorePixels=walkView.tide.quality.pixels;
    walkView.oldFov=camera.fov;
    resize();
  }
  if (withGame) for (const id of collected) {
    const flag=gameSession.checkpoints.find(o=>o.id===id);
    if (flag) {
      const point=new THREE.Vector3(flag.position[0],flag.position[1]-flag.size[1]/2+.04,flag.position[2]);
      if (gameSession.nextCheckpoint!==flag || !walkData.validateSpawn(point).valid) {
        notify('Checkpoint moved. Resuming at the last safe start.');
        break;
      }
      gameSession.visited.add(id);
      gameSession.checkpoint=point;
      gameSession.checkpointId=id;
    } else {
      gameSession.collected.add(id);
      gameSession.enabled.set(id,false);
    }
  }
  if (withGame && walkView.portal && verifiedPortalGame(walkData, gameplayEditor.definitions)) {
    const { home, end } = walkView.portal;
    walkView.initialYaw = Math.atan2(end.x - home.x, home.z - end.z);
  }
  trialSeconds = withGame ? Number($(offlineGame ? 'offlineMode' : 'gameMode').value) : 0;
  trialLost = false;
  walkPlayer = new WalkPlayer(walkData, gameplayEditor.definitions,
    pad => gameSession ? gameSession.enabled.get(pad.id) : pad.enabled);
  if (gameSession?.checkpoint) walkPlayer.respawn(gameSession.checkpoint);
  changeView();
  canvas.style.cursor = 'grab';
  walkAccumulator = 0; clearWalkInput();
  gameRespawnVersion = walkPlayer.respawnVersion;
  gameplayEditor.lock(true); gameplayEditor.sync(gameSession);
  $('gameBtn').disabled = true;
  $('gameHud').hidden = !gameSession; $('gameWin').hidden = true;
  $('gameHudCount').classList.toggle('count-landings',!!(walkView.surfaceRun?.island && gameSession.total));
  updateGameHud();
  walkHelpers.add(makePlayer());
  showWalkHelpers();
  follow.hidden = withGame || !walkData.bridgePath;
  $('portalCue').hidden = withGame || !walkView.portal;
  positionWalkActions();
  walkView.sprintJump = !!route?.routes?.some(r => r.jump);
  touches.setSprintJump(walkView.sprintJump);
  $('playControls').hidden = false;
  updateGameReadiness();
  $('toast').classList.remove('show');
  transform.detach(); transform.enabled = false; orbit.enabled = false;
  ground.visible = false; grid.visible = false;
  camera.near = 0.03; camera.updateProjectionMatrix();
  walkView.coast = !walkView.tide ? createCoast({
    objects, walk:walkData, portal:walkView.portal, scenery:sceneryLayer, scene, renderer, camera,
    helpers:walkHelpers.children, resize, presentation,
    lights:[hemisphere,key,fill], mobile:touchInput.matches, lighting:presentation.lighting,
  }) : null;
  $("walkLabel").textContent = 'Back to Editor'; $("walkRespawn").hidden = false;
  $("sceneStatus").textContent = withGame ? 'GAME TEST' : 'WALK TEST';
  for (const id of ['walkRebuild','walkSlope','walkArea','walkStep','spawnPlace','spawnAuto','spawnX','spawnY','spawnZ','testBtn','focusBtn','groundBtn','resetTransformBtn','uniformScale','colliderShape']) $(id).disabled = true;
  updateWalk(0);
  canvas.focus({ preventScroll: true });
  if (!offlineGame && matchMedia('(max-width: 980px)').matches) viewport.scrollIntoView({block:'center'});
}
function stopWalk() {
  if (!walkPlayer) return;
  const returnFocus = viewport.contains(document.activeElement) && (gameSession ? $('gameBtn') : $('walkBtn'));
  if(gameSession) savedPickups=resumeItems();
  gameAudio.stop();
  walkPlayer = null; clearWalkInput(); gameSession = null;
  gameplayEditor.lock(false); gameplayEditor.sync();
  $('gameBtn').disabled = false; $('gameHud').hidden = true; $('gameWin').hidden = true;
  $('routeCue').hidden = true;
  const visual = walkHelpers.getObjectByName('player'); walkHelpers.remove(visual); cleanNode(visual);
  if (walkView.tide) camera.fov=walkView.oldFov;
  walkView.surfaceRun?.reset();
  walkView.floorView?.dispose(cleanNode);
  walkView.coast?.dispose(cleanNode);
  if(walkView.river) {
    walkView.river.userData.restore?.();
    scene.remove(walkView.river);
    cleanNode(walkView.river);
    camera.fov=42;
  }
  camera.position.copy(walkView.position); orbit.target.copy(walkView.target);
  camera.near = walkView.near; camera.far = walkView.far; camera.updateProjectionMatrix();
  const restorePixels=walkView.shorePixels!==undefined;
  walkView = null;
  if (restorePixels) resize();
  orbit.enabled = true; orbit.update(); ground.visible = true; grid.visible = true;
  stopFollowing();
  $('playControls').hidden = true;
  positionWalkActions();
  showWalkHelpers();
  updateGameReadiness();
  $("walkLabel").textContent = 'Walk Test'; $("walkRespawn").hidden = true; $("walkTelemetry").textContent = '';
  $("sceneStatus").textContent = 'EDITOR MODE';
  for (const id of ['walkRebuild','walkSlope','walkArea','walkStep','spawnPlace','spawnAuto','spawnX','spawnY','spawnZ','testBtn','focusBtn','groundBtn','resetTransformBtn','uniformScale','colliderShape']) $(id).disabled = false;
  if (!prompts?.controls.activeId) select(selected, !!gameplayEditor.selected);
  else $('groundBtn').disabled = $('resetTransformBtn').disabled = true;
  setTool(tool);
  if (returnFocus) returnFocus.focus({ preventScroll: true });
}
// A hidden tab and a modal can overlap. Resume only when both are gone.
function syncPause() {
  if (!walkPlayer) return;
  const pause = document.hidden || !!document.querySelector('dialog[open]');
  if (pause) {
    gameAudio.pause();
    clearWalkInput();
    walkAccumulator = 0;
  }
  if (!trialLost && !gameSession?.won) gameSession?.setPaused(pause);
}
const dialogObserver = new MutationObserver(syncPause);
for (const dialog of document.querySelectorAll('dialog'))
  dialogObserver.observe(dialog, { attributes: true, attributeFilter: ['open'] });
document.addEventListener('visibilitychange', syncPause);
const pauseDialog = $('pauseDialog');
function pauseGame() {
  if (!gameSession || gameSession.won || trialLost || gameSession.paused) return;
  $('pauseStatus').textContent = $('gameHudCount').textContent + ' · ' + $('gameHudTime').textContent;
  const details = ['gameMessage', 'gameRuleMessage', 'gameCheckpoint', 'gameHudObjectives']
    .map($).filter(el => !el.hidden && el.textContent).map(el => el.textContent);
  $('pauseDetails').textContent = details.join('\n');
  $('pauseDetails').hidden = !details.length;
  pauseDialog.showModal();
}
$('gamePause').onclick = pauseGame;
// Closing a dialog first restores its opener. A Space press before the
// asynchronous close event would otherwise press Pause again.
function resumeGame() {
  pauseDialog.close();
  if (gameSession) canvas.focus({preventScroll:true});
}
$('gameResume').onclick = resumeGame;
pauseDialog.addEventListener('close', () => { if (gameSession) canvas.focus({ preventScroll: true }); });
const gateFoot=new THREE.Vector3();
function updateWalk(dt) {
  if (!walkPlayer || gameSession?.won || trialLost || document.hidden || document.querySelector('dialog[open]')) return;
  if (gameSession && trialSeconds && gameSession.time() >= trialSeconds) {
    trialLost = true;
    gameAudio.pause();
    clearWalkInput();
    updateGameHud();
    return;
  }
  const side = moving('d', 'arrowright') - moving('a', 'arrowleft');
  const back = moving('s', 'arrowdown') - moving('w', 'arrowup');
  const length = Math.hypot(side, back) || 1;
  const overhead=walkView.surfaceRun?.island && !look.firstPerson;
  let { x, z } = rotateGround(side / length, back / length, overhead?0:look.yaw);
  if (guideStep && (side || back || walkKeys.has('jump'))) stopFollowing();
  const sprinting = !guideStep && (walkKeys.has('shift') || touches.held.has('sprintJump')) && !!(side || back);
  const startX = walkPlayer.position.x, startZ = walkPlayer.position.z;
  walkAccumulator += dt;
  while (walkAccumulator >= 1/120) {
    if (guideStep) {
      let input;
      try { input = guideStep(walkPlayer); } catch (error) { notify(error.message); }
      if (input) ({ x, z } = input);
      else { stopFollowing(); x = z = 0; }
    }
    const jump = walkKeys.delete('jump');
    if (jump && walkPlayer.grounded && gameSession) gameAudio.jump();
    const launches = walkPlayer.launchVersion, portals = walkPlayer.portalVersion;
    if (gameSession?.gates.length) gateFoot.copy(walkPlayer.position);
    if (walkView.surfaceRun) walkView.surfaceRun.step(walkPlayer,1/120,x,z,jump,sprinting);
    else walkPlayer.step(1/120,x,z,jump,sprinting);
    walkAccumulator -= 1/120;
    if (walkView.surfaceRun?.lost) {
      trialLost=true;
      gameAudio.pause();
      clearWalkInput();
      walkAccumulator=0;
      break;
    }
    if (gameSession?.gates.length && portals===walkPlayer.portalVersion && gameRespawnVersion===walkPlayer.respawnVersion)
      constrainGates(gameSession,walkPlayer,gateFoot);
    if (portals !== walkPlayer.portalVersion) {
      if (gameSession) gameAudio.portal();
      walkView.follow = chaseCamera(walkData);
      notify('Portal crossed. Step off the blue pad to use it again.');
    }
    if (gameSession && launches !== walkPlayer.launchVersion) gameAudio.jump();
    if (gameSession) {
      if (gameRespawnVersion !== walkPlayer.respawnVersion) {
        if (gameSession.checkpoint) {
          gameSession.returnToSpawn(gameSession.checkpoint, true);
          walkPlayer.respawn(gameSession.checkpoint);
          clearWalkInput();
          walkAccumulator = 0;
        } else {
          // On a fork the side pickup is before the first flag. Falling into
          // the river is a route change, not an explicit restart. Keep only
          // passive bonus items. Rules, mandatory items and timers reset as before.
          const keep = walkView.fork ? gameSession.definitions.filter(o =>
            o.type === 'collectible' && o.optional && !o.rules.length && gameSession.collected.has(o.id)) : [];
          gameSession.restart();
          for (const { id } of keep) {
            gameSession.collected.add(id);
            gameSession.enabled.set(id, false);
          }
        }
        gameRespawnVersion = walkPlayer.respawnVersion;
        if (gameSession.checkpoint) break;
      }
      if (gameSession.tick(walkPlayer.position, 1/120, walkData, walkPlayer.grounded) === 'caught') {
        walkPlayer.respawn(gameSession.checkpoint || walkData.spawn);
        gameRespawnVersion = walkPlayer.respawnVersion;
        clearWalkInput();
        walkAccumulator = 0;
        break;
      }
      if (gameSession.won) { clearWalkInput(); walkAccumulator = 0; break; }
    }
  }
  const p = walkPlayer.position;
  const visual = walkHelpers.getObjectByName('player');
  visual.position.copy(p).y += 0.9;
  visual.userData.move(dt, x, z, walkPlayer.grounded, sprinting);
  const onCoast = walkView.coast?.update(walkPlayer,dt);
  if (gameSession && !gameSession.won) gameAudio.motion(dt,{
    moving: Math.hypot(p.x-startX,p.z-startZ)>.001 && !!(x||z),
    seaside:!!walkView.coast || walkView.seaside,
    grounded:walkPlayer.grounded, surface:walkView.coast?.surface ?? walkView.surface, sprinting,
  });
  const view = (onCoast || walkView.fork) && !look.firstPerson
    ? {yaw:look.yaw,pitch:Math.min(1.72,look.pitch+.385)} : look;
  walkView.floorView?.update(dt,overhead);
  if (walkView.tide && overhead) {
    // Keep the pickup and the airborne player in the narrow touch view.
    // The scale is fixed for the round, even as the island shrinks.
    const width = walkView.sprintJump && touchInput.matches ? 1.18 : 1;
    const k=Math.max(1,width/camera.aspect);
    camera.position.set(0,16*k,10*k);
    camera.lookAt(0,0,0);
  }
  const pier=walkView.tide && !overhead && !look.firstPerson;
  const avatarInView = overhead || walkView.follow(camera,p,dt,pier?
    {yaw:look.yaw,pitch:Math.min(1.72,look.pitch+.393)}:view);
  walkView.river?.userData.update?.(dt,walkPlayer,gameSession);
  visual.visible = avatarInView && $('walkMarkers').checked;
  // Keep indoor objectives from floating over the ocean when looking back.
  if (gameSession || (walkView.portal && onCoast !== walkView.onCoast)) {
    walkView.onCoast = onCoast;
    gameplayEditor.sync(gameSession);
    if (walkView.surfaceRun?.island) gameplayEditor.nodes.get(walkView.surfaceRun.goalId).visible=false;
    if (onCoast && walkView.portal) {
      for (const root of gameplayEditor.nodes.values()) {
        if (!walkView.portal.isOutside(root.position)) root.visible = false;
      }
    }
  }
  if (gameSession) updateGameHud(avatarInView);
  else if (walkView.portal) {
    const [point, label] = walkDestination(walkView.portal, walkPlayer);
    const dx = point.x - p.x, dz = point.z - p.z;
    const { key, arrow } = towards(dx, dz, look.yaw);
    const input = touchInput.matches || guideStep ? arrow : key + ' ' + arrow;
    setHudText('portalCue', `${input}  ${label} · ${Math.hypot(dx, dz).toFixed(1)} m`);
  }
  updateFollow();
  setHudText('walkTelemetry', `Player: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)} · ${walkPlayer.grounded ? 'grounded' : 'falling'}`);
}
// Avoid invalidating CSS selectors on every frame when nothing changed.
function setHudHidden(element, hidden) {
  if (element.hidden !== hidden) element.hidden = hidden;
}
function setHudText(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}
const projectedTarget = new THREE.Vector3();
function updateRouteCue(guide, avatarInView) {
  const cue = $('routeCue');
  if (!guide?.position) { setHudHidden(cue, true); return; }
  camera.updateMatrixWorld();
  const point = projectedTarget.fromArray(guide.position).project(camera);
  // At eye level keep the next input visible even for targets behind us.
  const inView = Math.abs(point.x) <= .94 && Math.abs(point.y) <= .94 && Math.abs(point.z) <= 1;
  setHudHidden(cue, avatarInView && inView);
  if (!cue.hidden) setHudText('routeCue', `${guide.arrow}  ${guide.distance.toFixed(1)} m`);
}
function updateGameHud(avatarInView = true) {
  if (!gameSession) return;
  gameAudio.sync(gameSession);
  setHudHidden($('gameHudCount'),!gameSession.total && gameSession.requiresCheckpoints);
  const bonusOnly=gameSession.total>0 && !gameSession.requiredItems.length;
  const surface=walkView.surfaceRun;
  const score = surface ? (surface.island ? surface.landed : surface.released.size)+' / '+surface.rule.count :
    gameSession.collected.size+' / '+gameSession.total;
  setHudText('gameScoreLabel',surface ? (surface.island?'Landings: ':'Broken: ') : bonusOnly?'Bonus: ':'Collectibles: ');
  const elapsed = `${gameSession.elapsed.toFixed(1)} s`;
  setHudText('gameScore', score);
  const remaining = Math.max(0, trialSeconds - gameSession.elapsed);
  setHudText('gameHudTime', trialSeconds ? (trialLost ? '0.0' : remaining.toFixed(1)) + ' s left' : `Time: ${elapsed}`);
  $('gameHudTime').classList.toggle('hurry', trialSeconds > 0 && remaining <= 10);
  setHudText('gameHudObjectives', `Objectives complete: ${[...gameSession.objectives].join(' · ')}`);
  setHudHidden($('gameHudObjectives'), !gameSession.objectives.size);
  const checkpoint = gameSession.checkpointId && gameSession.definitions.find(o => o.id === gameSession.checkpointId);
  setHudHidden($('gameCheckpoint'), !checkpoint && !gameSession.requiresCheckpoints);
  if(gameSession.requiresCheckpoints) {
    const {count,total}=gameSession.checkpointProgress;
    setHudText('gameCheckpoint','⚑ '+count+' / '+total+' · '+(gameSession.nextCheckpoint?.name || 'Finish'));
  }
  else if (checkpoint) setHudText('gameCheckpoint', '⚑ Saved · ' + checkpoint.name);
  const guide = trialLost ? null : gameGuidance(gameRoute, gameSession, walkPlayer.position, look.yaw, walkView.portal, walkPlayer.lastPortal);
  const hint = guide?.text || '';
  const direction = touchInput.matches ? hint.replace(/^Press [WASD] ([↑↓←→]) /, 'Hold $1 ') : hint;
  const gateHelp=gameSession.gates.length && !gameSession.won ? gameSession.gates.every(g=>gameSession.gateOpen(g)) ?
    'Gate open · '+(gameSession.definitions.find(o=>o.type==='goal')?.name || 'Finish') :
    gameSession.nextCheckpoint && gameSession.gates.some(o=>o.checkpointGate) ?
      'Exit locked · Reach '+gameSession.nextCheckpoint.name : (walkView.fork?'Collect every required item to open the gate.':'Collect every item to open the gate.') : '';
  let forkHelp='';
  if(walkView.fork && !gameSession.won) {
    const {side,entry,exit,merge,branches}=walkView.fork;
    const {x,z}=walkPlayer.position;
    if(z>entry+.35 && touchInput.matches && walkView.shorePixels && z>walkView.fork.split) forkHelp=gateHelp;
    else if(z>entry+.35) forkHelp=side==='left'?'← Bridge   ·   Stones →  Jump twice':'← Stones  Jump twice   ·   Bridge →';
    else if(z>exit-.6) forkHelp=Math.abs(x-branches[1].x)<1.5 ?
      'Jump from each turquoise stone · Space / Jump' : 'Cross the bridge';
    else if(z>merge-1 && Math.abs(x)>.9) forkHelp=x>0?'← Rejoin the trail':'Rejoin the trail →';
  }
  if (surface?.island && surface.measuredAt!==surface.jumps) {
    surface.measuredAt=surface.jumps;
    surface.area=Number(supportArea(walkData).toFixed(2));
  }
  const required=gameSession.requiredItems;
  const bonusCount=gameSession.total-required.length;
  let floorTask='Space / Jump · Land safely';
  if(surface?.island && gameSession.total) {
    const extras=bonusCount && gameSession.definitions.reduce((n,o)=>n+Number(!!o.optional && gameSession.collected.has(o.id)),0);
    const slots=gameSession.crystalSlots;
    const mark=s=>{
      if(!s.item) return s.key+'×';
      if(gameSession.collected.has(s.id)) return s.key+'✓';
      const [x,,z]=s.item.position;
      return s.key+'→↘↓↙←↖↑↗'[(Math.round(Math.atan2(z,x)*4/Math.PI)+8)%8];
    };
    const label=slots ? mark(slots.find(s=>s.fixed))+' + '+slots.filter(s=>!s.fixed).map(mark).join('/') :
      surface.rule.choice ? 'Crystals' : required.length===1 ? required[0].name : 'Required';
    floorTask=[required.length && label+' '+gameSession.requiredScore,bonusCount && 'Bonus '+extras+'/'+bonusCount,
      surface.landed<surface.rule.count ? 'Jump' : !gameSession.hasRequiredItems && 'Collect to win'].filter(Boolean).join(' · ');
  }
  const floorHint=surface?.island ? surface.area+' m² · '+floorTask :
    surface ? 'Cross the bridge · No turning back' : '';
  if(walkView.fork && gameSession.showingGoalHint && !gameSession.nextCheckpoint &&
      gameSession.requiredItems.length===1 && !gameSession.hasRequiredItems)
    forkHelp='Collect '+gameSession.requiredItems[0].name+' ('+gameSession.requiredScore+') to finish.';
  else if(walkView.fork) forkHelp=gameSession.message || forkHelp || gateHelp;
  setHudText('gameMessage', surface ? floorHint : walkView.fork ? forkHelp : direction || gameSession.message || gateHelp);
  const rule = direction ? gameSession.ruleMessage : '';
  setHudText('gameRuleMessage', rule);
  setHudHidden($('gameRuleMessage'), !rule);
  updateRouteCue(guide, avatarInView);
  const wasHidden = $('gameWin').hidden;
  setHudHidden($('gameWin'), !gameSession.won && !trialLost);
  if (trialLost || gameSession.won) {
    setHudText('gameResult', surface?.lost?'Overboard!':trialLost?'Time’s up!':surface?.island?'Island survived!':'Game complete!');
    setHudText('gameWinStats', surface ? elapsed+' · '+score+(surface.island?' landed':' broken') : (trialLost ? trialSeconds + ' s' : elapsed) + (bonusOnly?' · Bonus: ':' · Collectibles: ') + score);
    if (wasHidden) $('gameWinRestart').focus({ preventScroll: true });
  }
}
$('gameBtn').onclick = () => startWalk(true);
updateGameReadiness();
for (const id of ['gameRestart','gameWinRestart']) $(id).onclick = respawnWalk;
for (const id of ['gameExit','gameWinExit']) $(id).onclick = stopWalk;
// WebKit can skip buttons on Tab. Preserve both directions in the results
// dialog, including the offline player's separate Change mode button.
$('gameWin').addEventListener('keydown', event => {
  if (event.key !== 'Tab' || event.altKey || event.metaKey || event.ctrlKey) return;
  const choices = [...event.currentTarget.querySelectorAll('button:enabled')].filter(button => button.getClientRects().length);
  if (!choices.length) return;
  event.preventDefault();
  const current = choices.indexOf(document.activeElement);
  choices[(current + (event.shiftKey ? -1 : 1) + choices.length) % choices.length].focus();
});
$('walkRebuild').onclick = rebuildWalk;
$('walkBtn').onclick = () => walkPlayer ? stopWalk() : startWalk();
function respawnWalk() {
  if (!walkPlayer) return;
  changeView();
  stopFollowing();
  walkPlayer.respawn(); clearWalkInput(); walkAccumulator = 0;
  gameRespawnVersion = walkPlayer.respawnVersion;
  trialLost = false;
  if (gameSession) { gameSession.restart(); walkView.surfaceRun?.reset(); gameplayEditor.sync(gameSession); $('gameWin').hidden = true; updateGameHud(); }
  updateWalk(0);
  canvas.focus({ preventScroll: true });
}
$('walkRespawn').onclick = respawnWalk;
for (const id of ['walkSurfaces','walkColliders','walkMarkers']) $(id).onchange = showWalkHelpers;
for (const id of ['walkSlope','walkArea','walkStep']) $(id).onchange = rebuildWalk;
function sceneShortcut(event) {
  if (document.querySelector('dialog[open]') || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return null;
  const target = event.target;
  if (target instanceof Element && (target.matches('input, textarea, select') || target.isContentEditable)) return null;
  return event.key.toLowerCase();
}
window.addEventListener('keydown', e => {
  if (!walkPlayer) return;
  if (pauseDialog.open && e.key.toLowerCase() === 'p' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    resumeGame();
    return;
  }
  const k = sceneShortcut(e);
  if (k==='shift' && !e.repeat && !gameSession?.won && !trialLost) walkKeys.add(k);
  if (k === 'p' && gameSession && !e.repeat) { e.preventDefault(); pauseGame(); return; }
  if ((k === 'c' || k === 'v') && canLook() && !e.repeat) {
    e.preventDefault();
    changeView(k === 'v');
    return;
  }
  if (k === ' ') {
    if (gameSession?.won || trialLost || (e.target instanceof Element && e.target.closest('button, summary'))) return;
    e.preventDefault();
    // A quick tap can end before the next physics step consumes it.
    if (!e.repeat) walkKeys.add('jump');
    return;
  }
  if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)) {
    e.preventDefault();
    if (guideStep) stopFollowing();
    if (!gameSession?.won && !trialLost && (!e.repeat || walkKeys.has(k))) walkKeys.add(k);
  }
  if (k==='r') respawnWalk();
  if (k === 'escape') {
    if (offlineGame) look.cancel();
    else stopWalk();
  }
});
window.addEventListener('keyup', e => walkKeys.delete(e.key.toLowerCase()));
window.addEventListener('blur', clearWalkInput);
document.addEventListener('visibilitychange', clearWalkInput);

const frameMeter=new FrameMeter();let hudUpdate=0;
$('performanceToggle').onchange=()=>{frameMeter.reset();$('performanceHud').hidden=!$('performanceToggle').checked || !walkPlayer;};
document.addEventListener('visibilitychange',()=>frameMeter.reset());
let frameDelta = 0;
function loop() {
  requestAnimationFrame(loop);
  const hudActive=$('performanceToggle').checked && !!walkPlayer && !document.hidden;
  setHudHidden($('performanceHud'), !hudActive);
  frameDelta = Math.min(clock.getDelta(), 0.05);
  if (document.hidden) return;
  if (!walkPlayer && !testMode && ($('aiDialog').open || $('scanItemsDialog').open)) {
    requestDraw();
    return;
  }
  // Resize clears even a paused canvas. Replay its render layer with
  // zero delta. A win may finish a single short pulse without stepping physics.
  if (gameSession?.paused || gameSession?.won || trialLost) {
    const art=walkView?.tide;
    const settling=gameSession?.won && art?.settling;
    if (art && (redraw || settling)) drawTide(art,settling ? frameDelta : 0);
    else if (redraw) renderer.render(scene, camera);
    redraw = false;
    frameMeter.reset();
    return;
  }
  if(hudActive) {
    const now=performance.now(),sample=frameMeter.sample(now);
    if(now-hudUpdate>500) {
      hudUpdate=now;
      $('performanceHud').textContent=`${sample.fps.toFixed(1)} FPS · ${sample.ms.toFixed(1)} ms frame (smoothed)\nRender Triangles: ${renderer.info.render.triangles.toLocaleString()} · Proxy Triangles: ${objects.reduce((n,e)=>n+(proxyForEntry(e)?.triangles || 0),0).toLocaleString()}`;
    }
  } else frameMeter.reset();
  if (!walkPlayer) orbit.update();
  updateWalk(frameDelta);
  const spinning = !gameSession?.paused && !gameSession?.won && !trialLost && gameplayEditor.tickLaunchpads(frameDelta);
  // Keep damping, physics, play and animated previews live. The empty
  // island preview has its own invalidation for asynchronous model loading.
  if (!walkPlayer && !testMode && !spinning && !redraw && $('emptyState').hidden) return;
  if (testMode) {
    world.step(1 / 60, frameDelta, 3);
    for (const e of objects) {
      if (!e.body || e.body.type === CANNON.Body.STATIC) continue;
      e.root.position.set(
        e.body.position.x,
        e.body.position.y,
        e.body.position.z,
      );
      e.root.quaternion.set(
        e.body.quaternion.x,
        e.body.quaternion.y,
        e.body.quaternion.z,
        e.body.quaternion.w,
      );
      e.root.updateMatrixWorld(true);
      refreshCollider(e);
    }
  }
  scanEditor.tick();
  if ($("loadingOverlay").hidden) {
    if (preview && !$("emptyState").hidden) preview.draw();
    else {
      const art=walkView ? walkView.tide : testMode ? null : currentTide();
      if(art) drawTide(art,frameDelta);
      else {
        walkView?.coast?.reflect();
        renderer.render(scene, camera);
      }
    }
    redraw = false;
  }
}
const clock = new THREE.Clock();
loop();

document
  .querySelectorAll(".rail-tool[data-tool]")
  .forEach((button) => button.addEventListener('click', () => {
    if (walkPlayer || testMode || pendingProject || !$('loadingOverlay').hidden) return;
    if (!prompts?.controls.tool(button.dataset.tool)) setTool(button.dataset.tool);
  }));
document
  .querySelectorAll("[data-vector]")
  .forEach((i) => i.addEventListener("change", () => applyInput(i)));
document
  .querySelectorAll("[data-body]")
  .forEach((b) =>
    b.addEventListener("click", () => setBodyType(b.dataset.body)),
  );
$("colliderShape").addEventListener("change", (e) =>
  setCollider(e.target.value),
);
$("objectName").addEventListener("change", (e) => {
  if (!selected) return;
  selected.name = e.target.value.trim() || "Untitled object";
  $("selectionLabel").textContent = selected.name;
  $("inspectorTitle").textContent = selected.name;
  updateStats();
});
$("fileInput").accept = $("projectScanInput").accept = modelAccept;
bindFileInput("fileInput", importFile);
for (const id of ["fileButton", "importEmptyBtn", "promptImport"])
  $(id).addEventListener("click", () => $("fileInput").click());
$("addBoxBtn").addEventListener("click", addPrimitive);
$("addPrimitiveBottom").addEventListener("click", addPrimitive);
$("focusBtn").addEventListener("click", () => focus());
$("groundBtn").addEventListener("click", groundSelected);
$("resetTransformBtn").addEventListener("click", resetTransform);
$("transformResetSmall").addEventListener("click", resetTransform);
$("colliderToggle").addEventListener("click", (e) => {
  collidersVisible = !collidersVisible;
  e.currentTarget.classList.toggle("on", collidersVisible);
  for (const o of objects) refreshCollider(o);
});
$("showColliderBtn").addEventListener("click", () =>
  $("colliderToggle").click(),
);
$("testBtn").addEventListener("click", () =>
  testMode ? resetTest() : startTest(),
);
$("resetTestBanner").addEventListener("click", resetTest);
$("uniformScale").addEventListener("click", () => {
  if (!selected || testMode || walkPlayer) return;
  const previous = selected.root.scale.clone();
  const n = selected.root.scale.x;
  selected.root.scale.setScalar(n);
  try { boundsFor(selected.root); }
  catch (error) { selected.root.scale.copy(previous); notify(error.message); }
  syncInspector();
});
$("helpBtn").addEventListener("click", () => {
  clearWalkInput();
  helpDialog.showModal();
});
$("closeHelp").addEventListener("click", () => helpDialog.close());
helpDialog.addEventListener("click", (e) => {
  if (e.target === helpDialog) helpDialog.close();
});
$("exportBtn").addEventListener("click", () => saveProject());
$("exportPlayableBtn").addEventListener("click", exportPlayable);
window.addEventListener('pagehide', () => cancelExport());
$("cancelExport").addEventListener("click", () => {
  cancelExport();
  $('exportPlayableBtn').focus({ preventScroll: true });
});
$("downloadScan").onclick = () => {
  const model = objects.find(o => o.kind === 'model');
  if (!model?.exportScanBytes && !model?.exportScanFile) return;
  download(model.exportScanFile || new Blob([model.exportScanBytes], { type: 'model/gltf-binary' }), model.source.fileName);
};
$("newSceneBtn").onclick = async () => {
  if (!$("loadingOverlay").hidden || (drafts?.check() &&
      !window.confirm("Discard unsaved changes and start a new scene? Cancel to save the current project first."))) return;
  await resetScene();
  projectMessage("New scene. Files stay on this device. Save your project before leaving.");
  $("firstIdea").focus();
};
function resetScene() {
  cancelExport();
  clearPendingProject();
  return applyProject({
    presentation: DEFAULT_PRESENTATION, walk: DEFAULT_WALK, objects: [], gameplay: [],
    editor: { selectedId: null, tool: 'select', collidersVisible: false,
      camera: { position: [5.5,4.2,7.5], target: [0,1,0], near: 0.02, far: 500 } },
  }, { approval: drafts?.fingerprint() });
}
$("openExampleBtn").addEventListener("click", openExample);
$("tryIslandBtn").addEventListener("click", openExample);
$("tryIslandBtn").disabled = false;
$("openProjectBtn").addEventListener("click", () => $("projectInput").click());
bindFileInput("projectInput", openProject);
$("chooseProjectScan").addEventListener("click", () => $("projectScanInput").click());
bindFileInput("projectScanInput", openProjectScan);
$("cancelScanAnalysis").addEventListener("click", cancelScanAnalysis);
$("cancelProject").addEventListener("click", () => {
  cancelScanAnalysis();
  activeModelDownload?.abort();
  ++loadToken;
  clearPendingProject();
  finishLoading();
  projectMessage("Opening cancelled. Current scene kept.");
});
if (offlineGame) {
  // Only the verified scan picker may supply a file to an exported game.
  for (const type of ['dragenter', 'dragover', 'drop']) window.addEventListener(type, event => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
  }, true);
} else {
  viewport.addEventListener("dragenter", (e) => {
    e.preventDefault();
    $("dropOverlay").classList.add("show");
  });
  viewport.addEventListener("dragover", (e) => e.preventDefault());
  viewport.addEventListener("dragleave", (e) => {
    if (!viewport.contains(e.relatedTarget))
      $("dropOverlay").classList.remove("show");
  });
  viewport.addEventListener("drop", (e) => {
    e.preventDefault();
    $("dropOverlay").classList.remove("show");
    const file = e.dataTransfer.files?.[0];
    if (pendingProject) openProjectScan(file);
    else importFile(file);
  });
}
window.addEventListener("keydown", (e) => {
  const key = sceneShortcut(e);
  if (key === "escape" && prompts?.controls.moving) prompts.controls.stop();
  if (key === "escape" && spawnMode) setSpawnMode(false);
  if (key === "escape" && testMode) resetTest();
  if (!walkPlayer && key === "f") focus();
});
if (!offlineGame) {
  watchEditorUpdate();
  drafts = initDrafts({
    notify: projectMessage, read: projectData, serialize: serializeProject, open: openProject, save: () => saveProject(true),
    newId: THREE.MathUtils.generateUUID, busy: () => !$('loadingOverlay').hidden || !!walkPlayer || testMode,
  });
  $('aiSaveScene').onclick = () => {
    if (saveProject()) $('aiSaveScene').textContent = 'Check Downloads';
  };
  $('aiSaveScan').onclick = () => $('downloadScan').click();
  if (window === window.top && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) &&
      location.hash === '#test-openai') {
    history.replaceState(null, '', location.pathname + location.search);
    openExample().then(ready => { if (ready) prompts.prepareOpenAiTest(); });
  }
}
async function prepareOfflineGame() {
  const status = $("offlineGameStatus");
  const start = $("offlineGamePlay");
  try {
    const files = readPlayableData(offlineGame.textContent, MAX_PROJECT_BYTES);
    offlineGame.textContent = "";
    // An offline player can only read the models bundled with this game.
    offlineAssets = files.assets ?? new Map();
    if (!await openProject(new File([files.project], "scene.agc"))) {
      throw new Error($("projectStatus").textContent);
    }
    const model = pendingProject?.objects.find(entry => entry.kind === "model");
    if (!model) throw new Error('The game is missing its original scan.');
    if (files.externalScan) {
      if (model.source.fileName !== files.externalScan || !model.source.sha256)
        throw new Error('This game needs a verified scan.glb.');
      const choose = $('offlineChoose');
      $('offlineGameTitle').textContent = model.name || 'AGC · Playable game';
      status.textContent = 'Extract the ZIP, then choose scan.glb from the same folder. It stays on this device.';
      start.hidden = true;
      choose.hidden = false;
      await new Promise(resolve => {
        choose.onclick = () => $('offlineScan').click();
        bindFileInput('offlineScan', async file => {
          choose.disabled = true;
          status.textContent = 'Verifying scan.glb and preparing the game…';
          if (await openProjectScan(file)) {
            choose.hidden = true;
            start.hidden = false;
            resolve();
          } else {
            status.textContent = $('projectStatus').textContent;
            choose.disabled = false;
          }
        });
      });
    } else if (!await openProjectScan(new File([files.scan], model.source.fileName))) {
      throw new Error($("projectStatus").textContent);
    }
    if (!walkData?.spawn) throw new Error("The game has no valid spawn.");
    $("offlineGameTitle").textContent = model.name || "AGC · Playable game";
    document.title = $("offlineGameTitle").textContent;
    $('gameHud').querySelector('strong').textContent = 'PLAYING';
    status.textContent = touchInput.matches
      ? "Slide between arrows to steer. Swipe the scene to look around. Tap Jump to jump or ↻ to restart."
      : "Use WASD or the arrow keys to move, Space to jump, and R to restart.";
    const surface=surfaceFrom(objects.find(o=>o.generated)?.source?.fileName);
    if (surface) {
      const path=checkPaths();
      if (path?.failure) throw Error(path.failure);
      const pickups=gameplayEditor.definitions.filter(o=>o.type==='collectible');
      if (touchInput.matches && path?.routes?.some(r => r.jump)) {
        status.textContent='Hold Sprint jump with one thumb. Slide between arrows with the other. Tap Jump for a normal jump.';
      }
      status.textContent=(surface.kind==='shrink' ?
        (pickups.length ? pickupSummary(pickups,false,surface.choice)+'. ' : '')+
        (path?.hint ? path.hint+' ' : '')+'Land '+surface.count+' jumps. Each takeoff removes '+surface.value+'% of the remaining ground. ' :
        'Reach the far shore. Each plank breaks the moment you leave it. ')+status.textContent;
    }
    start.disabled = false;
    start.onclick = () => {
      startWalk(true);
      if (!gameSession) return;
      $("offlineGameIntro").hidden = true;
    };
  } catch (error) {
    status.textContent = `Could not open this game. ${error.message}`;
  }
}
if (offlineGame) {
  for (const option of $('gameMode').options) $('offlineMode').append(option.cloneNode(true));
  $("offlineLicenses").append($("agcPlayableLicenses").content.cloneNode(true));
  $("offlineGameIntro").hidden = false;
  for (const id of ['gameOptions', 'pauseOptions']) {
    $(id).hidden = false;
    $(id).onclick = () => {
      if (pauseDialog.open) pauseDialog.close();
      stopWalk();
      $('offlineGameIntro').hidden = false;
      $('offlineMode').focus();
    };
  }
  prepareOfflineGame();
}
if (import.meta.env.DEV)
  window.agcDebug = {
    scanEditor,
    get gameplay() { return { editor: gameplayEditor, session: gameSession }; },
    scenery: sceneryLayer,
    get walk() { return { data: walkData, player: walkPlayer }; },
    get objects() {
      return objects;
    },
    get testMode() {
      return testMode;
    },
    get selected() {
      return selected;
    },
    get dragging() {
      return dragging;
    },
    addPrimitive,
    importFile,
    resetTest,
    renderer,
    world,
    camera,
    THREE,
    localBoundsFor,
    pick(x, y) {
      const r = canvas.getBoundingClientRect();
      pointer.set(
        ((x - r.left) / r.width) * 2 - 1,
        -((y - r.top) / r.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      return raycaster
        .intersectObjects(
          objects.map((o) => o.root),
          true,
        )
        .map((h) => ({
          name: h.object.parent?.name || h.object.name,
          distance: h.distance,
          point: h.point.toArray(),
        }));
    },
  };
