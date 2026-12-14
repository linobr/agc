import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GameSession } from '../src/gameplay.js';
import { objectRequest } from '../src/object-prompt.js';
import { placeScenery } from '../src/scenery.js';
import { sceneryNotes } from '../src/scenery-review.js';
import { parseProject, projectVersion } from '../src/project.js';
import { previewPropAction, propAction, propCommand, syncPropActions } from '../src/prop-actions.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

const read = extension => readFileSync(new URL('../public/examples/pine-island.' + extension, import.meta.url));
const prop = {
  kind: 'asset', assetId: 'lighthouse-small-v1', scale: 1, yaw: 0,
  color: null, parts: [], position: [3, 0, 0], id: 'lighthouse-1',
};

function room() {
  const walk = analyzeWalk(scanEntries(floorMesh(20, 20)));
  walk.spawn = new Vector3(0, .04, 0);
  return { walk, definitions: [], scenery: [structuredClone(prop)], route: null };
}

function withAction(state, type) {
  return { ...state, ...previewPropAction(state, prop.id, type) };
}

test('English and German action edits are distinct from scanned surfaces and mixed requests', () => {
  for (const [text, type, name] of [
    ['Make the lighthouse a checkpoint', 'checkpoint', 'lighthouse'],
    ['Use the palm tree as a goal', 'goal', 'palm tree'],
    ['Mach den Turm zum Ziel', 'goal', 'turm'],
    ['Der Leuchtturm soll ein Sprungfeld sein', 'launchpad', 'leuchtturm'],
    ['Turn it into a jump pad', 'launchpad', null],
    ['Turn the stone tower 2 into the finish line', 'goal', 'stone tower 2'],
    ['Make it decorative', 'none', null],
    ['Mach die Palme zur Dekoration', 'none', 'palme'],
  ]) expect(propCommand(text), text).toEqual({ type, name });
  for (const text of ['Make the spinner launch me up', 'Add a jump pad', 'Make the goal',
    'Make the lighthouse and the tree a checkpoint', 'Do not turn it into a jump pad',
    'Make a game with two gems and a goal', 'Add a checkpoint at Star 2', 'Make it bigger'])
    expect(propCommand(text), text).toBeNull();
});

test('an attached launch pad works on foot and the same model can be a checkpoint or a goal', () => {
  const scene = room(), original = structuredClone(scene.scenery);
  const launch = withAction(scene, 'launchpad');
  expect(propAction(scene, prop.id)).toBe('none');
  expect(scene.definitions).toEqual([]);
  expect(propAction(launch, prop.id)).toBe('launchpad');
  expect(launch.definitions[0]).toMatchObject({ surface: true, position: [3, .12, 0] });
  const player = new WalkPlayer(scene.walk, launch.definitions);
  for (let i = 0; i < 220; i++) player.step(1 / 120, player.launchVersion ? 0 : 1);
  expect(player.launchVersion).toBe(1);

  const checkpoint = withAction(launch, 'checkpoint');
  const session = new GameSession(checkpoint.definitions);
  const point = new Vector3(3, .04, 0);
  session.tick(point, 1 / 120, scene.walk, true);
  expect(session.checkpoint).toEqual(point);
  expect(session.won).toBe(false);

  const goal = withAction(checkpoint, 'goal');
  expect(goal.definitions).toHaveLength(1);
  expect(goal.definitions[0]).toMatchObject({ requireAll: true, id: checkpoint.definitions[0].id });
  const finish = new GameSession(goal.definitions);
  finish.tick(point, 1 / 120, scene.walk);
  expect(finish.won).toBe(true);
  expect(withAction(goal, 'none').definitions).toEqual([]);
  expect(scene.scenery).toEqual(original);
});

test('moving, scaling and removing a model update its matching action without mutating previous snapshots', () => {
  const initial = withAction(room(), 'checkpoint');
  const item = { ...prop, position: [-4, 0, -3], scale: 1.5 };
  const moved = { ...initial, ...syncPropActions(initial, { scenery: [item] }) };
  expect(moved.definitions[0].position).toEqual([-4, .8, -3]);
  expect(moved.definitions[0].size[0]).toBeGreaterThan(initial.definitions[0].size[0]);
  expect(propAction(moved, item.id)).toBe('checkpoint');
  expect(sceneryNotes(moved.scenery, moved.definitions, moved.walk)).toEqual([]);
  expect(syncPropActions(moved, { scenery: [] })).toMatchObject({ definitions: [], scenery: [] });
  expect(initial.definitions[0].position).toEqual([3, .8, 0]);
  expect(propAction(initial, prop.id)).toBe('checkpoint');
  const oldSave = { ...initial, definitions: [{ ...initial.definitions[0], position: [4, .8, 0] }] };
  expect(propAction(oldSave, prop.id)).toBe('none');
  expect(syncPropActions(oldSave, { scenery: [] })).toEqual({ scenery: [] });
  expect(() => withAction(oldSave, 'goal')).toThrow(/cannot be linked/);
});

