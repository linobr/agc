import { assetById, LIBRARY } from './asset-catalog.mjs';
import { prepareAssets } from './asset-loader.js';
import { placeRequested } from './prompt-objects.js';
import { MAX_SCENERY } from './project.js';
import { validSceneryPlan } from './prompt-plan.mjs';
import { scenerySize } from './scenery-clearance.js';

// Only retry identical titles or explicitly smaller editions. A similar
// tag is never enough to substitute one type of object for another.
export function compactModels(groups, entries = LIBRARY) {
  return groups.map(group => {
    if (group.scale !== 1) return group;
    const title = assetById(group.assetId).name.toLowerCase();
    let best = group, radius = scenerySize(group).radius;
    for (const entry of entries) {
      if (entry.name.toLowerCase().replace(/^(?:small|miniature|compact|tiny) /, '') !== title) continue;
      const candidate = { ...group, assetId: entry.id };
      const size = scenerySize(candidate);
      if (size.radius < radius) {
        best = candidate;
        radius = size.radius;
      }
    }
    return best;
  });
}

function tryLayout(groups, state, keepScale = false) {
  if (!groups.length) return;
  try {
    return placeRequested(groups, state, null, {
      library: true, plan: { groups },
      expected: groups.map(g => ({ scale: !keepScale && g.scale === 1 ? null : g.scale })),
    });
  } catch (error) {
    if (!error.message.startsWith('No clear space')) throw error;
  }
}

function compactLayout(groups, state, compact) {
  if (!compact.some((g, i) => g !== groups[i])) return;
  let layout;
  // Retain the originals for single objects if changing just the repeated
  // groups leaves enough space for the whole list.
  if (compact.some((g, i) => g !== groups[i] && g.count > 1) &&
      compact.some((g, i) => g !== groups[i] && g.count === 1))
    layout = tryLayout(compact.map((g, i) => g.count > 1 ? g : groups[i]), state);
  return layout || tryLayout(compact, state);
}

function unavailableAnchor(group, state) {
  if (group.placement === 'bridge' && !state.walk.landmarks?.some(o => o.kind === 'bridge'))
    return 'No bridge found on this map';
  if (group.placement === 'goal' && !state.definitions.some(o => o.type === 'goal' && o.enabled))
    return 'No active goal on this map';
}

// A single broken file should not discard the other verified placements.
// Deduplicate attempts within this preview, including failed downloads.
export function modelLoader(signal, allowOnline, errors) {
  const models = new Map();
  return function load(group) {
    signal.throwIfAborted();
    const id = group.assetId;
    if (!models.has(id)) models.set(id, prepareAssets([group], { signal, allowOnline }).then(() => true, error => {
      signal.throwIfAborted();
      const prefix = 'Could not load ' + assetById(id).name;
      errors.push(error.message.startsWith(prefix) ? error.message : prefix + '. ' + error.message);
      return false;
    }));
    return models.get(id);
  };
}

