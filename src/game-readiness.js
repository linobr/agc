import { Vector3 } from 'three';
import { GameSession } from './gameplay.js';
import { enemyTouches } from './enemies.js';

const contactRadius = 0.3;
const playerHeight = 1.8;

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
    : 'No standing position confirmed within contact range. Check height, floor support and clearance.';
}

// All contacts for a frame are sampled before applying rules. Only the last
// write to a target within one object's event survives to the goal check or
// the next frame. A trigger's enter and leave events are independent.
function finalWrites(object) {
  return object.rules.filter(({ event, action }, i, rules) =>
    (action.type === 'activate' || action.type === 'deactivate') &&
    !rules.slice(i + 1).some(later => later.event === event && later.action.targetId === action.targetId));
}

function reachable(definitions, byId, writes, excluded = new Set()) {
  const pending = new Set(definitions.filter(o => o.enabled && !excluded.has(o)));
  for (const object of pending) {
    for (const { action } of writes.get(object)) {
      if (action.type !== 'activate') continue;
      const target = byId.get(action.targetId);
      if (target && !excluded.has(target)) pending.add(target);
    }
  }
  return pending;
}

const finishes = object => object.rules.some(rule => rule.action.type === 'finishGame');

// All pickups must fire before a requireAll goal can win. A pickup disabling
// that goal is conclusive only if no reachable event can enable it again.
// Assume other pickups can be collected in either order.
function finishPaths(active, pickups, writes) {
  const disabled = new Map(), activations = new Set();
  for (const object of active) {
    for (const { action } of writes.get(object)) {
      if (action.type === 'activate') activations.add(action.targetId);
      else if (object.type === 'collectible') disabled.set(action.targetId, object);
    }
  }
  const canCollectAll = pickups.every(o => active.has(o));
  const locked = new Map();
  let possible = false;
  for (const object of active) {
    if (finishes(object)) possible = true;
    if (object.type !== 'goal') continue;
    if (object.requireAll && !canCollectAll) continue;
    if (object.requireAll && disabled.has(object.id) && !activations.has(object.id))
      locked.set(object, disabled.get(object.id));
    else possible = true;
  }
  return { possible, locked, disabled };
}

// Treat rules as possible, even if a wall or another action may prevent them
// from firing. This can prove a game has no configured way to finish, but
// cannot prove that a player can actually reach its gameplay objects.
export function inspectGameReadiness(definitions, { hasScan, hasWalkData, hasSpawn, walkData }) {
  const byId = new Map(definitions.map(object => [object.id, object]));
  const writes = new Map(definitions.map(o => [o, finalWrites(o)]));
  const pending = reachable(definitions, byId, writes);
  const pickups = definitions.filter(o => o.type === 'collectible');
  const inactiveCollectibles = pickups.filter(o => !pending.has(o));
  const { possible: hasWinCondition, locked, disabled } = finishPaths(pending, pickups, writes);

  const blockers = [];
  if (!hasScan) blockers.push('Import a GLB scan to validate the spawn.');
  else if (!hasWalkData) blockers.push('Recalculate walk surfaces to validate the spawn.');
  else if (!hasSpawn) blockers.push('Place a valid spawn or try Auto Spawn / Reset.');
  if (!hasWinCondition) {
    if (locked.size) {
      for (const [goal, pickup] of locked)
        blockers.push(`Required collectible “${pickup.name}” disables “${goal.name}”. Remove the rule or add a way to reactivate the goal.`);
    } else blockers.push('Add an active goal or a Finish game rule. Goals that require every collectible also need a way to activate each one.');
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
    if (winner) {
      const tip = winner.type === 'goal'
        ? 'Move the goal away from the start or require a collectible outside the start area.'
        : 'Move the object away from the start or change its Finish game rule.';
      notes.push({ objectId: winner.id, message: `“${winner.name}” ends the game immediately at spawn. ${tip}` });
    }
  }
  if (walkData?.spawn && walkData.activeRegion) {
    const needsCollectibles = [...pending].some(object => object.type === 'goal' && object.requireAll);
    const required = new Set();
    const activators = new Map();
    for (const object of pending) {
      if (object.type === 'goal' || (object.type === 'collectible' && needsCollectibles) || finishes(object))
        required.add(object);
      for (const { action } of writes.get(object)) {
        if (action.type !== 'activate') continue;
        const target = byId.get(action.targetId);
        if (!target || target.enabled && !(target.requireAll && disabled.has(target.id))) continue;
        if (!activators.has(target)) activators.set(target, []);
        activators.get(target).push(object);
      }
    }
    // Trace only activation chains that lead to required contacts. Set
    // iteration visits newly added prerequisites and stops at cycles.
    const candidates = new Set(required);
    for (const target of candidates)
      for (const source of activators.get(target) ?? []) candidates.add(source);
    const warnings = new Map();
    const budget = { cells: 2048, contacts: 32000 };
    const samples = new Map();
    for (const object of candidates) {
      // Objects can occupy exactly the same zone, including spawn triggers.
      const key = [...object.position, ...object.size].join(',');
      if (!samples.has(key)) samples.set(key, inspectContactSupport(object, walkData, budget));
      const warning = samples.get(key);
      if (warning) warnings.set(object, warning);
    }
    // A working alternative switch or finish route makes a remote switch
    // optional. These samples are advisory and never block an export.
    if (warnings.size && candidates.size > required.size) {
      const supported = reachable(definitions, byId, writes, warnings);
      const remaining = finishPaths(supported, pickups, writes);
      if (!remaining.possible) {
        for (const target of required) {
          if (supported.has(target) && !remaining.locked.has(target)) continue;
          for (const source of activators.get(target) ?? []) required.add(source);
        }
      }
    }
    for (const [object, warning] of warnings) {
      if (required.has(object)) notes.push({ objectId: object.id, message: `“${object.name}”: ${warning}` });
    }
  }
  return { blockers, notes };
}
