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
