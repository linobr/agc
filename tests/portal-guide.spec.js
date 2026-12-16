import { test, expect } from '@playwright/test';
import { Vector3 } from 'three';
import { bridgeGuide } from '../src/bridge-guide.js';
import { portalBuild } from '../src/portal-build.js';
import { portalRoute, walkDestination } from '../src/portal-guide.js';
import { gameGuidance } from '../src/route-guidance.js';
import { createPortalGame, createStarterGame, verifiedPortalGame } from '../src/starter-game.js';
import { inspectGameReadiness } from '../src/game-readiness.js';
import { GameSession } from '../src/gameplay.js';
import { WalkPlayer, analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

function course(direction = 'back') {
  const entries = scanEntries(floorMesh(6, 6));
  const walk = analyzeWalk(entries);
  walk.spawn = new Vector3(0, .04, 0);
  const { checkedWalk, waypoints } = portalBuild({ kind: 'island', direction, large: true },
    { entries, walk, walkSettings: { spawnMode: 'manual' } });
  checkedWalk.bridgePath = waypoints;
  return checkedWalk;
}

test('new portal quests keep the pickup, return and victory physically connected on all sides', () => {
  for (const side of ['left', 'back', 'right', 'front']) {
    const walk = course(side);
    const { definitions } = createPortalGame(walk);
    const options = { hasScan: true, hasWalkData: true, hasSpawn: true, walkData: walk };
    expect(inspectGameReadiness(definitions, options)).toEqual({ blockers: [], notes: [] });
    const link = portalRoute(walk);
    expect(verifiedPortalGame(walk, definitions)).toBe(true);
    expect(createPortalGame(walk, [{ kind: 'tree', scale: 1, position: link.end.toArray() }])).toBeNull();
    // Stale placement must regain the warning, even after a successful check.
    definitions[0].position[1] += 4;
    expect(verifiedPortalGame(walk, definitions)).toBe(false);
    expect(inspectGameReadiness(definitions, options).notes[0].objectId).toEqual(definitions[0].id);
  }
});

test('walk and game cues respect camera direction and do not restart a room quest outside', () => {
  const walk = course();
  const link = portalRoute(walk);
  const { definitions } = createPortalGame(walk);
  const session = new GameSession(definitions);
  const hint = (point, yaw) => gameGuidance(null, session, point, yaw, link).text;
  expect(hint(link.home, 0)).toContain('S ↓');
  expect(hint(link.home, Math.PI)).toContain('W ↑');
  expect(hint(link.outside, 0)).toContain('collect the gold gem');
  session.tick(link.end);
  expect(hint(link.end, 0)).toContain('W ↑ to reach the return portal');
  expect(gameGuidance([[0,0,0],[0,0,-3],[0,0,0]], session, link.end, 0, link).text).toContain('return portal');
  const target = position => walkDestination(link, { position })[0];
  expect(target(link.home)).toBe(link.inside);
  expect(target(link.outside)).toBe(link.end);
  expect(target(link.end)).toBe(link.outside);
  expect(target(link.inside)).toBe(link.home);
  expect(target(link.home)).toBe(link.inside);
});

test('the guide accepts reordered pads and refuses moved pads, wrong crossings and restarts', () => {
  const walk = course();
  walk.portals[0].reverse();
  const link = portalRoute(walk);
  expect(link.inside.toArray()).toEqual(walk.bridgePath[1]);
  const player = new WalkPlayer(walk);
  const next = bridgeGuide(walk.bridgePath, false, link);
  next(player);
  player.respawn();
  expect(() => next(player)).toThrow(/blocked/);
  const again = bridgeGuide(walk.bridgePath, false, link);
  again(player);
  player.lastPortal = link.inside;
  player.portalVersion++;
  expect(() => again(player)).toThrow(/blocked/);
  walk.portals[0][0].x += .5;
  expect(portalRoute(walk)).toBeNull();
  expect(createPortalGame(walk)).toBeNull();
});

test('a break in the deck blocks the portal quest but keeps the original room game available', () => {
  const walk = course();
  const mission = createPortalGame(walk);
  expect(mission).not.toBeNull();
  const { outside } = portalRoute(walk);
  const broken = { ...walk, nearby: point => {
    const distance = point.z - outside.z;
    return distance > 3 && distance < 7 ? [] : walk.nearby(point);
  } };
  expect(verifiedPortalGame(broken, mission.definitions)).toBe(false);
  expect(createPortalGame(broken)).toBeNull();
  expect(createStarterGame(broken)?.definitions).toHaveLength(2);
});

test('walking close to the outer blue ring triggers exactly one crossing', () => {
  const walk = course();
  const player = new WalkPlayer(walk);
  player.position.x += .5;
  for (let i = 0; i < 180 && !player.portalVersion; i++) player.step(1 / 120, 0, 1);
  expect(player.portalVersion).toBe(1);
  for (let i = 0; i < 15; i++) player.step(1 / 120, 0, 1);
  expect(player.portalVersion).toBe(1);
});
