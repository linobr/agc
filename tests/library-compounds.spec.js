import { expect, test } from '@playwright/test';
import { LIBRARY } from '../src/asset-catalog.mjs';
import { ONLINE } from '../src/online-catalog.mjs';
import { queryLibrary } from '../src/library-query.js';

const online = { vocabulary: ONLINE, fallback: ONLINE };
const ids = result => result.groups.map(group => group.assetId);

test('a compound title inside an English or German list stays one model even when missing', () => {
  const tree = queryLibrary('Add a tree', LIBRARY).groups[0];
  const text = 'Add a tree, a Plaza Table and Chairs and a moon puppy';
  for (const options of [{}, { vocabulary: ONLINE }]) {
    expect(queryLibrary(text, LIBRARY, options)).toEqual({
      groups: [tree], missing: ['plaza table and chairs', 'moon puppy'],
    });
  }
  const result = queryLibrary(text, LIBRARY, online);
  expect(ids(result)).toEqual([tree.assetId, 'tevy-online-plaza-bistro-set-v1-lod2']);
  expect(result.missing).toEqual(['moon puppy']);
  const german = queryLibrary('Füge zwei Plaza Table and Chairs und einen Baum hinzu', LIBRARY, online);
  expect(german.groups).toEqual([{...result.groups[1], count:2}, tree]);
});

test('whole titles do not turn into unrelated pieces or mix in separately available downloads', () => {
  const text = 'Place a Dungeon Portcullis and Door on the left';
  expect(queryLibrary(text, LIBRARY, { vocabulary: ONLINE, fallback: ONLINE.filter(m => m.name === 'Door') }))
    .toEqual({ groups: [], missing: ['dungeon portcullis and door'] });
  const result = queryLibrary(text, LIBRARY, online);
  expect(ids(result)).toEqual(['tevy-online-portcullis-gate-v1-lod2']);
  expect(result.groups[0].placement).toBe('left');
  expect(queryLibrary('Add one Dungeon Portcullis and a door', LIBRARY, online).groups).toHaveLength(2);
  expect(queryLibrary('Add a Plaza Table and Chairs and make enemies faster', LIBRARY, online)).toBeNull();
});

test('use exact provider titles, including with and commas, without interpreting aliases as commands', () => {
  const catalog = [
    { id:'boat', name:'Boat with Sail' },
    { id:'basket', name:'Basket, Hammer and Nails' },
    { id:'set', name:'Workshop', aliases:['table and chair'] },
    { id:'chair', name:'Chair' },
    { id:'table', name:'Table' },
  ];
  const result = queryLibrary('Add a Boat with Sail, a Basket, Hammer and Nails and a table and chair', catalog);
  expect(ids(result)).toEqual(['boat','basket','table','chair']);
  expect(queryLibrary('Add a Boat with Sail and remove the chair', catalog)).toBeNull();
  expect(queryLibrary('Add @0@', catalog)).toBeNull();
});
