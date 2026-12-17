import { assetById } from './asset-catalog.mjs';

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

// Shared by the local service, the editor and its confirmation window.
// The review countdown and the optional five-click grant are independent.
export const keyIdleMs = 8 * 60 * 60 * 1000;

export const validKey = key => typeof key === 'string' && /^sk-(?!admin-)[a-zA-Z0-9_-]{20,509}$/.test(key);
// A word ending in "sk" (e.g. desk-photogrammetry-2026.glb) isn't a key.
// Still catch explicit project/service key prefixes pasted against other text.
export const containsKey = text => /(?:^|[^\p{L}\p{N}]|(?=sk-(?:proj|svcacct|admin)-))sk-[a-zA-Z0-9_-]{16,}/u.test(text);

// Only explicitly composed chat context gets the extra space. Each
// individual message, including a standalone OpenAI request, still has 400.
export const chatContextLimit = 2400;
export const previousLabel = 'Previous request: ', currentLabel = '\nCurrent request: ';
export const summaryLabel = 'Game summary: ';
export function validPrompt(text, chat = false) {
  if (typeof text !== 'string' || text.length > chatContextLimit * 2 ||
      !text.trim() || !text.isWellFormed() || containsKey(text)) return false;
  const size = [...text].length;
  if (size <= 400) return true;
  if (chat !== true || size > chatContextLimit) return false;
  if (text.startsWith(summaryLabel)) {
    const end = text.indexOf('\n');
    if (end <= summaryLabel.length || end > 400 || !text.slice(summaryLabel.length, end).trim()) return false;
    if (text.startsWith(currentLabel, end)) {
      const prompt = text.slice(end + currentLabel.length);
      return !!prompt.trim() && [...prompt].length <= 400;
    }
    text = text.slice(end + 1);
  }
  if (!text.startsWith(previousLabel)) return false;
  const split = text.lastIndexOf(currentLabel);
  if (split <= previousLabel.length) return false;
  const turns = text.slice(previousLabel.length, split).split(/\n(?:Assistant|Reply): /);
  turns.push(text.slice(split + currentLabel.length));
  return turns.every(part => part.trim() && [...part].length <= 400);
}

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

export const sceneryKinds = ['tree', 'rock', 'bush', 'flower', 'bench', 'table', 'chair', 'lamp',
  'crate', 'barrel', 'fence', 'sign', 'tent', 'house', 'car', 'mushroom', 'custom'];
export const sceneryShapes = ['box', 'sphere', 'cylinder', 'cone'];
export const sceneryPlacements = ['auto', 'spawn', 'goal', 'bridge', 'left', 'right'];
export const sceneryColors = {
  red: '#ff0000', blue: '#0000ff', green: '#008000', yellow: '#ffff00', orange: '#ffa500',
  purple: '#800080', pink: '#ffc0cb', black: '#000000', white: '#ffffff', brown: '#a52a2a',
  gray: '#808080', cyan: '#00ffff', gold: '#ffd700', silver: '#c0c0c0',
};
export const sceneryHelp = 'Ask for up to 8 scenery objects, such as “Add two trees near the bridge” or “Build a small lighthouse”. Try a simpler design for custom objects.';

const hexColor = value => typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value);
const boundedArray = (values, max) => Array.isArray(values) && values.length <= max &&
  Object.keys(values).length === values.length;
const groupFields = ['kind', 'count', 'scale', 'color', 'placement', 'parts'];
const catalogFields = [...groupFields, 'assetId'];

