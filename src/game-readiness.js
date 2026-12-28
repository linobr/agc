import { Vector3 } from 'three';
import { sceneryNotes } from './scenery-review.js';
import { GameSession } from './gameplay.js';
import { verifiedPortalGame } from './starter-game.js';
import { enemyTouches } from './enemies.js';
import { verifiedJumpPickup } from './jump-verification.js';

const contactRadius = 0.3;
const playerHeight = 1.8;
const noStandingPosition = 'No standing position confirmed within contact range. Check height, floor support and clearance.';

// Use the game's own contact volumes and action order. A trigger can enable a
// pickup under the player, then that pickup can unlock or activate the goal.
function instantWin(definitions, walk) {
  const session = new GameSession(definitions, () => 0);
  for (let i = 0; i < session.total + 2; i++) {
    const before = session.collected.size;
    const entering = session.inside.size === 0;
    session.tick(walk.spawn, 0, walk);
    if (session.won) return session.finishedBy;
    // After the initial enter events only a new pickup can fire another action.
    if (!entering && session.collected.size === before) break;
  }
  return null;
}

// An obstructed centre does not imply an obstructed contact zone. Try other
// approach rays at the standable height and check for short local detours.
// Probe floor geometry only after finding a clear two-leg path.
function wallInWay(point, positions, walk, budget) {
  const { spawn } = walk;
  if (!walk.wallBetween?.(spawn, point, budget)) return false;
  for (const [x, z] of positions) {
    if (x === point.x && z === point.z) continue;
    if (!walk.wallBetween(spawn, new Vector3(x, point.y, z), budget)) return false;
  }
  const side = new Vector3(point.z - spawn.z, 0, spawn.x - point.x).normalize();
  for (const offset of [1.5, -1.5, 3, -3]) {
    const bend = spawn.clone().lerp(point, 0.5).addScaledVector(side, offset);
    if (walk.wallBetween(spawn, bend, budget) || walk.wallBetween(bend, point, budget)) continue;
    if (budget.cells <= 0 || budget.contacts <= 0) return false;
    const floor = walk.support(bend, 0.35, 0.55);
    if (floor?.triangle.regionId !== walk.activeRegion.id) continue;
    bend.y = floor.height + 0.04;
    if (walk.clear(bend)) return false;
  }
  return true;
}

function inspectContactSupport(object, walk, budget) {
  const [x, y, z] = object.position;
  const [halfX, halfY, halfZ] = object.size.map(size => size / 2);
  const top = y + halfY;
  const lowestFoot = y - halfY - playerHeight;
  const probeBottom = lowestFoot - 0.25;
  const ceilings = [top, (top + lowestFoot) / 2, walk.spawn.y + 0.05]
    .filter(height => height >= lowestFoot && height <= top);
  const positions = [[x, z]];
  for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
    if (dx || dz) positions.push([x + dx * (halfX + contactRadius) * 0.8, z + dz * (halfZ + contactRadius) * 0.8]);
  }

  let otherRegion = false;
  for (const [probeX, probeZ] of positions) {
    const sampledHeights = new Set();
    for (const ceiling of ceilings) {
      const hit = walk.support(new Vector3(probeX, ceiling, probeZ), 0, ceiling - probeBottom);
      if (!hit?.triangle.regionId || sampledHeights.has(hit.height)) continue;
      sampledHeights.add(hit.height);
      // Ground the capsule using the same slope clearance as an automatic spawn.
      const foot = hit.height + contactRadius * (1 / hit.triangle.walkNormal.y - 1) + 0.04;
      if (foot < lowestFoot || foot > top) continue;
      const position = new Vector3(probeX, foot, probeZ);
      const { valid, regionId } = walk.validateSpawn(position);
      if (!valid) continue;
      if (regionId !== walk.activeRegion.id) {
        otherRegion = true;
        continue;
      }
      return wallInWay(position, positions, walk, budget)
        ? 'A wall crosses the direct path from the start. Test a detour or move this object.' : null;
    }
  }
  return otherRegion
    ? 'Only sampled standing positions on a different surface region from the spawn. Test the connection in Game Test.'
    : noStandingPosition;
}

// All contacts for a frame are sampled before applying rules. Only the last
// write to a target within one object's event survives to the goal check or
// the next frame. A trigger's enter and leave events are independent.
function finalWrites(object) {
  return object.rules.filter(({ event, action }, i, rules) =>
    (action.type === 'activate' || action.type === 'deactivate') &&
    !rules.slice(i + 1).some(later => later.event === event && later.action.targetId === action.targetId));
}

