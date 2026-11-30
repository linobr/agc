// Treat rules as possible, even if a wall or another action may prevent them
// from firing. This can prove a game has no configured way to finish, but
// cannot prove that a player can actually reach its gameplay objects.
export function inspectGameReadiness(definitions, { hasScan, hasWalkData, hasSpawn }) {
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

  const notes = [];
  if (inactiveCollectibles.length === 1) {
    notes.push(`Enable “${inactiveCollectibles[0].name}” or add an activation rule from an active object.`);
  } else if (inactiveCollectibles.length > 1) {
    notes.push(`Enable the ${inactiveCollectibles.length} collectibles without an activation route or add activation rules for them.`);
  }
  return { blockers, notes };
}
