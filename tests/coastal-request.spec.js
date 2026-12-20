import { expect, test } from '@playwright/test';
import { coastalPreview } from '../src/coastal-request.js';
import { DEFAULT_PRESENTATION } from '../src/scan-cleanup.js';
import { parseProject } from '../src/project.js';
import { requiresWalkBuild } from '../src/build-intent.mjs';
import { islandRequest } from '../src/island-request.js';
import { combinedChatPlan } from '../src/chat-combination.js';
import { objectRequest } from '../src/object-prompt.js';

test('explicit island atmosphere requests reach the local lighting preview in either language', () => {
  for (const [field, value, examples] of [
    ['coastTime', 'sunset', ['Set the island to sunset.', 'Stell die Insel auf Sonnenuntergang', 'Sunset on the island']],
    ['coastTime', 'cycle', ['enable day and night cycle', 'Turn on the day/night cycle', 'Schalte den Tag-Nacht-Zyklus ein']],
    ['coastWeather', 'rain', ['Make it rain', 'Could you make it rain on the island?', 'Könntest du es regnen lassen?']],
    ['coastWeather', 'mist', ['Nebel auf der Insel', 'On the island, turn on sea mist', 'Make the island foggy']],
  ]) for (const text of examples) {
    expect(requiresWalkBuild(text) || islandRequest(text) || combinedChatPlan(text) || objectRequest(text), text).toBeFalsy();
    const edit = coastalPreview(text, DEFAULT_PRESENTATION);
    expect(edit?.presentation, text).toEqual({ ...DEFAULT_PRESENTATION, [field]: value });
    expect(edit.summary).toContain('islands with a bridge in Walk Test, Game Test and exported games');
  }
});

test('weather and time survive project reload independently and omit their defaults after reset', () => {
  const base = Object.freeze({ lighting: 'moonlight', background: 'dark', exposure: .9, coastQuality: 'low' });
  const { presentation: sunset } = coastalPreview('Switch to sunset', base);
  const { presentation } = coastalPreview('Lass es regnen!', Object.freeze(sunset));
  const project = { format: 'agc-project', version: 7, objects: [], gameplay: [], presentation,
    walk: { slope: 40, stepHeight: .2, minArea: .1, spawnMode: 'auto', spawn: null },
    editor: { selectedId: null, tool: 'select', collidersVisible: false, camera: { position: [5,4,7], target: [0,1,0], near: .02, far: 500 } } };
  const saved = parseProject(JSON.stringify(project)).presentation;
  expect(saved).toEqual({ ...base, coastTime: 'sunset', coastWeather: 'rain' });
  for (const text of ['clear skies', 'Set the weather to clear', 'Klarer Himmel']) {
    const clear = coastalPreview(text, saved).presentation;
    expect(clear).toStrictEqual(sunset);
    expect(coastalPreview('Follow lighting', clear).presentation).toStrictEqual(base);
  }
});

test('neutral and original lighting stay disabled and the preview explains how to see the effect', () => {
  for (const lighting of ['neutral', 'original']) {
    const edit = coastalPreview('Make it rain', { ...DEFAULT_PRESENTATION, lighting });
    expect(edit.presentation.lighting).toBe(lighting);
    expect(edit.summary).toContain('Choose Studio or Moonlight');
  }
});

test('questions, negations, ambiguous targets and mixed edits never apply a partial weather command', () => {
  for (const text of [
    'Is it raining?', 'Sunset?', 'Nebel auf der Insel?', 'How do I enable day and night cycle?',
    'Don’t make it rain', 'No fog', 'Bitte kein Regen', 'Lass es nicht regnen', 'rain or mist',
    'Set the island to sunset and add a guard', 'Make it rain. Build a bridge.', 'Regen und einen Baum',
    'Make it rain on the bridge', 'Clear', 'Turn on a rain machine', 'Add a fog monster', 'Night', 'Daylight',
    'Make it\nrain', ' '.repeat(400) + 'rain',
  ]) expect(coastalPreview(text, DEFAULT_PRESENTATION), text).toBeUndefined();
});

test('coastal fork · clearing the weather and retaining wet boards are separate choices',async()=>{
  const {parseBrief,parseRevision}=await import('../src/game-brief.js');
  const {buildWorld,bridgeRevision}=await import('../src/brief-world.js');
  const plan=parseBrief('Coastal trail in the rain. Safe wooden bridge and a harder side path. Reach one checkpoint before the finish.');
  expect(plan.weather).toBe('rain');
  expect(plan.fork).toBeDefined();
  const {project}=await buildWorld(plan);
  const copy=structuredClone(project);
  const edit=text=>bridgeRevision(project,parseRevision(text));
  const de=edit('Beende den Regen, die Bretter sollen nass bleiben.');
  const en=edit('Turn off the rain. Leave the deck damp.');
  expect(de).toEqual(en);
  expect(de.presentation).toEqual({...DEFAULT_PRESENTATION,coastBoards:'wet'});
  expect(de.summary).toContain('Wet wooden planks');
  expect(edit('Stop the rain').summary).toContain('Dry planks');
  expect(coastalPreview('Clear skies',de.presentation).presentation).toEqual(DEFAULT_PRESENTATION);
  expect(project).toEqual(copy);
  expect(()=>parseProject(JSON.stringify({...project,presentation:{...de.presentation,coastBoards:'unknown'}}))).toThrow(/atmosphere/);
});
