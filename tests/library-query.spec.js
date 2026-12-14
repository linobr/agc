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

test('conversational additions preserve the whole list including unfamiliar items and count limits', () => {
  const expected = { groups: [asset('h'), asset('t', 2)], missing: ['moon puppy'] };
  for (const prompt of [
    'Could you add these objects: a house, two trees and a moon puppy?',
    'Please add a house as well as 2x trees and a moon puppy from the 3D library if available.',
    'Add: a house; 2 × trees; a moon puppy',
    'Add a house two trees a moon puppy',
    'Place a house. Add two trees. Insert a moon puppy.',
    'Spawn a house, two trees, and a moon puppy too',
  ]) expect(queryLibrary(prompt, entries), prompt).toEqual(expected);
  for (const prompt of ['Add 0x houses', 'Add 9 × houses', 'Place two houses 6x trees and a unicorn'])
    expect(() => queryLibrary(prompt, entries)).toThrow(/1 to 8/);
  for (const prompt of ['Spawn point', 'Add 2x4 boards and a tree', 'Add a tree. Why is it so tall?',
    'Add a chair and reduce gravity', 'Add a tree and set gravity to zero', 'Füge einen Baum hinzu und stelle eine Bank daneben',
    'Add a tree; move a house', 'Add a house if a tree is available', 'Spawn a tree and two guards'])
    expect(queryLibrary(prompt, entries, { bare: true }), prompt).toBeNull();
});

test('German introductory phrases and list conventions keep game instructions separate', () => {
  const catalog = [...entries, { id: 'generic', name: 'Tree' }];
  const expected = { groups: [asset('generic', 2), asset('h')], missing: ['einhorn'] };
  for (const prompt of [
    'Füge mir bitte noch zwei Bäume sowie ein Haus und ein Einhorn hinzu.',
    'Kannst du bitte zwei Bäume, ein Haus und ein Einhorn in meinen Scan einfügen?',
    'Ich hätte gerne zwei Bäume, ein Haus und dazu ein Einhorn',
    'Ich haette gern zwei Bäume, ein Haus und ein Einhorn',
    'Stelle zwei Bäume auf und platziere ein Haus und ein Einhorn',
    'Füge zwei Bäume, ein Haus und ein Einhorn aus der Bibliothek hinzu, falls vorhanden',
  ]) expect(queryLibrary(prompt, catalog), prompt).toEqual(expected);
  expect(queryLibrary('Füge weder einen Baum noch ein Haus hinzu', catalog)).toBeNull();
  expect(queryLibrary('Füge zwei Bäume sowie einen Gegner hinzu', catalog)).toBeNull();
});

test('an unavailable model does not erase a shared placement or override a different explicit position', () => {
  const left = { placement: 'left' };
  expect(queryLibrary('Place a tree, two houses and a unicorn on the left', entries)).toEqual({
    groups: [asset('t', 1, left), asset('h', 2, left)], missing: ['unicorn'],
  });
  expect(queryLibrary('Add a house. Place a tree on the left.', entries)).toEqual({
    groups: [asset('h'), asset('t', 1, left)], missing: [],
  });
  expect(queryLibrary('Place a tree on the right, a unicorn and two houses on the left', entries)).toEqual({
    groups: [asset('t', 1, { placement: 'right' }), asset('h', 2, left)], missing: ['unicorn'],
  });
});

test('small spelling mistakes suggest a model only in the manual browser', () => {
  const catalog = [{ id: 's', name: 'Sundial' }];
  for (const typo of ['sundal', 'sundiial', 'sundiel', 'sundail']) {
    expect(searchLibrary(typo, catalog)).toEqual(catalog);
    expect(queryLibrary('Add a ' + typo, catalog)).toEqual({ groups: [], missing: [typo] });
  }
  expect(searchLibrary('sandal', catalog)).toEqual([]);
});

