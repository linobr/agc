import { test, expect } from '@playwright/test';
import { islandRequest } from '../src/island-request.js';

const choice = { mode: 'choice', large: true, direction: 'auto' };
const world = { ...choice, mode: 'world' };
const upgrade = { ...choice, mode: 'upgrade' };
const decoration = { ...choice, mode: 'decoration', large: false };

test('a standalone island offers a choice, an explicit prop skips it', () => {
  for (const text of ['add an island', 'Another island!', 'Could you build me a floating island?',
    'Füge eine Insel hinzu', 'Ich möchte eine zweite Insel.'])
    expect(islandRequest(text), text).toEqual(choice);
  expect(islandRequest('Add a small island')).toEqual({ ...choice, large: false });
  for (const text of ['Add a decorative island', 'Build a little island as decoration',
    'Füge eine kleine dekorative Insel hinzu', 'Eine Insel als Deko'])
    expect(islandRequest(text), text).toEqual(decoration);
});

test('size, playability, a second world and map-relative directions apply to new islands', () => {
  for (const text of ['Add a large walkable island beside the current object', 'Build a second world',
    'Add a big island connected by a bridge', 'Füge eine große Insel neben die aktuelle Karte hinzu',
    'Erstelle mir eine zweite Welt', 'Eine begehbare Insel'])
    expect(islandRequest(text), text).toEqual(world);
  for (const [text, direction] of [
    ['Create a playable island to the left of my map', 'left'],
    ['Bau mir rechts eine grosse Insel', 'right'],
    ['Add a big island in front of this scan', 'front'],
    ['Add a second world behind the existing island', 'back'],
    ['Füge eine große Insel mit einer Brücke links hinzu', 'left'],
  ]) expect(islandRequest(text), text).toEqual({ ...world, direction });
  expect(islandRequest('A small playable island')).toEqual({ ...world, large: false });
});

test('follow-ups with a named island reuse the existing decoration', () => {
  for (const text of ['the island schould be big next to the currend object',
    'The island should be big next to the current object.', "I'd like the island to be bigger next to my scan",
    'Make the island bigger', 'Vergrössere die Insel', 'Mach aus der Insel eine zweite Welt',
    'Die Insel sollte gross neben dem jetzigen Objekt sein'])
    expect(islandRequest(text), text).toEqual(upgrade);
});

test('pronoun edits need a separate check against the scene selection', () => {
  const implicit = { ...upgrade, implicit: true };
  for (const text of ['make it big beside my map', 'Make it big and walkable', 'Mach sie grösser',
    'Turn it into a second world', 'Enlarge it', 'It should be walkable', 'Sie soll begehbar sein',
    'Mach daraus eine zweite Welt', 'Mach aus ihr eine zweite Welt'])
    expect(islandRequest(text), text).toEqual(implicit);
  expect(islandRequest('Make it larger to the right of the map')).toEqual({ ...implicit, direction: 'right' });
});

test('proximity leaves the side open but an explicit direction stays binding', () => {
  for (const text of ['Add an island right next to the current object', 'Füge eine Insel neben die jetzige ein',
    'Eine zweite Insel direkt neben der ersten', 'Add an island next to the first one'])
    expect(islandRequest(text), text).toEqual(choice);
  expect(islandRequest('Könntest du mir eine grössere Insel hinzufügen?')).toEqual(world);
  expect(islandRequest('Add a big island on the right next to the current map')).toEqual({ ...world, direction: 'right' });
});

test('size on the bridge or home island never changes the destination', () => {
  for (const text of ['Add an island connected by a big bridge', 'Füge eine Insel mit einer grossen Brücke hinzu',
    'Build a bridge from my big island to another island', 'Build a big bridge to a new island',
    'Add a small island with a big bridge', 'Add a large island connected by a bridge and a tree'])
    expect(islandRequest(text), text).toBeNull();
  expect(islandRequest('Build a bridge to a big island')).toEqual(world);
  const named = 'Create a large second island, then connect it to Pine Island via a bridge.';
  expect(islandRequest(named, 'Pine Island')).toEqual(world);
  expect(islandRequest(named, 'Other map')).toBeNull();
});

test('leave bridge builds, object lists, constraints and other actions for their own handlers', () => {
  for (const text of [
    'Add an island connected with a bridge', 'Add an island and a bridge', 'Add an island with a bridge and a tree',
    'Add a big island with a bridge and an apple', 'Add two big islands', 'Add an island and a guard',
    'Add a decorative island and make it night', 'Make the planet big', 'Add a 30 m island',
    'Make it small', 'Add a red island', 'Add a small big island', 'Add a decorative walkable island',
    'Add a big island by the lighthouse', 'Add an island to the left of the castle',
    'Add an island on the right and on the left', 'Add an island on the right on the left',
    'Make it bigger and add a rock', 'Mach sie grösser und baue ein Haus', 'Make the main island bigger',
    'Make the island bigger next to my castle', 'Make it big next to the map beside the island',
    'World', 'Add a world', 'Turn a tree into a second world', 'I want the island to be 40 m wide',
    'Do not add an island', 'The island should not be big', 'Bitte keine Insel hinzufügen',
    'Add an island?', 'How do I add an island?', 'Add an island. Delete all', 'Add an island\u200b',
    null, {}, undefined,
  ]) expect(islandRequest(text), String(text)).toBeNull();
});
