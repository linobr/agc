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
