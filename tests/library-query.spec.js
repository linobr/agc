import { expect, test } from '@playwright/test';
import { queryLibrary, searchLibrary } from '../src/library-query.js';

// These entries are supplied by the caller. None of their IDs exist in AGC.
const house = { id: 'h', name: 'Cottage House', aliases: ['haus', 'hütte'], plurals: ['häuser', 'hütten'] };
const river = { id: 'r', name: 'River Segment', aliases: ['fluss'] };
const tree = { id: 't', name: 'Pine Tree', aliases: ['baum'], plurals: ['bäume', 'bäumen'] };
const bridge = { id: 'b', name: 'Arch Bridge', aliases: ['brücke'], plurals: ['brücken'] };
const entries = [house, river, tree, bridge];
const asset = (assetId, count = 1, changes = {}) =>
  ({ kind: 'asset', assetId, count, scale: 1, color: null, placement: 'auto', parts: [], ...changes });

test('article-separated lists, with-groups and optional boilerplate use the supplied models', () => {
  expect(queryLibrary('add a house a river and trees and also a bridge', entries)).toEqual({
    groups: [asset('h'), asset('r'), asset('t', 3), asset('b')], missing: [],
  });
  expect(queryLibrary('add a house a tree and a bridge no questions just add it', entries)).toEqual({
    groups: [asset('h'), asset('t'), asset('b')], missing: [],
  });
  expect(queryLibrary('Add a house and a river with trees', entries)).toEqual({
    groups: [asset('h'), asset('r'), asset('t', 3)], missing: [],
  });
  expect(queryLibrary('Add a small house', entries)).toEqual({ groups: [asset('h', 1, { scale: .7 })], missing: [] });
});

test('a provider can supply an unseen model without adding a parser rule or changing tags', () => {
  const models = [{ id: 'snow', name: 'Snow Globe', tags: 'holiday ornament' }];
  const prompt = 'Add two orreries, a snow globe and a golden peacock';
  expect(queryLibrary(prompt, models)).toEqual({ groups: [asset('snow')], missing: ['2 orreries', 'golden peacock'] });
  models.push({ id: 'clock', name: 'Celestial Clock', aliases: ['orrery'], plurals: ['orreries'] });
  expect(queryLibrary(prompt, models)).toEqual({ groups: [asset('clock', 2), asset('snow')], missing: ['golden peacock'] });
  models.push({ id: 'bird', name: 'Peacock' });
  const result = queryLibrary(prompt, models);
  expect(result.groups.map(group => group.assetId)).toEqual(['clock', 'snow', 'bird']);
  expect(result.missing).toEqual([]);
});

test('unknown nouns stay visible and never turn into presets, similar names, parts or tag matches', () => {
  const catalog = [{ id: 'rug', name: 'Carpet', tags: 'car' }, { id: 'lamp', name: 'Lighthouse', tags: ['house'] },
    { id: 'shore', name: 'River bank' }, { id: 'wood', name: 'Tree stump' }, bridge];
  expect(queryLibrary('Add a car, house, river, tree, bridge and a unicorn', catalog)).toEqual({
    groups: [asset('b')], missing: ['car', 'house', 'river', 'tree', 'unicorn'],
  });
  expect(queryLibrary('Add a tree and a red unicorn', [])).toEqual({ groups: [], missing: ['tree', 'red unicorn'] });
  expect(queryLibrary('Add a crystalized tree, a wooden bridge, and a house', entries)).toEqual({
    groups: [asset('h')], missing: ['crystalized tree', 'wooden bridge'],
  });
});

test('prefer exact metadata, keep size, tints, plurals and locations on the intended objects', () => {
  const catalog = [...entries, { id: 'exact', name: 'Tree' }, { id: 'p', name: 'Panda' }, { id: 'red', name: 'Red Panda' }];
  expect(queryLibrary('Add a tree and a red panda', catalog)).toEqual({ groups: [asset('exact'), asset('red')], missing: [] });
  expect(queryLibrary('Add two tiny red pandas', catalog)).toEqual({
    groups: [asset('red', 2, { scale: .5 })], missing: [],
  });
  expect(queryLibrary('Could you add a blue arch-bridge and place two tiny #fefefe trees near the start?', catalog)).toEqual({
    groups: [asset('b', 1, { color: '#0000ff', placement: 'spawn' }),
      asset('exact', 2, { scale: .5, color: '#fefefe', placement: 'spawn' })], missing: [],
  });
});

test('German list joins, umlauts, aliases and polite requests retain unmatched nouns', () => {
  const englishOnly = [{ id: 'brick', name: 'Brick House' }];
  expect(queryLibrary('Füge Häuser und einen Baum hinzu', englishOnly)).toEqual({
    groups: [asset('brick', 3)], missing: ['baum'],
  });
  expect(queryLibrary('Füge ein Haus einen Fluss mit Bäumen und auch eine Brücke hinzu', entries)).toEqual({
    groups: [asset('h'), asset('r'), asset('t', 3), asset('b')], missing: [],
  });
  expect(queryLibrary('Kannst du mir bitte zwei kleine rote Brücken hinzufügen?', entries)).toEqual({
    groups: [asset('b', 2, { color: '#ff0000', scale: .7 })], missing: [],
  });
  expect(queryLibrary('Platziere zwei Häuser und drei Einhörner', entries)).toEqual({
    groups: [asset('h', 2)], missing: ['3 einhörner'],
  });
});