// Work on a draft. Never download a model until it has a safe position.
// The UI applies the returned set together, or discards it on cancellation.
export async function libraryPreview({ groups, missing, pinned, allowOnline, onlineUnavailable, hints }, state, signal, describe, { combined = false } = {}) {
  signal.throwIfAborted();
  if (groups.length && (!validSceneryPlan({ groups }) || groups.some(g => g.kind !== 'asset')))
    throw new Error('Check the model count and sizes.');
  const errors = [];
  if (onlineUnavailable) errors.push('Online library unavailable. Not found locally: ' + missing.join(', ') + '.');
  else if (hints?.length) {
    errors.push('Not found locally: ' + missing.join(', ') + '.');
    errors.push('Enable “Check online for missing models” to look for ' + [...new Set(hints)].join(', ') + '.');
  } else if (missing.length) errors.push((combined && !allowOnline ? 'Not found locally: ' : 'Not found in the 3D libraries: ') + missing.join(', ') + '.');
  const load = modelLoader(signal, allowOnline, errors);

  const candidates = groups.filter(group => {
    const reason = unavailableAnchor(group, state);
    if (reason) errors.push(reason + '. Skipped ' + group.count + ' × ' + assetById(group.assetId).name + '.');
    return !reason;
  });
  const room = MAX_SCENERY - state.scenery.length;
  const count = candidates.reduce((sum, g) => sum + g.count, 0);
  let layout = count <= room && tryLayout(candidates, state);
  let compact = candidates;
  if (!layout && !pinned && count <= room) {
    compact = compactModels(candidates);
    layout = compactLayout(candidates, state, compact);
  }
  const placed = { groups: [], additions: [] };
  if (layout) {
    // If one file is broken, retain every other placement exactly as tested.
    const loaded = await Promise.all(layout.groups.map(load));
    let offset = 0;
    for (const [i, group] of layout.groups.entries()) {
      if (loaded[i]) {
        placed.groups.push(group);
        placed.additions.push(...layout.additions.slice(offset, offset + group.count));
      }
      offset += group.count;
    }
  } else if (count === 1 && room > 0) {
    errors.push('No clear space for 1 × ' + assetById(candidates[0].assetId).name + '.');
  } else {
    // One attempt per copy, one of each type before repeats. Never retry a
    // blocked slot as the scene gets fuller. Keep the requested order for
    // the summary, selection and undo regardless of placement order.
    const draft = { ...state, scenery: state.scenery.slice() };
    const slots = candidates.map((group, i) => ({
      group: group.count > 1 ? compact[i] : group, items: [],
    }));
    const rounds = Math.max(0, ...candidates.map(g => g.count));
    for (let copy = 0; copy < rounds; copy++) {
      for (const slot of slots) {
        if (slot.stopped || copy >= slot.group.count) continue;
        const { group, items } = slot;
        const left = group.count - items.length;
        const label = left + ' × ' + assetById(group.assetId).name + '.';
        if (draft.scenery.length >= MAX_SCENERY) {
          errors.push('Scene limit (' + MAX_SCENERY + '). Skipped ' + label);
          slot.stopped = true;
          continue;
        }
        // A full project alone is no reason to switch models or sizes.
        // Keep repeated copies at the scale chosen for the first one.
        const shrink = count <= room && group.count > 1 && group.scale === 1;
        const one = { ...group, count: 1, scale: items[0]?.scale ?? (shrink ? .5 : group.scale) };
        const part = tryLayout([one], draft, items.length > 0);
        if (!part || !await load(group)) {
          if (!part) errors.push('No clear space for ' + label);
          slot.stopped = true;
          continue;
        }
        signal.throwIfAborted();
        items.push(...part.additions);
        draft.scenery.push(...part.additions);
      }
    }
    for (const { group, items } of slots) {
      if (!items.length) continue;
      placed.groups.push({ ...group, count: items.length, scale: items[0].scale });
      placed.additions.push(...items);
    }
  }
  signal.throwIfAborted();
  const notes = errors.join(' ');
  // In a mixed preview the independent game or scan edit is still useful.
  if (combined) return {
    ...(placed.additions.length && { scenery: state.scenery.concat(placed.additions), additions: placed.additions }),
    summary: [placed.groups.length && describe(placed.groups, true), notes].filter(Boolean).join(' '),
    partial: errors.length > 0,
  };
  if (!placed.additions.length) throw new Error(notes + ' Nothing added. Try + → 3D library.');
  const summary = describe(placed.groups);
  const result = 'Added ' + placed.groups.map(group =>
    group.count + ' × ' + assetById(group.assetId).name).join(', ') + '.';
  return {
    scenery: state.scenery.concat(placed.additions), additions: placed.additions,
    summary: ['3D library · ' + summary, notes].filter(Boolean).join(' '),
    libraryResult: [result, notes].filter(Boolean).join(' '),
  };
}
