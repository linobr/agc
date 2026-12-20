import { test, expect } from '@playwright/test';
import { matchBuild } from '../src/build-combination.js';
import { LIBRARY } from '../src/asset-catalog.mjs';
import { queryLibrary } from '../src/library-query.js';

const crossing = 'Add an island connected with a bridge';
const island = { kind: 'island', direction: 'auto' };

test('a decoration can precede or follow a complete crossing in either language', () => {
  const tree = queryLibrary('Add a tree', LIBRARY);
  for (const text of [
    crossing + '. AND also a tree', crossing + ', and plant a tree there', crossing + ' and put a tree on it',
    'Build a bridge to another island, then place a tree on the new island.',
    'Plant a tree and add a floating island. Connect it to Pine Island with a bridge.',
    'Place a tree on a new island connected by a bridge',
    'Füge eine Insel mit einer Brücke hinzu und platziere einen Baum darauf.',
    'Füge eine Insel mit einer Brücke und einen Baum hinzu.',
    'Füge einen Baum hinzu und baue eine Insel mit einer Brücke.',
  ]) {
    expect(matchBuild(text, 'Pine Island'), text).toMatchObject({ intent: island, models: tree });
  }
  expect(matchBuild(crossing + ' and an apple').models).toEqual(queryLibrary('Add an apple', LIBRARY));
});

test('a second world keeps its full size when scenery or lighting is requested', () => {
  for (const text of ['Add a big island with a bridge and a tree', 'Build a second world and plant a tree on it',
    'Füge eine grosse Insel mit einer Brücke und einen Baum hinzu']) {
    expect(matchBuild(text), text).toMatchObject({
      intent: { ...island, large: true }, models: queryLibrary('Add a tree', LIBRARY),
    });
  }
  expect(matchBuild('Make it night and add a large island to the right')).toMatchObject({
    intent: { kind: 'island', direction: 'right', large: true }, commands: ['Night'],
  });
  expect(matchBuild('Add an island and a bridge')).toBeNull();
  expect(matchBuild('Make the island bigger and delete a house')).toBeNull();
});

test('directions, catalogs, counts and modifiers survive composition', () => {
  const models = queryLibrary('Add two small blue trees and a lighthouse', LIBRARY);
  const request = matchBuild('Build a walkable platform on the right. Add two small blue trees and a lighthouse on it.');
  expect(request).toMatchObject({ intent: { kind: 'platform', direction: 'right' }, models });
  expect(matchBuild('Baue eine Insel mit einer Brücke und setze zwei Bäume und einen Leuchtturm auf die neue Insel.').models)
    .toEqual(queryLibrary('Füge zwei Bäume und einen Leuchtturm hinzu', LIBRARY));
  const hits = matchBuild(crossing + ' and a car, a tree and a moon puppy');
  expect(hits.intent).toEqual(island);
  expect(hits.models).toEqual(queryLibrary('Add a car, a tree and a moon puppy', LIBRARY));
  expect(hits.models.missing).toEqual(['moon puppy']);
  expect(matchBuild(crossing + ' and an ambulance').models).toEqual({ groups: [], missing: ['ambulance'] });
});

test('scenery can sit between the new destination and its connection to the scan', () => {
  const models = queryLibrary('Add a lighthouse and two palm trees', LIBRARY);
  for (const text of [
    'Create a second island with a lighthouse and two palm trees, then connect it back to my map with a bridge.',
    'Add an island. Put a lighthouse and two palm trees on it, then link it to my scan with a footbridge.',
    'Build a bridge from my current scan to another island. On the new island, place a lighthouse and two palm trees.',
    'Bau eine Brücke von meiner Karte zu einer neuen Insel. Platziere dort einen Leuchtturm und zwei Palmen.',
    'Könntest du eine zweite Insel mit einem Leuchtturm und zwei Palmen hinzufügen und sie mit einer Brücke verbinden?',
  ]) expect(matchBuild(text), text).toMatchObject({ intent: island, commands: [], models });

  expect(matchBuild('Create a large island on the left with two trees, then link it back to my scan using a footbridge and turn on night mode.'))
    .toMatchObject({ intent: { kind: 'island', direction: 'left', large: true },
      commands: ['Night'], models: queryLibrary('Add two trees', LIBRARY) });
  const named = 'Create a large second island with a lighthouse and two palm trees, then connect it to Pine Island via a bridge. Use moonlight.';
  expect(matchBuild(named, 'Pine Island')).toMatchObject({ intent: { ...island, large: true }, commands: ['Night'], models });
  expect(matchBuild(named, 'Other map')).toBeNull();
  expect(matchBuild('Build a platform on the right with a bench and two red chairs, link it to my scan using a bridge. Change the time of day to night.'))
    .toMatchObject({ intent: { kind: 'platform', direction: 'right' },
      commands: ['Night'], models: queryLibrary('Add a bench and two red chairs', LIBRARY) });
  expect(matchBuild('Add a new island with two trees and a moon puppy, connect it to my scan with a bridge.').models)
    .toEqual(queryLibrary('Add two trees and a moon puppy', LIBRARY));
});

