import { resolveScenery, sceneryName, sceneryReference } from './scenery-reference.js';
import { syncPropActions } from './prop-actions.js';
import { normalizeRequest } from './prompt-language.js';
import { sceneryColors, validChatPlan, chatHelp } from './prompt-plan.mjs';
import { placeRequested } from './prompt-objects.js';
import { sceneryNotes } from './scenery-review.js';
import { createLaunchpad, launchRequest } from './launchpad.js';
import { challengePreview, challengeRequest } from './challenges.js';
import { commandPlan, proposeGame } from './game-prompt.js';
import { GAME_LIMITS } from './gameplay.js';

const germanColors = {
  rot: 'red', blau: 'blue', grün: 'green', gruen: 'green', gelb: 'yellow', schwarz: 'black',
  weiss: 'white', weiß: 'white', rosa: 'pink', braun: 'brown', grau: 'gray', lila: 'purple', silber: 'silver',
};

// Resolve pronouns here. Object names, IDs and coordinates stay on this device.
export function objectFollowup(text) {
  const words = normalizeRequest(text);
  if (/^(?:(?:turn|rotate) (?:it|that|the last (?:object|one))|drehe? (?:ihn|sie|es|das))$/.test(words)) return 'rotate';
  const named = words.match(/^(?:make|paint|colou?r|mach(?:e)?|färbe?) ([\p{L}\d# -]+?) (?:a bit |etwas |noch )?([\p{L}]+)$/u);
  const turn = words.match(/^(?:turn|rotate|drehe?) ([\p{L}\d# -]+)$/u);
  if (named || turn) {
    const [, noun, word] = named || turn;
    const action = turn ? 'rotate' : propertyEdit(word);
    const reference = action && sceneryReference(noun);
    if (reference) return { action, reference };
  }
  const match = words.match(/^(?:(?:make|paint|color|colour) (?:it|that|this|the last (?:one|object))|(?:mach|färb)e? (?:ihn|sie|es|das)) (?:a bit |etwas |noch )?([\p{L}]+)$/u);
  if (!match) return null;
  return propertyEdit(match[1]);
}

function propertyEdit(word) {
  if (/^(?:taller|higher|höher|hoeher)$/.test(word)) return 'taller';
  if (/^(?:bigger|larger|größer|grösser|groesser)$/.test(word)) return 'grow';
  if (/^(?:smaller|shorter|kleiner|niedriger)$/.test(word)) return 'shrink';
  const color = germanColors[word] ?? word;
  return Object.hasOwn(sceneryColors, color) ? color : null;
}

export function changeObject(edit, state, selected, chosenId) {
  let target;
  if (typeof edit === 'object') {
    target = resolveScenery(edit.reference, state.scenery, chosenId);
    edit = edit.action;
  } else target = state.scenery.find(o => o.id === selected) || state.scenery.at(-1);
  if (!target) throw new Error('Which object should I edit? Add a decoration first, then select it in Objects.');
  const item = { ...target };
  const name = sceneryName(item, state.scenery.indexOf(target));
  let summary;
  if (edit === 'taller' && item.kind === 'custom') {
    const top = Math.max(...item.parts.map(p => p.y + p.height / 2));
    if (top >= 3.999) throw new Error(name + ' is already at the design height limit.');
    const factor = Math.min(1.25, 3.999 / top);
    item.parts = item.parts.map(p => ({ ...p, y: p.y * factor, height: p.height * factor }));
    summary = 'Raise ' + name + ' to ' + (top * factor * item.scale).toFixed(2) + ' m. Keep its footprint.';
  } else if (edit === 'rotate') {
    item.yaw = (item.yaw + Math.PI / 4) % (Math.PI * 2);
    summary = 'Rotate ' + name + ' by 45°.';
  } else if (edit === 'grow' || edit === 'shrink' || edit === 'taller') {
    item.scale = Math.min(2, Math.max(.5, Math.round(item.scale * (edit === 'shrink' ? 80 : 125)) / 100));
    if (item.scale === target.scale) throw new Error(name + ' is already at the size limit.');
    summary = 'Resize ' + name + ' to ' + item.scale + '×.';
  } else {
    item.color = sceneryColors[edit];
    // Recolor the dominant material, preserving trim, windows and other details.
    if (item.kind === 'custom') {
      const weights = new Map();
      for (const part of item.parts)
        weights.set(part.color, (weights.get(part.color) ?? 0) + part.width * part.depth * part.height);
      const main = weights.has(target.color) ? target.color : [...weights].sort((a,b) => b[1]-a[1])[0][0];
      item.parts = item.parts.map(part => part.color === main ? { ...part, color: item.color } : part);
    }
    summary = item.kind === 'asset' ? 'Tint ' + name + ' ' + edit + '.' : 'Set the main color of ' + name + ' to ' + edit + '.';
  }
  const scenery = state.scenery.map(o => o === target ? item : o);
  const changes = syncPropActions(state, { scenery, additions: [item], selectedProp: item.id, summary });
  if (edit === 'grow' || edit === 'taller') {
    const issue = sceneryNotes([...scenery.filter(o => o !== item), item], changes.definitions ?? state.definitions, state.walk, state.route)
      .find(note => note.sceneryId === item.id);
    if (issue) throw new Error('Move ' + name + ' to a clearer spot before making it bigger.');
  }
  return changes;
}

export function withLaunch(changes, state, launch) {
  const scene = { ...state, ...changes };
  if (scene.definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
  const pad = launch.surface ? null : createLaunchpad(scene, undefined, launch.spinner);
  const summary = [changes.summary, launch.surface ? 'Mark a launch spot.' : 'Add a jump pad.'].filter(Boolean).join(' ');
  return { ...changes, launch, summary, pad, route: scene.route, starter: scene.starter,
    // Preserve the entire draft when the user moves a marker in a mixed edit.
    beforePad: scene.definitions, definitions: pad ? scene.definitions.concat(pad) : scene.definitions };
}

// Interpret one whole reply against a temporary scene. Nothing is applied
// until every operation has passed its normal local checks and the user agrees.
export function conversationPreview(plan, state, selected, { lightingPreview, checkCapacity, describeScenery, relative, objects }) {
  if (!validChatPlan(plan)) throw new Error(chatHelp);
  if (!plan.groups.length && !plan.commands.length) return null;
  const changes = {}, summaries = [];
  let launch;
  for (const command of plan.commands) {
    const scene = { ...state, ...changes };
    const jump = launchRequest(command);
    if (jump) {
      if (launch) throw new Error('Mark one jump spot at a time.');
      launch = jump;
      continue;
    }
    const edit = objectFollowup(command), challenge = challengeRequest(command);
    let next;
    if (edit) {
      next = changeObject(edit, scene, selected);
    } else if (challenge) next = challengePreview(challenge, scene);
    else next = lightingPreview(command, scene.presentation);
    if (!next) {
      const intent = commandPlan(command);
      if (intent.action === 'remove') throw new Error(chatHelp);
      next = proposeGame(intent, scene, command);
      // Never let a chat interpretation discard an existing game or a
      // preceding command. Explicit replacement has its own reviewed flow.
      if (next.replace) throw new Error('This would replace your current game. Use Edit game to preview a replacement, or ask for additions only.');
    }
    summaries.push(next.summary);
    Object.assign(changes, next);
  }
  if (plan.groups.length) {
    const scene = { ...state, ...changes };
    checkCapacity(plan, scene);
    const { groups, additions } = placeRequested(plan.groups, scene, relative, objects);
    changes.scenery = scene.scenery.concat(additions);
    changes.additions = [...(changes.additions || []), ...additions];
    summaries.push(describeScenery(groups, true));
    if (relative) summaries.push('Near ' + relative.label + '.');
  }
  changes.summary = summaries.join(' ');
  return launch ? withLaunch(changes, state, launch) : changes;
}
