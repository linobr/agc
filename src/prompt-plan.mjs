export const speeds = { slow: 0.65, normal: 1.2, fast: 2.4 };
export const behaviors = { guard: 'stand guard', patrol: 'patrol', chase: 'chase you' };
export const unsupported = 'Try “3 gems and a guard”, “Add a patrol”, “Make all enemies chase me” or “Remove all enemies”.';

export function checkPlan(plan) {
  const allowed = (options, value) => typeof value === 'string' &&
    (Object.hasOwn(options, value) || plan.action === 'tune' && value === 'keep');
  if (!plan || !['create','add','tune','remove'].includes(plan.action) ||
      Object.keys(plan).length !== 5 || !allowed(behaviors, plan.behavior) || !allowed(speeds, plan.pace) ||
      plan.behavior === 'keep' && plan.pace === 'keep')
    throw new Error(unsupported);
  const { action, gems, enemies } = plan;
  if (!Number.isInteger(gems) || gems < 0 || gems > 5 || !Number.isInteger(enemies) || enemies < 0 || enemies > 4)
    throw new Error('Use 1–5 gems and up to 4 enemies per request.');
  if ((action === 'create') !== (gems > 0) || (action === 'add' && !enemies) ||
      (action === 'remove' || action === 'tune') && enemies) throw new Error(unsupported);
  return plan;
}

export const validKey = key => typeof key === 'string' && /^sk-(?!admin-)[a-zA-Z0-9_-]{20,509}$/.test(key);
// A word ending in "sk" (e.g. desk-photogrammetry-2026.glb) isn't a key.
// Still catch explicit project/service key prefixes pasted against other text.
export const containsKey = text => /(?:^|[^\p{L}\p{N}]|(?=sk-(?:proj|svcacct|admin)-))sk-[a-zA-Z0-9_-]{16,}/u.test(text);

export const missionItems = ['gem', 'star', 'coin', 'chest'];
export const missionTriggers = ['always', 'activate', 'deactivate'];
export const missionLighting = ['keep', 'day', 'night'];
export const missionHelp = 'Design a collection mission with 1–5 items, up to 4 enemies, a checkpoint, lighting and an optional 10–600 second timer.';

// A designer may choose only known game pieces. Locations, identities, action
// targets and the text shown inside the game are always produced locally.
function hasFields(value, fields) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

export function validMission(plan) {
  if (!hasFields(plan, ['items', 'enemies', 'checkpoint', 'seconds', 'lighting'])) return false;
  const { items, enemies, checkpoint, seconds, lighting } = plan;
  if (!Array.isArray(items) || !items.length || items.length > 5 || !Array.from(items).every(i => missionItems.includes(i)) ||
      !Array.isArray(enemies) || enemies.length > 4 || typeof checkpoint !== 'boolean' ||
      !Number.isInteger(seconds) || (seconds !== 0 && (seconds < 10 || seconds > 600)) ||
      !missionLighting.includes(lighting)) return false;
  return Array.from(enemies).every(e => hasFields(e, ['behavior', 'pace', 'trigger', 'pickup']) &&
    typeof e.behavior === 'string' && Object.hasOwn(behaviors, e.behavior) &&
    typeof e.pace === 'string' && Object.hasOwn(speeds, e.pace) &&
    missionTriggers.includes(e.trigger) && Number.isInteger(e.pickup) &&
    (e.trigger === 'always' ? e.pickup === 0 : e.pickup >= 1 && e.pickup <= items.length));
}