// A trigger can disable itself on entry. Its leave rules then require a
// separate reachable activation. Revisit it once when such a path appears.
// Never let an inaccessible leave event bootstrap its own activation loop.
function reachable({ definitions, byId, writes, excluded }, omit = null) {
  const allowed = object => object !== omit && !excluded.has(object);
  const active = new Set(definitions.filter(o => o.enabled && allowed(o)));
  const noLeave = new Set(definitions.filter(o => o.type === 'trigger' &&
    writes.get(o).some(({ event, action }) =>
      event === 'enter' && action.type === 'deactivate' && action.targetId === o.id)));
  const queue = [...active];
  for (const object of queue) {
    for (const { event, action } of writes.get(object)) {
      if (action.type !== 'activate' || event === 'leave' && noLeave.has(object)) continue;
      const target = byId.get(action.targetId);
      if (!target || !allowed(target)) continue;
      const canLeave = noLeave.delete(target);
      if (canLeave || !active.has(target)) queue.push(target);
      active.add(target);
    }
  }
  return { active, noLeave };
}

const finishes = (object, noLeave) => object.rules.some(rule => rule.action.type === 'finishGame' &&
  !(rule.event === 'leave' && noLeave.has(object)));

// If A permanently disables B, B must be collected before or at the same
// time as A. A cycle requires all its pickups in one tick, which is impossible
// when two of their player contact volumes are disjoint.
function pickupConflict(pickups, disabled, activators) {
  const after = new Map();
  for (const pickup of pickups) {
    if (!disabled.has(pickup.id) || activators.get(pickup.id)?.some(source => source !== pickup)) continue;
    after.set(pickup, disabled.get(pickup.id));
  }
  const paths = new Map();
  for (const pickup of after.keys()) {
    const chain = new Set([pickup]);
    for (const current of chain) {
      for (const next of after.get(current) ?? []) chain.add(next);
      if (!paths.get(current)?.has(pickup)) continue;
      const separate = pickup.position.some((value, axis) => {
        const reach = axis === 1 ? playerHeight : 2 * contactRadius;
        return Math.abs(value - current.position[axis]) > (pickup.size[axis] + current.size[axis]) / 2 + reach + 1e-8;
      });
      if (separate) return [current, pickup];
    }
    paths.set(pickup, chain);
  }
  return null;
}

// A mandatory pickup can disable the goal. Another pickup can restore it
// only if that pickup need not have fired first. Remove one possible key at a
// time to check for forced ordering, without enumerating pickup permutations.
function finishPaths(graph) {
  const { pickups, writes } = graph;
  const { active, noLeave } = reachable(graph);
  const disabled = new Map(), activators = new Map();
  for (const object of active) {
    for (const { event, action } of writes.get(object)) {
      if (event === 'leave' && noLeave.has(object)) continue;
      if (action.type === 'deactivate' && object.type !== 'collectible') continue;
      const targets = action.type === 'activate' ? activators : disabled;
      if (!targets.has(action.targetId)) targets.set(action.targetId, []);
      targets.get(action.targetId).push(object);
    }
  }
  const before = new Map();
  const canRestore = (source, switches) => {
    if (source.type !== 'collectible') return true;
    if (!before.has(source)) before.set(source, reachable(graph, source).active);
    return switches.every(pickup => before.get(source).has(pickup));
  };
  const allActive = pickups.every(o => active.has(o));
  const conflict = allActive && [...active].some(o => o.type === 'goal' && o.requireAll)
    ? pickupConflict(pickups, disabled, activators) : null;
  const locked = new Map();
  let possible = false;
  for (const object of active) {
    if (finishes(object, noLeave)) possible = true;
    if (object.type !== 'goal') continue;
    if (object.requireAll && (!allActive || conflict)) continue;
    const switches = disabled.get(object.id);
    if (object.requireAll && switches) {
      const restores = (activators.get(object.id) ?? []).filter(source => canRestore(source, switches));
      activators.set(object.id, restores);
      if (!restores.length) {
        locked.set(object, switches[0]);
        continue;
      }
    }
    possible = true;
  }
  return { active, noLeave, possible, locked, disabled, activators, conflict };
}