// Designs are inert, local geometry. Treat the model response, persisted
// projects and messages from a different window as untrusted input.
export function validSceneryPlan(plan) {
  if (!hasFields(plan, ['groups']) || !boundedArray(plan.groups, 8) || !plan.groups.length) return false;
  let total = 0, partCount = 0;
  for (const group of plan.groups) {
    const catalog = group?.kind === 'asset';
    if (!hasFields(group, catalog ? catalogFields : groupFields)) return false;
    const { kind, count, scale, color, placement, parts } = group;
    if (catalog ? typeof group.assetId !== 'string' || !assetById(group.assetId) : !sceneryKinds.includes(kind))
      return false;
    if (!Number.isInteger(count) || count < 1 ||
        !Number.isFinite(scale) || scale < .5 || scale > 2 || (color !== null && !hexColor(color)) ||
        !sceneryPlacements.includes(placement) || !boundedArray(parts, 16)) return false;
    total += count;
    partCount += parts.length;
    if (total > 8 || partCount > 32 || (kind === 'custom') !== (parts.length > 0)) return false;
    let floor = Infinity;
    for (const part of parts) {
      if (!hasFields(part, ['shape', 'color', 'x', 'y', 'z', 'width', 'height', 'depth'])) return false;
      const { shape, color, x, y, z, width, height, depth } = part;
      if (!sceneryShapes.includes(shape) || !hexColor(color) ||
          ![x, y, z, width, height, depth].every(Number.isFinite) ||
          width <= 0 || height <= 0 || depth <= 0 ||
          Math.abs(x) + width / 2 > 2 || Math.abs(z) + depth / 2 > 2 ||
          y < 0 || y + height / 2 > 4) return false;
      floor = Math.min(floor, y - height / 2);
    }
    // Allow a centimetre of rounding at the base, never a floating group.
    if (kind === 'custom' && Math.abs(floor) > .01 + 1e-9) return false;
  }
  return true;
}

export const chatHelp = 'AGC couldn’t use this reply. Nothing changed. Try naming the object and the change you want.';

// The model can translate free text into these short editor requests. Use
// the same grammar for structured output and for untrusted replies. The
// editor still has to interpret and check each request against the scene.
const pickup = '(?:(?:a|1) (?:gem|coin|star|chest)|[2-5] (?:gems|coins|stars|chests))';
const enemy = '(?:(?:a|1) (?:guard|(?:(?:slow|fast) )?(?:patrol|chaser))|' +
  '[2-4] (?:guards|(?:(?:slow|fast) )?(?:patrols|chasers)))';
// Request a purpose and a side only. The editor owns dimensions, supports
// and collision checks. A crossing must use two existing banks.
const walkBuild = 'Build walkable (island|platform|bridge|pier|crossing) (auto|left|right|front|back)';
const walkCommand = new RegExp('^' + walkBuild + '$');
export const chatCommandPattern = '^(?:' + [
  walkBuild,
  'Make the (?:floor|spinner) launch me up', 'Add a jump pad',
  'Make it (?:bigger|smaller|taller|' + Object.keys(sceneryColors).join('|') + ')', 'Turn it',
  'Night', 'Daylight', 'Add a checkpoint', 'Time trial (?:[1-9][0-9]|[1-5][0-9]{2}|600) seconds',
  'Add ' + pickup, 'Add ' + enemy, 'Create a game with ' + pickup + '(?: and ' + enemy + ')?',
  'Make all enemies (?:faster|slower|chase me|patrol|stand still)',
].join('|') + ')$';
const chatCommand = new RegExp(chatCommandPattern);

function validReply(text) {
  if (typeof text !== 'string' || !text.trim() || [...text].length > 400 || !text.isWellFormed()) return false;
  const plain = text.normalize('NFKC').toLowerCase();
  return !containsKey(plain) && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>`]/u.test(plain) &&
    !/(?:\/\/|\b(?:https?|javascript|vbscript|data|file|mailto):|\bwww\.|\]\s*\(|\bon\w+\s*=)/.test(plain) &&
    !/(?:[\p{L}\d-]+\.)+\p{L}{2,}(?![\p{L}\d])|\b(?:\d{1,3}\.){3}\d{1,3}\b/u.test(plain);
}

export function validChatPlan(plan) {
  if (!hasFields(plan, ['reply', 'groups', 'commands'])) return false;
  const { reply, groups, commands } = plan;
  return validReply(reply) && boundedArray(groups, 8) && (!groups.length || validSceneryPlan({ groups })) &&
    boundedArray(commands, 4) && Array.from(commands).every(command =>
      typeof command === 'string' && command.length <= 100 && chatCommand.test(command)) &&
    commands.filter(command => walkCommand.test(command)).length <= 1;
}

export function buildFromChat(plan) {
  if (!validChatPlan(plan)) return null;
  const match = walkCommand.exec(plan.commands.find(command => walkCommand.test(command)));
  if (!match) return null;
  const [, kind, direction] = match;
  return kind === 'crossing' ? { kind: 'bridge', direction, existing: true } : { kind, direction };
}
