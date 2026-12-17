import { createStarterGame } from './starter-game.js';
import { createEnemy, findEnemyPosition } from './enemies.js';
import { COLLECTIBLE_SHAPES, validateGameplay } from './gameplay.js';
import { createCheckpoint } from './challenges.js';
import { inspectGameReadiness } from './game-readiness.js';
import { validMission, missionHelp, speeds } from './prompt-plan.mjs';

// Presets are complete offline designs. Match whole briefs, so adding "without
// enemies" cannot quietly turn into a different mission. Timers are editable.
export const missions = [
  {
    name: 'Treasure relay',
    text: 'Collect a coin, a star and a treasure chest, then return in 45 seconds. Add a checkpoint.',
    plan: { items: ['coin', 'star', 'chest'], enemies: [], seconds: 45, checkpoint: true, lighting: 'day' },
  },
  {
    name: 'Moonlight escape',
    text: 'At night, collect a star and a chest. The star wakes a slow chaser. Escape in 60 seconds.',
    plan: { items: ['star', 'chest'], enemies: [
      { behavior: 'chase', pace: 'slow', trigger: 'activate', pickup: 1 },
    ], seconds: 60, checkpoint: false, lighting: 'night' },
  },
  {
    name: 'Guard switch',
    text: 'Use a star to disable the guard, collect the gem and return past a slow patrol. Add a checkpoint.',
    plan: { items: ['star', 'gem'], enemies: [
      { behavior: 'guard', pace: 'normal', trigger: 'deactivate', pickup: 1 },
      { behavior: 'patrol', pace: 'slow', trigger: 'always', pickup: 0 },
    ], seconds: 0, checkpoint: true, lighting: 'keep' },
  },
];

function normalize(text) {
  return text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]$/, '');
}

export function localMission(text) {
  const input = normalize(text);
  for (const { name, text, plan } of missions) {
    if (input === normalize(name) || input === normalize(text)) return plan;
    if (!plan.seconds) continue;
    const match = input.match(/\b(\d+) seconds?\b/);
    if (match && input.replace(match[0], plan.seconds + ' seconds') === normalize(text)) {
      const result = { ...plan, seconds: Number(match[1]) };
      if (!result.seconds || !validMission(result)) throw new Error('Choose a timer between 10 and 600 whole seconds.');
      return result;
    }
  }
  return null;
}

const roleNames = { chase: 'Chaser', patrol: 'Patrol', guard: 'Guard' };
const rule = action => ({ event: 'collected', action });

// A mission compiles to ordinary editor objects. It can be inspected, edited,
// replayed and exported with the same rule engine as a hand-authored game.
export function designMission(plan, state) {
  if (!validMission(plan)) throw new Error(missionHelp);
  const { walk } = state;
  const game = createStarterGame(walk, plan.items.length, null, state.scenery);
  if (!game) throw new Error('No verified round trip for that many items. Try fewer pickups or move the start.');
  const { definitions, route } = game;
  const pickups = definitions.filter(o => o.type === 'collectible');
  for (const [i, pickup] of pickups.entries()) {
    const shape = plan.items[i];
    if (shape !== 'gem') pickup.shape = shape;
    const name = COLLECTIBLE_SHAPES[shape] || 'Gold gem';
    pickup.name = plan.items.indexOf(shape) === plan.items.lastIndexOf(shape) ? name :
      name + ' ' + plan.items.slice(0, i + 1).filter(item => item === shape).length;
    pickup.rules.push(rule({ type: 'completeObjective', objective: pickup.name }));
  }
  if (plan.checkpoint) definitions.push(createCheckpoint({ walk, definitions, route, scenery: state.scenery }).object);
  const notices = pickups.map(() => []);
  const replace = state.definitions.length > 0;
  const summary = [replace ? 'Replace the current game and its rules.' : 'Create a mission.',
    pickups.map(p => p.name).join(' → ') + ' → Return goal.',
    plan.seconds ? plan.seconds + ' seconds.' : 'No timer.'];
  if (plan.checkpoint) summary.push('Checkpoint on the route.');
  for (const [index, e] of plan.enemies.entries()) {
    const position = findEnemyPosition(walk, definitions, route, state.scenery, e.behavior);
    if (!position) throw new Error('No clear position for every enemy. Try fewer enemies or move the start.');
    const enemy = createEnemy(position, e.behavior, speeds[e.pace], e.behavior === 'chase' ? 5 : 1.5);
    enemy.name = roleNames[e.behavior] + ' ' + (index + 1);
    definitions.push(enemy);
    const desc = enemy.name + (e.behavior === 'guard' ? '' : ' (' + e.pace + ')');
    if (e.trigger === 'always') {
      summary.push(desc + ' from the start.');
      continue;
    }
    enemy.enabled = e.trigger === 'deactivate';
    const pickup = pickups[e.pickup - 1];
    pickup.rules.push(rule({ type: e.trigger, targetId: enemy.id }));
    const effect = enemy.enabled ? 'disabled' : 'activated';
    notices[e.pickup - 1].push(enemy.name + ' ' + effect + '.');
    summary.push(desc + ' ' + effect + ' by ' + pickup.name + '.');
  }
  for (const [i, pickup] of pickups.entries()) {
    const notice = notices[i].join(' ') || pickup.name + ' collected.';
    pickup.rules.push(rule({ type: 'showMessage', text: notice }));
  }
  validateGameplay(definitions);
  const { blockers } = inspectGameReadiness(definitions, {
    hasScan: true, hasWalkData: true, hasSpawn: true, walkData: walk, timeLimit: plan.seconds,
  });
  if (blockers.length) throw new Error(blockers[0]);
  const presentation = { ...state.presentation };
  if (plan.lighting !== 'keep') {
    delete presentation.coastTime;
    const night = plan.lighting === 'night';
    presentation.lighting = night ? 'moonlight' : 'studio';
    presentation.background = night ? 'dark' : 'light';
    summary.push(night ? 'Moonlight.' : 'Daylight.');
  }
  return { definitions, route, timeLimit: plan.seconds, presentation, replace, summary: summary.join(' ') };
}
