import { Vector3 } from 'three';
import { GameSession } from './gameplay.js';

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

function inspectContactSupport(object, walk) {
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
      const { valid, regionId } = walk.validateSpawn(new Vector3(probeX, foot, probeZ));
      if (!valid) continue;
      if (regionId === walk.activeRegion.id) return null;
      otherRegion = true;
    }
  }
  return otherRegion
    ? 'Only sampled standing positions on a different surface region from the spawn. Test the connection in Game Test.'
    : 'No standing position confirmed within contact range. Check height, floor support and clearance.';
}

// Treat rules as possible, even if a wall or another action may prevent them
// from firing. This can prove a game has no configured way to finish, but
// cannot prove that a player can actually reach its gameplay objects.
export function inspectGameReadiness(definitions, { hasScan, hasWalkData, hasSpawn, walkData }) {
  const byId = new Map(definitions.map(object => [object.id, object]));
  const pending = definitions.filter(object => object.enabled);
  const canActivate = new Set(pending.map(object => object.id));
  for (const object of pending) {
    for (const { action } of object.rules) {
      if (action.type !== 'activate' || canActivate.has(action.targetId)) continue;
      const target = byId.get(action.targetId);
      if (!target) continue;
      canActivate.add(target.id);
      pending.push(target);
    }
  }

  const inactiveCollectibles = definitions.filter(object => object.type === 'collectible' && !canActivate.has(object.id));
  const hasWinCondition = pending.some(object =>
    (object.type === 'goal' && (!object.requireAll || !inactiveCollectibles.length)) ||
    object.rules.some(rule => rule.action.type === 'finishGame')
  );

  const blockers = [];
  if (!hasScan) blockers.push('Import a GLB scan to validate the spawn.');
  else if (!hasWalkData) blockers.push('Recalculate walk surfaces to validate the spawn.');
  else if (!hasSpawn) blockers.push('Place a valid spawn or try Auto Spawn / Reset.');
  if (!hasWinCondition) blockers.push('Add an active goal or a Finish game rule. Goals that require every collectible also need a way to activate each one.');

  const notes = inactiveCollectibles.map(object => ({
    objectId: object.id,
    message: `Enable “${object.name}” or add an activation rule from an active object.`,
  }));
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
    const needsCollectibles = pending.some(object => object.type === 'goal' && object.requireAll);
    for (const object of pending) {
      const needsContact = object.type === 'goal' || (object.type === 'collectible' && needsCollectibles) ||
        object.rules.some(rule => rule.action.type === 'finishGame');
      if (!needsContact) continue;
      const warning = inspectContactSupport(object, walkData);
      if (warning) notes.push({ objectId: object.id, message: `“${object.name}”: ${warning}` });
    }
  }
  return { blockers, notes };
}