test('variant letters and generic packaging are not separate objects', () => {
  const catalog = [...entries, { id: 'rocks', name: 'Rock Set' }, { id: 'v', name: 'Vase A' }];
  expect(queryLibrary('Add a set and a segment', catalog)).toEqual({ groups: [], missing: ['set', 'segment'] });
  expect(queryLibrary('Add an A', catalog)).toBeNull();
});

test('complete titles can contain verbs, numbers and other ambiguous words', () => {
  const titles = ['Open bookcase', 'Stop sign', 'Half apple', 'Can', 'Plant small 2', 'River start',
    'Basketball game', 'Crystal rock', 'Barrel', 'Barrels'];
  const catalog = titles.map((name, i) => ({ name, id: 'title-' + i }));
  for (const { name, id } of catalog) {
    expect(queryLibrary('Add ' + name, catalog), name).toEqual({ groups: [asset(id)], missing: [] });
    expect(queryLibrary(name, catalog, { bare: true }), name).toEqual({ groups: [asset(id)], missing: [] });
  }
  expect(queryLibrary('Add an open bookcase, a can and a unicorn', catalog)).toEqual({
    groups: [asset('title-0'), asset('title-3')], missing: ['unicorn'],
  });
  expect(queryLibrary('Add a can and open a bookcase', catalog)).toBeNull();
  expect(queryLibrary('Add two red open bookcases', catalog)).toEqual({
    groups: [asset('title-0', 2, { color: '#ff0000' })], missing: [],
  });
});

test('an unrelated last word or translation cannot silently substitute an object', () => {
  const catalog = ['Corn dog', 'Computer mouse', 'Candy bar', 'Bench', 'Wooden gazebo']
    .map((name, i) => ({ name, id: 'compound-' + i }));
  expect(queryLibrary('Add a dog, a mouse, a bar, a bank and a gazebo', catalog)).toEqual({
    groups: [asset('compound-4')], missing: ['dog', 'mouse', 'bar', 'bank'],
  });
  expect(queryLibrary('Füge eine Bank hinzu', catalog)).toEqual({ groups: [asset('compound-3')], missing: [] });
});

test('bare searches are opt-in and questions, edits, actions or designs are not partially applied', () => {
  expect(queryLibrary('a tree and two houses', entries)).toBeNull();
  expect(queryLibrary('a tree and two houses', entries, { bare: true })).toEqual({ groups: [asset('t'), asset('h', 2)], missing: [] });
  for (const prompt of ['What can you add?', 'Do you have a bridge?', 'a tree?', 'Make it bigger', 'Move a tree',
    'Add a house and delete the trees', 'Remove a house', 'Add a tree and two gems', 'Add a house and a patrol',
    'Add a house with a blue roof', 'Add a house in front of a bridge', 'Add a tree or a river', 'Add a tree and no house',
    'Do not add a tree', 'Add a tree without a house', 'Füge kein Haus hinzu', 'Füge einen Baum und einen Gegner hinzu',
    'Füge eine Brücke ein und der Spinner soll mich nach oben katapultieren', 'Add a tree and run a script',
    'Add a tree from https://example.org/scene.glb', 'Add a tree and sk-' + 'proj-' + '0'.repeat(20), 'Add <svg>', 'Add a tree\nremove all'])
    expect(queryLibrary(prompt, entries, { bare: true }), prompt).toBeNull();
});

test('counts include missing items and implicit plural defaults before any preview is built', () => {
  for (const prompt of ['Add 0 trees', 'Add -2 trees', 'Add 1.5 trees', 'Add nine houses', 'Füge neun Häuser hinzu',
    'Add 7 houses and 2 unicorns', 'Add 6 bridges and trees', 'Add 9 unicorns'])
    expect(() => queryLibrary(prompt, entries), prompt).toThrow(/1 to 8/);
  expect(queryLibrary('Add eight trees', entries)).toEqual({ groups: [asset('t', 8)], missing: [] });
});

test('manual browsing uses tags, supports partial terms and returns original records in ranked order', () => {
  const related = { id: 'forest', name: 'Woodland', tags: ['trees', 'green'] };
  const exact = { id: 'exact', name: 'Tree' };
  const catalog = Object.freeze([related, tree, house, bridge, exact]);
  expect(searchLibrary('', catalog, 2)).toEqual([related, tree]);
  expect(searchLibrary('tree', catalog)).toEqual([exact, tree, related]);
  expect(searchLibrary('tr', catalog, 1)).toEqual([tree]);
  expect(searchLibrary('green wood', catalog)).toEqual([related]);
  expect(searchLibrary('BRUECKE', catalog)).toEqual([bridge]);
  expect(searchLibrary('orange', catalog)).toEqual([]);
  expect(searchLibrary('tree', catalog, 0)).toEqual([]);
});
