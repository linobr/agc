import { attachedTo } from './prop-actions.js';
import { sceneryName } from './scenery-layer.js';
import { sceneryHitsObject, sceneryHitsRoute, sceneryHitsScenery, scenerySupported } from './scenery.js';

// Terrain sampling is the expensive part. The walk mesh is replaced on every
// rebuild and each individual object edit creates a new item, including undo.
const supported = new WeakMap();
function onGround(item, walk) {
  if (!supported.has(walk)) supported.set(walk, new WeakMap());
  const samples = supported.get(walk);
  if (!samples.has(item)) samples.set(item, scenerySupported(item, walk));
  return samples.get(item);
}

// Non-solid objects can hide the objective while a player can still win.
// Show a review note and let the designer choose a new spot or playtest it.
export function sceneryNotes(scenery, definitions, walk, route) {
  if (!walk?.spawn || !scenery.length) return [];
  const notes = [];
  const start = { position: [walk.spawn.x, walk.spawn.y + .9, walk.spawn.z], size: [.6,1.8,.6] };
  for (const [index, item] of scenery.entries()) {
    const name = sceneryName(item, index);
    const other = definitions.find(o => o.type !== 'trigger' && !attachedTo(item, o) && sceneryHitsObject(item, o));
    let message;
    if (other) message = name + ' may hide “' + other.name + '”.';
    else if (sceneryHitsObject(item, start)) message = name + ' is too close to the player start.';
    else if (sceneryHitsRoute(item, route)) message = name + ' overlaps the game route.';
    else if (!onGround(item, walk)) message = 'Check the ground and clearance under ' + name + '.';
    else {
      // Report each pair once, offering to move the later decoration.
      const previous = scenery.findIndex((o, i) => i < index && sceneryHitsScenery(item, o));
      if (previous >= 0) message = name + ' may overlap ' + sceneryName(scenery[previous], previous) + '.';
    }
    if (message) notes.push({ sceneryId: item.id, message });
  }
  return notes;
}
