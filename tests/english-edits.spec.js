import { test, expect } from '@playwright/test';
import { commandPlan, localEditPlan, proposeGame } from '../src/game-prompt.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function scene() {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  const text = 'Create a game with a star, a guard, a slow patrol and a chaser';
  return { walk, ...proposeGame(commandPlan(text), { walk, definitions: [] }, text) };
}

function edit(state, text) {
  const plan = commandPlan(text);
  expect(localEditPlan(text, state), text).toEqual(plan);
  const result = proposeGame(plan, state, text);
  expect(result.replace).toBe(false);
  expect(result.route).toEqual(state.route);
  return { walk: state.walk, ...result };
}

test('English role changes preserve speed, rule targets, positions and the rest of the game', () => {
  const state = scene();
  const [guard, patrol] = state.definitions.slice(-3);
  state.definitions[0].rules.push({ event: 'collected', action: { type: 'deactivate', targetId: guard.id } });
  const before = structuredClone(state.definitions);
  for (const text of ['Make the second enemy chase the player', 'Change Enemy #2 to chase mode',
    'Have the first patrol follow me', 'Make the second enemy a chaser']) {
    expect(edit(state, text).definitions).toEqual(before.map(o =>
      o.id === patrol.id ? { ...o, behavior: 'chase', radius: 5 } : o));
  }
  const converted = edit(state, 'Turn the first guard into a chaser');
  expect(converted.definitions).toEqual(before.map(o =>
    o.id === guard.id ? { ...o, behavior: 'chase', radius: 5 } : o));
  expect(() => edit(converted, 'Get rid of the first chaser')).toThrow(/rule targets/);
  expect(state.definitions).toEqual(before);
});

test('English speed and role commands use exact numbered labels after a deletion', () => {
  const state = edit(scene(), 'Get rid of the first guard');
  const [patrol, chaser] = state.definitions.slice(-2);
  const changed = edit(state, 'Change Enemy #2 to a chaser');
  expect(changed.definitions.at(-2)).toEqual({ ...patrol, behavior: 'chase', radius: 5 });
  expect(changed.definitions.at(-1)).toEqual(chaser);
  expect(edit(changed, 'Change Enemy #2 to a patrol').definitions).toEqual(state.definitions);
  expect(edit(state, 'Set the behaviour of the second enemy to patrol').definitions.at(-1))
    .toMatchObject({ id: chaser.id, behavior: 'patrol' });
  for (const text of ['Speed up the first chaser', 'Speed the first chaser up', 'Increase the speed of Enemy #3']) {
    const fast = edit(state, text);
    expect(fast.definitions.at(-1)).toEqual({ ...chaser, speed: 2.4 });
    expect(fast.definitions.at(-2)).toEqual(patrol);
    expect(edit(fast, 'Slow the second enemy down').definitions.at(-1)).toEqual({ ...chaser, speed: 0.65 });
  }
});

test('English group edits can change behavior without dropping collectibles or the goal', () => {
  const state = scene();
  const original = state.definitions.slice(0, -3);
  const chase = edit(state, 'Have all enemies follow me');
  expect(chase.definitions.slice(-3).map(o => o.behavior)).toEqual(['chase', 'chase', 'chase']);
  expect(chase.definitions.slice(-3).map(o => o.speed)).toEqual([1.2, 0.65, 1.2]);
  const guards = edit(chase, 'Make all enemies stand still');
  expect(guards.definitions.slice(-3).map(o => o.behavior)).toEqual(['guard', 'guard', 'guard']);
  expect(edit(guards, 'Get rid of all enemies').definitions).toEqual(original);
});

test('English edit phrasing cannot hide negation, invent a target or apply part of a compound command', () => {
  const state = scene(), before = structuredClone(state.definitions);
  for (const text of [
    "Don't get rid of all enemies", 'Get rid of one enemy', 'Get rid of all enemies except the first guard',
    'Turn the first guard into a chaser and remove a gem', 'Change Enemy #2 to a patrol or a chaser',
    'Have all enemies move to a guard', 'Have all enemies follow the guard', 'Make the first chaser guard me',
    'Have all enemies follow me unless I collect the coin', 'Turn the speed of all enemies into patrol',
    'Get rid of the guard next to the bridge', 'Speed the second enemy up and add a coin',
  ]) {
    expect(() => localEditPlan(text, state), text).toThrow();
    expect(() => proposeGame(commandPlan('Remove all enemies'), state, text), text).toThrow();
  }
  expect(() => edit(state, 'Get rid of Enemy #4')).toThrow(/No matching/);
  expect(() => edit(edit(state, 'Have all enemies follow me'), 'Get rid of the chaser')).toThrow(/Several matches/);
  expect(state.definitions).toEqual(before);
});