// Optimistic horizontal travel only. Measure to the nearest edge of a contact
// volume, ignoring obstacles, vertical movement and time spent changing direction.
function contactGap(a, b) {
  return Math.hypot(
    Math.max(0, Math.abs(a.x - b.x) - a.halfX - b.halfX),
    Math.max(0, Math.abs(a.z - b.z) - a.halfZ - b.halfZ),
  );
}

function timeLimitProblem(graph, spawn, seconds) {
  const speed = 3; // WalkPlayer's normalized horizontal movement in m/s.
  const start = { x: spawn.x, z: spawn.z, halfX: 0, halfZ: 0 };
  const areas = new Map();
  let canRespawn = false;
  for (const object of graph.definitions) {
    if (object.type === 'checkpoint' || object.type === 'enemy') {
      canRespawn = true;
      continue;
    }
    const { position, size } = object;
    areas.set(object, { x: position[0], z: position[2],
      halfX: size[0] / 2 + contactRadius, halfZ: size[2] / 2 + contactRadius });
  }
  const distances = new Map();
  for (const [object, area] of areas) {
    let distance = contactGap(start, area);
    // A catch or a fall at a saved flag can skip part of the return trip.
    // Otherwise every mandatory item must be visited on the way to the goal.
    if (object.requireAll && !canRespawn) for (const pickup of graph.pickups) {
      const stop = areas.get(pickup);
      distance = Math.max(distance, contactGap(start, stop) + contactGap(stop, area));
    }
    distances.set(object, distance);
  }

  // Exclude only contacts beyond the budget and recheck all possible wins,
  // including custom finish rules, switches and alternative goals. Allow one
  // frame of timing slack. Search longer distances only if every route fails.
  const possible = limit => {
    const excluded = new Set();
    for (const [object, distance] of distances) if (distance > limit) excluded.add(object);
    return !excluded.size || finishPaths({ ...graph, excluded }).possible;
  };
  const budget = (seconds + .05) * speed;
  if (possible(budget)) return null;
  const longer = [...distances.values()].filter(d => d > budget).sort((a, b) => a - b);
  let lo = 0, hi = longer.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (possible(longer[mid])) hi = mid;
    else lo = mid + 1;
  }
  const minimum = Math.ceil(longer[lo] / speed);
  const fix = minimum > 600 ? 'Shorten the route' : `Set the timer to at least ${minimum} s`;
  return `${seconds} s is too short to finish. ${fix} or switch to Classic.`;
}

