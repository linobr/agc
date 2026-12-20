import * as THREE from 'three';
import { createPortalGame } from './starter-game.js';
import { portalBuild } from './portal-build.js';
import { propAction } from './prop-actions.js';
import { resolveScenery, sceneryName } from './scenery-reference.js';
import { placeOnLanding } from './landing-scenery.js';
import { planWalkBuild } from './walk-build.js';
import { findBuildStart } from './build-start.js';

async function routePlan(intent, state, options) {
  let failure;
  function tryPlan(request, current, retry) {
    if (request.portal) return portalBuild(request, current, retry);
    try { return planWalkBuild(request, current, retry); }
    catch (error) {
      if (error.code !== 'NO_OPEN_EDGE') throw error;
      if (['island', 'platform'].includes(request.kind)) return portalBuild(request, current, retry);
      failure ??= error;
    }
  }
  const plan = tryPlan(intent, state) ?? await findBuildStart(intent, state, tryPlan, options);
  if (!plan) throw failure ?? new Error('No safe round trip found. Choose an open, level player start in Walk or try another direction.');
  return plan;
}

// Keep only ordinary static scene objects in projects and undo records.
// No mesh data, runtime walk analysis or provider-supplied coordinates.
export async function prepareBuild(intent, state, options) {
  // Resolve a replacement against the current scene. Keep it in the editor,
  // undo snapshot and saved project until the whole route is accepted.
  let replacement;
  if (intent.replaceId) {
    const item = resolveScenery('island', state.scenery, intent.replaceId);
    replacement = sceneryName(item, state.scenery.indexOf(item));
    if (propAction(state, item.id) !== 'none')
      throw new Error(replacement + ' has a gameplay action. Set In game to Decoration first or build a separate island.');
    state = { ...state, scenery: state.scenery.filter(o => o !== item) };
  }
  let plan = await routePlan(intent, state, options);
  let additions;
  if (state.groups?.length) {
    try { additions = placeOnLanding(state.groups, plan); }
    catch (error) {
      // Only resize an unspecified island. Recheck the full route and all
      // models on the larger surface before offering a single proposal.
      if (error.code !== 'LANDING_FULL' || intent.kind !== 'island' || intent.large != null) throw error;
      options?.signal?.throwIfAborted();
      plan = await routePlan({ ...intent, large:true }, state, options);
      additions = placeOnLanding(state.groups, plan);
    }
  }
  const { parts, summary, hint, waypoints, portal } = plan;
  if (!parts.length || parts.length + state.entries.length > 500)
    throw new Error('This connection needs ' + parts.length + ' parts. The scene limit is 500. Remove unused objects and try again.');
  const objects = parts.map(({ name, position, scale, color, portal }) => {
    const transform = { position, scale, quaternion: [0, 0, 0, 1] };
    return {
      id: THREE.MathUtils.generateUUID(), kind: 'primitive', name, color,
      ...(portal && { portal }), bodyType: 'static', collider: 'box', transform, initial: transform,
    };
  });
  const change = { construction: { objects, present: true, waypoints, portal }, summary, hint };
  if (plan.spawnChange) change.spawnChange = plan.spawnChange;
  if (replacement) {
    change.replaceId = intent.replaceId;
    change.scenery = state.scenery;
    change.summary = 'Replace ' + replacement + ' with a walkable island. ' + summary;
  }
  if (additions) {
    change.additions = additions;
    change.scenery = [...(state.scenery || []), ...additions];
  }
  if (intent.portal && !state.route?.length && !state.timeLimit &&
      (state.definitions || []).every(o=>o.type==='launchpad')) {
    const pads=state.definitions || [];
    const verified={...plan.checkedWalk,bridgePath:waypoints};
    const game=createPortalGame(verified,change.scenery || state.scenery,pads,{compactGoal:true});
    if (!game) throw Error('The gem and return path could not be verified. Try a clearer start or fewer decorations.');
    change.definitions=[...game.definitions,...pads];
    change.portalQuest=true;
    change.summary+=' '+game.hint;
  } else if (intent.portal) change.summary+=' Existing game rules kept.';
  return change;
}

// Show the full connection from above. The preview is never added to the
// editor's pick list, walk data, drafts, export or physics world.
export function buildPreview(scene, camera, controls, dispose) {
  let preview, previous;
  function currentView() {
    return { position: camera.position.clone(), target: controls.target.clone() };
  }
  function restore(view) {
    controls.enableDamping = false;
    controls.update();
    camera.position.copy(view.position);
    controls.target.copy(view.target);
    controls.update();
    controls.enableDamping = true;
  }
  function frame(bounds) {
    const target = bounds.getCenter(new THREE.Vector3());
    const radius = bounds.getSize(new THREE.Vector3()).length() / 2;
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const angle = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
    const offset = new THREE.Vector3(.68, .93, 1).setLength(1.07 * radius / Math.sin(angle));
    restore({ position: target.clone().add(offset), target });
  }
  return {
    show(construction, spawn, newStart) {
      if (preview) {
        scene.remove(preview);
        dispose(preview);
        if (previous) restore(previous);
        previous = preview = null;
      }
      if (!construction) return;
      preview = new THREE.Group();
      if (newStart) {
        const marker = new THREE.Mesh(new THREE.ConeGeometry(.28, .85, 16),
          new THREE.MeshBasicMaterial({ color:0x236bff, depthTest:false, transparent:true }));
        marker.position.fromArray(newStart);
        marker.position.y += .5;
        marker.rotation.z = Math.PI;
        marker.renderOrder = 10;
        preview.add(marker);
      }
      const geometry = new THREE.BoxGeometry();
      const materials = new Map();
      for (const { transform, color } of construction.objects) {
        if (!materials.has(color))
          materials.set(color, new THREE.MeshStandardMaterial({ color, transparent: true, opacity: .83 }));
        const mesh = new THREE.Mesh(geometry, materials.get(color));
        mesh.scale.fromArray(transform.scale);
        mesh.position.fromArray(transform.position);
        preview.add(mesh);
      }
      scene.add(preview);
      previous = currentView();
      frame(new THREE.Box3().setFromObject(preview).expandByPoint(spawn).expandByScalar(1));
    },
    // Capture the room before the preview and the new framing after Apply.
    // History holds these two vectors only, never the orbit controls or scene.
    captureView() { return previous || currentView(); },
    keepView(view) {
      previous = null;
      if (view) restore(view);
    },
    get savedView() { return previous; },
  };
}