test('a rule target survives a role change and cannot silently disappear with the action or model', () => {
  const linked = withAction(room(), 'checkpoint');
  const role = linked.definitions[0];
  role.enabled = false;
  role.name = 'Beacon';
  linked.definitions.push({
    id: 'trigger-1', name: 'Activate beacon', type: 'trigger', enabled: true,
    position: [-3, 1, 0], size: [1, 2, 1],
    rules: [{ event: 'enter', action: { type: 'activate', targetId: role.id } }],
  });
  const goal = withAction(linked, 'goal');
  expect(goal.summary).toContain('Existing rules');
  expect(goal.definitions[0]).toMatchObject({ id: role.id, enabled: false, name: 'Beacon' });
  expect(goal.definitions[1]).toEqual(linked.definitions[1]);
  const game = new GameSession(goal.definitions);
  game.tick(new Vector3(3, .04, 0));
  expect(game.won).toBe(false);
  game.tick(new Vector3(-3, .04, 0));
  game.tick(new Vector3(3, .04, 0));
  expect(game.won).toBe(true);
  expect(() => withAction(goal, 'none')).toThrow(/gameplay rule/);
  expect(() => syncPropActions(goal, { scenery: [] })).toThrow(/gameplay rule/);
});

test('invalid placement, unsupported actions and overlapping volumes cannot create a partial edit', () => {
  const scene = room();
  expect(() => withAction(scene, 'enemy')).toThrow(/supported/);
  expect(() => withAction({ ...scene, route: [[0,0,0],[4,0,0]] }, 'launchpad')).toThrow(/route/);
  const state = withAction(scene, 'launchpad');
  for (const position of [[0,0,0], [3,8,1], [30,0,0]]) {
    expect(() => syncPropActions(state, { scenery: [{ ...prop, position }] })).toThrow();
    expect(state.scenery[0].position).toEqual([3,0,0]);
    expect(state.definitions[0].position).toEqual([3,.12,0]);
  }
  const obstacle = { ...prop, id: 'other-prop', position: [3.2, 0, 0] };
  expect(() => withAction({ ...scene, scenery: [prop, obstacle] }, 'goal')).toThrow(/other objects/);
  expect(scene.definitions).toEqual([]);
});

test('Pine Island preserves a linked action on reload, validates pickup rules and shows no false overlap', async () => {
  const project = JSON.parse(read('agc'));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(read('glb')).buffer, '');
  const walk = analyzeWalk(scanEntries(scene));
  walk.spawn = new Vector3(...project.walk.spawn);
  const state = { walk, definitions: project.gameplay, route: project.route };
  const groups = objectRequest('Add a lighthouse, a palm tree and a fire pit').plan.groups;
  const scenery = placeScenery(groups, state);
  const current = { ...state, scenery };
  for (const type of ['checkpoint', 'launchpad', 'goal']) {
    const change = previewPropAction(current, scenery[0].id, type);
    expect(change.route).toEqual(type === 'goal' ? null : project.route);
    const game = { ...project, scenery, version: 11, gameplay: change.definitions };
    if (!change.route) delete game.route;
    const saved = parseProject(JSON.stringify(game));
    const reopened = { ...current, scenery: saved.scenery, definitions: saved.gameplay, route: saved.route };
    expect(propAction(reopened, saved.scenery[0].id)).toBe(type);
    expect(sceneryNotes(saved.scenery, saved.gameplay, walk, saved.route)).toEqual([]);
    expect(projectVersion(saved.gameplay, saved.route, null, null, saved.scenery)).toBe(11);
    if (type === 'goal') {
      const session = new GameSession(saved.gameplay);
      const foot = new Vector3(...saved.scenery[0].position);
      session.tick(foot);
      expect(session.won).toBe(false);
      session.tick(new Vector3(...saved.gameplay.find(o => o.type === 'collectible').position));
      session.tick(foot);
      expect(session.won).toBe(true);
    }
  }
});