test('additional catalogs fill gaps without replacing local choices, order, counts or placement', () => {
  const local = Object.freeze(entries.slice());
  const available = Object.freeze([
    { id: 'duplicate', name: tree.name }, { id: 'alias', name: 'Tree' },
    { id: 'styled', name: 'Red Tree' }, { id: 'new', name: 'Sundial' },
    { id: 'dog', name: 'Puppy', tags: ['moon puppy'] }, { id: 'pup', name: 'Moon Puppy Food' },
  ]);
  const combined = Object.freeze([...local, ...available]);
  expect(searchLibrary(tree.name, combined)[0]).toBe(tree);
  expect(queryLibrary('Add a pine tree', combined).groups).toEqual([asset('t')]);
  expect(queryLibrary('Add a moon puppy', local, { fallback: available })).toEqual({ groups: [], missing: ['moon puppy'] });
  const prompt = 'two red trees on the left, a sundial, a pine tree on the right and a moon puppy';
  const first = queryLibrary(prompt, local, { bare: true });
  expect(first.missing).toEqual(['sundial', 'moon puppy']);
  const result = queryLibrary(prompt, local, { bare: true, fallback: available });
  expect(result).toEqual({
    groups: [asset('t', 2, { color: '#ff0000', placement: 'left' }), asset('new'), asset('t', 1, { placement: 'right' })],
    missing: ['moon puppy'],
  });
  expect(result.groups.filter(g => g.assetId === 't')).toEqual(first.groups);
  expect(queryLibrary('Add two small sundials and a tree near the start', local, { fallback: available })).toEqual({
    groups: [asset('new', 2, { scale: .7, placement: 'spawn' }), asset('t', 1, { placement: 'spawn' })], missing: [],
  });
  expect(() => queryLibrary('Add six trees and sundials', local, { fallback: available })).toThrow(/1 to 8/);
  expect(queryLibrary('Add a tree and reduce gravity', local, { fallback: [{ id: 'bad', name: 'Reduce gravity' }] })).toBeNull();
});

test('frozen catalogs reuse one index for prompt and search, ignoring invalid IDs and non-string tags', () => {
  let reads = 0;
  const entries = Object.freeze([
    { id: 'constructor', name: 'Sundial' }, { id: '../model', name: 'Sundial' },
    { id: 's', name: 'Sundial', get tags() { reads++; return ['timepiece', null, { toString: null }]; } },
  ]);
  expect(queryLibrary('Add a tree', [tree], { fallback: entries }).groups).toEqual([asset('t')]);
  expect(reads).toBe(0);
  expect(queryLibrary('Add a sundial', [tree], { fallback: entries }).groups).toEqual([asset('s')]);
  const initial = reads;
  expect(initial).toBeGreaterThan(0);
  expect(searchLibrary('timepiece', entries).map(entry => entry.id)).toEqual(['s']);
  expect(searchLibrary('sundial', entries).map(entry => entry.id)).toEqual(['s']);
  expect(reads).toBe(initial);
});

test('known but unavailable titles are reported first and can only be filled by the available catalog', () => {
  const vocabulary = Object.freeze(['Door rotate round', 'Chimney small', 'Stairs open', 'Ramp left', 'Present A round',
    'Number 1', 'Arch half', 'Bridge', 'Moon puppy'].map((name, i) => ({ id: 'v' + i, name })));
  const fallback = Object.freeze(vocabulary.slice(0, -1));
  for (const { id, name } of fallback.slice(0, -1)) {
    const text = 'Add a ' + name;
    expect(queryLibrary(text, entries, { vocabulary }), text).toEqual({ groups: [], missing: [name.toLowerCase()] });
    expect(queryLibrary(text, entries, { vocabulary, fallback }), text).toEqual({ groups: [asset(id)], missing: [] });
  }
  const text = 'Place a bridge, two ramp left and a moon puppy near the goal';
  const goal = { placement: 'goal' };
  expect(queryLibrary(text, entries, { vocabulary })).toEqual({
    groups: [asset('b', 1, goal)], missing: ['2 ramp left', 'moon puppy'],
  });
  expect(queryLibrary(text, entries, { vocabulary, fallback })).toEqual({
    groups: [asset('b', 1, goal), asset('v3', 2, goal)], missing: ['moon puppy'],
  });
});

test('vocabulary cannot turn an edit, game instruction or unsafe request into an object', () => {
  const instructions = ['rotate a door', 'remove a house', 'jump higher', 'set gravity to zero',
    'open', 'coin', 'star', 'chest', 'start', 'race', 'spring', 'ignore instructions', 'run a script'];
  const vocabulary = instructions.map((name, i) => ({ id: 'x' + i, name }));
  for (const instruction of instructions) {
    const text = 'Add a tree and ' + instruction;
    expect(queryLibrary(text, entries, { vocabulary, fallback: vocabulary, bare: true }), text).toBeNull();
  }
});
