import { assetById, LIBRARY } from './asset-catalog.mjs';
import { prepareAssets } from './asset-loader.js';
import { placeRequested } from './prompt-objects.js';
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

function place(items, state) {
  return placeRequested(items, state, null, {
    library: true, plan: { groups: items },
    expected: items.map(g => ({ scale: g.scale === 1 ? null : g.scale })),
  });
}

function tryLayout(groups, state) {
  if (!groups.length) return;
  try { return place(groups, state); }
  catch (error) {
    if (!error.message.startsWith('No clear space')) throw error;
  }
}

// Work on a draft. No partial edit is committed, even if the user cancels
// while a model is downloading. Failed files are never replaced by geometry.
export async function libraryPreview({ groups, missing, pinned }, state, signal, describe) {
  if (groups.length && !validSceneryPlan({ groups })) throw new Error('Check the model count and sizes.');
  const errors = [];
  if (missing.length) errors.push('Not found in the 3D libraries: ' + missing.join(', ') + '.');
  const models = new Map();
  async function load(list) {
    const available = await Promise.all(list.map(group => {
      const id = group.assetId;
      if (!models.has(id)) models.set(id, prepareAssets([group], { signal }).then(() => true, error => {
        signal.throwIfAborted();
        errors.push('Could not load ' + assetById(id).name + '. ' + error.message);
        return false;
      }));
      return models.get(id);
    }));
    signal.throwIfAborted();
    return list.filter((_, i) => available[i]);
  }
  // Test geometry against local bounds first. Download only the chosen files.
  let layout = tryLayout(groups, state);
  if (!layout && !pinned) {
    const compact = compactModels(groups);
    // Prefer retaining the originals for single objects if resizing just
    // the repeated groups leaves enough space for the whole list.
    if (compact.some((g, i) => g !== groups[i] && g.count > 1) &&
        compact.some((g, i) => g !== groups[i] && g.count === 1))
      layout = tryLayout(compact.map((g, i) => g.count > 1 ? g : groups[i]), state);
    if (!layout && compact.some((g, i) => g !== groups[i])) layout = tryLayout(compact, state);
  }
  const loaded = await load(layout?.groups || groups);
  let placed = layout && loaded.length === groups.length ? layout : null;
  if (!placed) {
    // Give each available group a chance without relaxing route checks.
    placed = { groups: [], additions: [] };
    for (const group of loaded) {
      const draft = { ...state, scenery: [...state.scenery, ...placed.additions] };
      const part = tryLayout([group], draft);
      if (part) {
        placed.groups.push(...part.groups);
        placed.additions.push(...part.additions);
      } else {
        errors.push('No clear space for ' + group.count + ' × ' + assetById(group.assetId).name + '.');
      }
    }
  }
  const notes = errors.join(' ');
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