// Treat rules as possible, even if a wall or another action may prevent them
// from firing. This can prove a game has no configured way to finish, but
// cannot prove that a player can actually reach its gameplay objects.
export function inspectGameReadiness(definitions, { reachedGoal, paths, hasScan, hasWalkData, hasSpawn, walkData, timeLimit = 0, scenery = [], route }) {
  const byId = new Map(definitions.map(object => [object.id, object]));
  const writes = new Map(definitions.map(o => [o, finalWrites(o)]));
  const pickups = definitions.filter(o => o.type === 'collectible' && !o.optional &&
    (!paths?.routes || paths.contacts.has(o.id)));
  const graph = { definitions, byId, writes, pickups, excluded: new Set() };
  const { active: pending, noLeave, possible: hasWinCondition, locked, disabled, activators, conflict } = finishPaths(graph);
  const inactiveCollectibles = pickups.filter(o => !pending.has(o));

  const blockers = [];
  if (!hasScan) blockers.push('Import a GLB scan or another supported mesh to validate the spawn.');
  else if (!hasWalkData) blockers.push('Recalculate walk surfaces to validate the spawn.');
  else if (!hasSpawn) blockers.push('Place a valid spawn or try Auto Spawn / Reset.');
  if (paths?.failure) blockers.push(paths.failure);
  else if (definitions.some(o=>o.checkpointGate && o.enabled) &&
           !definitions.some(o=>o.type==='checkpoint' && pending.has(o)))
    blockers.push('Add or enable a checkpoint to unlock the gate.');
  if (!hasWinCondition) {
    if (conflict) {
      const [a, b] = conflict;
      blockers.push(`“${a.name}” and “${b.name}” cannot be collected together. Remove a deactivation rule or add a way to reactivate a collectible.`);
    } else if (locked.size) {
      for (const [goal, pickup] of locked)
        blockers.push(`Required collectible “${pickup.name}” disables “${goal.name}”. Remove the rule or add a way to reactivate the goal.`);
    } else {
      const trap = [...noLeave].find(o => pending.has(o) && o.rules.some(rule =>
        rule.event === 'leave' && ['activate', 'finishGame'].includes(rule.action.type)));
      if (trap) blockers.push(`“${trap.name}” disables itself on entry. Keep it active or reactivate it before leaving.`);
      else blockers.push('Add an active goal or a Finish game rule. Goals that require every collectible also need a way to activate each one.');
    }
  }

  // A timed, simulated mixed route already includes the deadline. The
  // generic bound assumes every non-bonus crystal is mandatory.
  if (!blockers.length && !paths?.routes && timeLimit > 0 && walkData?.spawn) {
    const problem = timeLimitProblem(graph, walkData.spawn, timeLimit);
    if (problem) blockers.push(problem);
  }

  const notes = inactiveCollectibles.map(object => ({
    objectId: object.id,
    message: `Enable “${object.name}” or add an activation rule from an active object.`,
  }));
  if (walkData?.spawn) {
    for (const enemy of definitions) {
      if (!enemy.enabled || enemy.type !== 'enemy') continue;
      if (enemyTouches(new Vector3().fromArray(enemy.position), walkData.spawn, walkData)) {
        notes.push({ objectId: enemy.id, message: `“${enemy.name}” touches the player at spawn. Move the enemy or the start position.` });
      }
    }
  }
  if (hasWinCondition && walkData?.spawn) {
    const winner = byId.get(instantWin(definitions, walkData));
    if (winner && !(paths?.surface && paths.contacts.has(winner.id))) {
      const tip = winner.type === 'goal'
        ? 'Move the goal away from the start or require a collectible outside the start area.'
        : 'Move the object away from the start or change its Finish game rule.';
      notes.push({ objectId: winner.id, message: `“${winner.name}” ends the game immediately at spawn. ${tip}` });
    }
  }
  if (walkData?.spawn && walkData.activeRegion && !verifiedPortalGame(walkData, definitions)) {
    const needsCollectibles = [...pending].some(object => object.type === 'goal' && object.requireAll);
    const needsCheckpoints = [...pending].some(object => object.type === 'goal' && object.requireCheckpoints);
    const required = new Set();
    for (const object of pending) {
      if (object.type === 'goal' || (object.type === 'collectible' && !object.optional && needsCollectibles) ||
          (object.type === 'checkpoint' && needsCheckpoints) || finishes(object, noLeave))
        required.add(object);
    }
    // Trace only activation chains that lead to required contacts. Set
    // iteration visits newly added prerequisites and stops at cycles.
    const candidates = new Set(required);
    const sources = target => !target.enabled || (target.requireAll && disabled.has(target.id))
      ? activators.get(target.id) ?? [] : [];
    for (const target of candidates)
      for (const source of sources(target)) candidates.add(source);
    const warnings = new Map();
    const budget = { cells: 2048, contacts: 32000 };
    const samples = new Map();
    for (const object of candidates) {
      if (object.id===reachedGoal || paths?.contacts?.has(object.id)) continue;
      // Objects can occupy exactly the same zone, including spawn triggers.
      const key = [...object.position, ...object.size].join(',');
      if (!samples.has(key)) samples.set(key, inspectContactSupport(object, walkData, budget));
      const warning = samples.get(key);
      // A verified airborne pickup needs no standing position. Leave every
      // other object, region, wall, rule and scenery warning independent.
      if (warning === noStandingPosition && verifiedJumpPickup(walkData, definitions, object)) continue;
      if (warning) warnings.set(object, warning);
    }
    // A working alternative switch or finish route makes a remote switch
    // optional. These samples are advisory and never block an export.
    if (warnings.size && candidates.size > required.size) {
      const remaining = finishPaths({ ...graph, excluded: warnings });
      if (!remaining.possible) {
        for (const target of required) {
          if (remaining.active.has(target) && !remaining.locked.has(target)) continue;
          for (const source of sources(target)) required.add(source);
        }
      }
    }
    for (const [object, warning] of warnings) {
      if (required.has(object)) notes.push({ objectId: object.id, message: `“${object.name}”: ${warning}` });
    }
  }
  notes.push(...sceneryNotes(scenery, definitions, walkData, route));
  return { blockers, notes };
}