test('location and lighting survive without relocating gameplay or losing constraints', () => {
  for (const text of [
    'Add a big island with a bridge and put a small lighthouse and a palm tree on it at night.',
    'Build a large island with a bridge. On it, add a small lighthouse and a palm tree. Set the scene to night.',
    'Baue eine grosse Insel mit einer Brücke. Auf die neue Insel setze einen kleinen Leuchtturm und eine Palme. Stelle die Beleuchtung auf Nacht.',
  ]) expect(matchBuild(text), text).toMatchObject({
    intent: { ...island, large: true }, commands: ['Night'],
    models: queryLibrary('Add a small lighthouse and a palm tree', LIBRARY),
  });
  for (const text of [
    'Add a second island with a lighthouse, do not connect it to my scan with a bridge.',
    'Add an island with two trees and connect it to my red tower by a bridge.',
    'Add an island with a guard and connect it to my scan by a bridge.',
    'Add an island with a bench by the house and connect it to my scan by a bridge.',
    'Build an island with a bridge. On the new island place a guard and a tree.',
    'Build an island with a bridge. On the platform place a tree.',
    'Add a new island with a bridge and add a guard at night.',
    'Set the scene to daylight. Add a new island with a bridge at night.',
    'Create a platform with eight trees and a car, then connect it to my map.',
    'Baue eine Insel mit einer Brücke. Auf die neue Insel setze keine Bäume.',
  ]) expect(matchBuild(text), text).toBeNull();
});

test('ordinary game tools remain explicit and separate from the new surface and its models', () => {
  const combined = matchBuild('Make it night, add an island connected with a bridge and also a tree');
  expect(combined.intent).toEqual(island);
  expect(combined.commands).toEqual(['Night']);
  expect(combined.models).toEqual(queryLibrary('Add a tree', LIBRARY));
  expect(matchBuild('Add an island connected by a bridge and a guard')).toEqual({
    intent: island, commands: ['Add a guard'], models: { groups: [], missing: [] }, decoration: '',
  });
  expect(matchBuild('Mach es Nacht, füge eine Insel mit einer Brücke hinzu und platziere einen Baum darauf.'))
    .toMatchObject({ intent: island, commands: ['Night'], models: combined.models });
  expect(matchBuild('Füge eine Insel mit einer Brücke und eine Wache hinzu.').commands).toEqual(['Add a guard']);
  expect(matchBuild('Add two stars, make it night and build a walkable platform on the left, then add a checkpoint'))
    .toMatchObject({ intent: { kind: 'platform', direction: 'left' }, commands: ['Add 2 stars', 'Night', 'Add a checkpoint'] });
  expect(matchBuild('Connect both islands and add a guard')).toMatchObject({
    intent: { kind: 'bridge', existing: true }, commands: ['Add a guard'],
  });
  const unknown = matchBuild('Add a checkpoint and a new island with a bridge, a bench and a moon puppy');
  expect(unknown.commands).toEqual(['Add a checkpoint']);
  expect(unknown.models.missing).toEqual(['moon puppy']);
});

test('a combination never turns unrelated edits, negation or conflicting locations into missing decorations', () => {
  for (const text of [
    crossing, 'Add an island, a bridge and a tree', 'Add a pier and a tree', 'Connect both islands and add a tree',
    'Add a tree and a house', 'Do not add a tree and ' + crossing, 'A tree and a walkable bridge',
    'Add an island connected to Pine Island by a bridge and a tree', 'Build a platform and a tree on the island',
    'Füge eine Insel mit einer Brücke und keine Bäume hinzu', 'Füge eine Insel mit einer Brücke und keine Wache hinzu',
    'Place a guard on a new island connected by a bridge', 'Add a guard on the new platform',
    'Add a guard and make it day and make it night and build a new island with a bridge',
    ...['a guard on it', 'a checkpoint at Star 2', 'an enemy by the bridge', 'a jump pad there',
      'a house as a checkpoint', 'a tree and make it the goal', 'a guardian', 'a tree and remove the enemies', 'a tree and remove the goal', 'a tree or a car',
      'a tree on the right', 'a tree at spawn', 'a tree on my map', 'a tree near the lighthouse', 'a tree on the bridge',
      'a tree but no house', 'a house with a red roof', '8 trees and a car', 'reset all', 'play', 'a tree\u200b',
      'sk-' + 'example'.repeat(4)].map(part => crossing + ' and ' + part),
  ]) expect(matchBuild(text, 'Garden'), text).toBeNull();
});

test('portal access is a route constraint separate from the list of island props',()=>{
  for(const request of [
    'Build a second island with a portal and a bridge. Place a lighthouse and a palm tree on it.',
    'Add a second island with a bridge, a portal, a lighthouse and a palm tree.',
    'Create a second island connected by a portal and a bridge. Put a lighthouse and a palm tree on the island.',
    'Baue eine zweite Insel mit einem Portal, einer Holzbrücke, einem Leuchtturm und einer Palme.',
    'Add a second island to my room scan with a portal, a wooden bridge, a lighthouse and a palm tree.',
    'Add a second island with a bridge, a lighthouse and a palm tree, and a portal.',
  ]) {
    const plan=matchBuild(request);
    expect(plan?.intent,request).toEqual({...island,portal:true});
    expect(plan.models.groups.map(o=>o.assetId)).toEqual(['lighthouse-small-v1','palm-tree-v1']);
    expect(plan.models.missing).toEqual([]);
  }
  expect(matchBuild('Create a second island with a portal, a bridge, a lighthouse and a palm tree at night.'))
    .toMatchObject({intent:{...island,portal:true},commands:['Night']});
  const missing=matchBuild('Build a second island with a portal, a bridge, a palm tree and a moon puppy.');
  expect(missing.models.groups.map(o=>o.assetId)).toEqual(['palm-tree-v1']);
  expect(missing.models.missing).toEqual(['moon puppy']);
  for(const qualifier of ['without a portal','with two portals','with a portal or a boat','with a portal and a portal'])
    expect(matchBuild('Add a second island '+qualifier+' and a bridge.')).toBeNull();
});
