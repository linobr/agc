import { test, expect } from '@playwright/test';
import { Vector3 } from 'three';
import { inspectGameReadiness } from '../src/game-readiness.js';
import { GameSession } from '../src/gameplay.js';

const readiness = (...objects) => inspectGameReadiness(objects, { hasScan: true, hasWalkData: true, hasSpawn: true });
const object = (id, x, rules = [], type = 'collectible', enabled = true) => ({
  id, name: id, type, enabled, rules, position: [x, 1, 0], size: [0.5, 0.5, 0.5],
});
const goal = { ...object('Exit', 0, [], 'goal'), requireAll: true };
const write = (targetId, type = 'activate', event = 'collected') => ({ event, action: { type, targetId } });
const finish = event => ({ event, action: { type: 'finishGame' } });
const play = (objects, steps) => {
  const session = new GameSession(objects);
  for (const x of steps) session.tick(new Vector3(x, 0, 0));
  return session;
};

test('activating a goal before unlocking the final pickup cannot restore it afterwards', () => {
  const first = object('Key', 1, [write('Exit'), write('Last')]);
  const last = object('Last', 2, [write('Exit', 'deactivate')], 'collectible', false);
  const blocked = [first, last, goal];
  const attempt = play(blocked, [2, 1, 2, 1, 0]);
  expect(attempt.collected.size).toBe(2);
  expect(attempt.enabled.get('Exit')).toBe(false);
  expect(attempt.won).toBe(false);
  expect(readiness(...blocked).blockers).toEqual([expect.stringMatching(/Last.*disables.*Exit/)]);
  const reverse = [first, { ...last, enabled: true }, goal];
  expect(play(reverse, [2, 1, 0]).won).toBe(true);
  expect(readiness(...reverse).blockers).toEqual([]);
  const fallback = [...blocked, object('Switch', 3, [write('Exit', 'activate', 'enter')], 'trigger')];
  expect(play(fallback, [1, 2, 3, 0]).won).toBe(true);
  expect(readiness(...fallback).blockers).toEqual([]);
});

test('a one-use pickup can be required through a chain, but a second way to activate the chain works', () => {
  const key = object('Key', 1, [write('Exit'), write('Relay')]);
  const relay = object('Relay', 2, [write('Last', 'activate', 'enter')], 'trigger', false);
  const last = object('Last', 3, [write('Exit', 'deactivate')], 'collectible', false);
  const blocked = [key, relay, last, goal];
  expect(play(blocked, [1, 2, 3, 1, 0]).won).toBe(false);
  expect(readiness(...blocked).blockers).toHaveLength(1);
  const bypass = [...blocked, object('Backup', 4, [write('Relay')])];
  expect(play(bypass, [4, 2, 3, 1, 0]).won).toBe(true);
  expect(readiness(...bypass).blockers).toEqual([]);
  const finishRule = [...blocked, object('Finish', 5, [finish('enter')], 'trigger')];
  expect(readiness(...finishRule).blockers).toEqual([]);
});

test('a trigger that disables itself on entry cannot win on exit or reactivate itself on exit', () => {
  const off = write('Zone', 'deactivate', 'enter');
  const zone = object('Zone', 1, [off, write('Zone', 'activate', 'leave'), finish('leave')], 'trigger');
  expect(play([zone], [1, 0, 1, 0]).won).toBe(false);
  expect(readiness(zone).blockers).toHaveLength(1);
  const restored = { ...zone, rules: [off, write('Zone', 'activate', 'enter'), finish('leave')] };
  expect(play([restored], [1, 0]).won).toBe(true);
  expect(readiness(restored).blockers).toEqual([]);
  const switchOn = object('Switch', 1, [write('Zone')]);
  expect(play([zone, switchOn], [1, 0]).won).toBe(true);
  expect(readiness(zone, switchOn).blockers).toEqual([]);
  expect(readiness(zone, { ...switchOn, enabled: false }).blockers).toHaveLength(1);
});

test('self-disabling triggers cannot unlock a dormant loop on leave', () => {
  const zone = object('Zone', 1, [
    write('Zone', 'deactivate', 'enter'), write('Loop', 'activate', 'leave'),
  ], 'trigger');
  const loop = object('Loop', 2, [write('Zone', 'activate', 'enter'), finish('enter')], 'trigger', false);
  expect(readiness(zone, loop).blockers).toHaveLength(1);
  expect(readiness(zone, loop, object('Backup', 1, [write('Zone')])).blockers).toEqual([]);
  const normal = { ...zone, rules: [write('Loop', 'activate', 'leave')] };
  expect(play([normal, loop], [1, 0, 2]).won).toBe(true);
  expect(readiness(normal, loop).blockers).toEqual([]);
});

test('mutually exclusive required pickups block export unless both can be collected or bypassed', () => {
  const red = object('Red', 2, [write('Blue', 'deactivate')]);
  const blue = object('Blue', 5, [write('Red', 'deactivate')]);
  for (const steps of [[2, 5, 0], [5, 2, 0]]) {
    const attempt = play([red, blue, goal], steps);
    expect(attempt.collected.size).toBe(1);
    expect(attempt.won).toBe(false);
  }
  expect(readiness(red, blue, goal).blockers).toEqual([expect.stringMatching(/Red.*Blue.*cannot be collected together/)]);
  const restore = object('Reset', 3, [write('Blue', 'activate', 'enter')], 'trigger');
  expect(readiness(red, blue, goal, { ...restore, enabled: false }).blockers).toHaveLength(1);
  expect(readiness(red, blue, goal, restore).blockers).toEqual([]);
  expect(play([red, blue, goal, restore], [2, 3, 5, 0]).won).toBe(true);
  expect(readiness(red, blue, goal, { ...goal, id: 'Other', requireAll: false }).blockers).toEqual([]);
  expect(readiness(red, blue, goal, object('Finish', 4, [finish('enter')], 'trigger')).blockers).toEqual([]);
  const overlap = { ...blue, position: [3, 1, 0] };
  expect(readiness(red, overlap, goal).blockers).toEqual([]);
  expect(play([red, overlap, goal], [2.5, 0]).won).toBe(true);
});

test('a permanent pickup cycle differs from an achievable collection order', () => {
  const a = object('A', 2, [write('B', 'deactivate')]);
  const b = object('B', 4, [write('C', 'deactivate')]);
  const c = object('C', 6, [write('A', 'deactivate')]);
  expect(readiness(a, b, c, goal).blockers).toHaveLength(1);
  c.rules.push(write('A'));
  expect(readiness(a, b, c, goal).blockers).toEqual([]);
  expect(play([a, b, c, goal], [6, 4, 2, 0]).won).toBe(true);
});
