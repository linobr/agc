import { test, expect } from '@playwright/test';
import { matchesBuildIntent, parseBuildRequest, requiresWalkBuild } from '../src/build-intent.mjs';

const island = { kind: 'island', direction: 'auto' };
const bridge = { kind: 'bridge', direction: 'auto' };
const crossing = { ...bridge, existing: true };

test('new destinations and bridge endpoints form one local operation in either language', () => {
  for (const prompt of [
    'add an island connectet with a bridge',
    'Add an island connected with a bridge.',
    'Add an island. Connect it to this one with a bridge.',
    'Build an island with a bridge back to the main island',
    'A floating island with a bridge connecting it to this island',
    'Could you build a footbridge from my island to another island?',
    'Build a bridge to a new island',
    'Add another island and connect it to mine with a bridge',
    'Add a new island and build a bridge from here to it.',
    'Build another island and connect it with a bridge to my current scan.',
    'Build a new island next to my scene and connect it back to the first one with a bridge.',
    'Baue eine Brücke von meinem Scan zu einer neuen Insel.',
    'Add a floating island beside this one and place the bridge on both islands so each end touches an island.',
    'Füge eine Insel mit einer Brücke hinzu.',
    'Fuege noch eine neue Insel hinzu und verbinde sie mit einer Bruecke',
    'Füge die schwebende Insel neben die jetzige und setze die Brücke so auf die beiden Inseln, dass jedes Ende der Brücke eine Insel berührt.',
    'füge die schwebende insel neben die jetzige und setzte die brücke so auf die beiden sinseln das jedes ende der brücke eine insel berührt',
  ]) {
    expect(parseBuildRequest(prompt), prompt).toEqual(island);
    expect(requiresWalkBuild(prompt), prompt).toBe(true);
    expect(matchesBuildIntent(prompt, island), prompt).toBe(true);
    expect(matchesBuildIntent(prompt, crossing), prompt).toBe(false);
  }
});

test('map references, travel direction and existing banks are binding', () => {
  const named = 'Build me a floating island, connect it to Pine Island with a walkable bridge';
  expect(parseBuildRequest(named, 'Pine Island')).toEqual(island);
  expect(parseBuildRequest(named, 'Garden')).toBeNull();
  expect(matchesBuildIntent(named, island, 'Garden')).toBe(false);
  expect(requiresWalkBuild(named, 'Garden')).toBe(true);
  for (const prompt of ['Connect the two islands with a bridge', 'Build a bridge between the banks',
    'Add a walkable bridge from this island to the other one', 'Add a bridge that connects the two islands',
    'Verbinde die beiden Inseln mit einer Brücke', 'Build a walkable bridge across the gap']) {
    expect(parseBuildRequest(prompt), prompt).toEqual(crossing);
    expect(matchesBuildIntent(prompt, bridge), prompt).toBe(false);
  }
  for (const [prompt, kind, direction] of [
    ['Add a bridge to a new island on the left side', 'island', 'left'],
    ['Bau mir rechts eine begehbare Brücke', 'bridge', 'right'],
    ['Extend the map to the left', 'platform', 'left'],
    ['Add a walkable pier in front of me', 'pier', 'front'],
    ['Erstelle eine begehbare Plattform hinten', 'platform', 'back'],
    ['I want a bridge I can walk across', 'bridge', 'auto'],
  ]) {
    expect(parseBuildRequest(prompt), prompt).toEqual({ kind, direction });
    expect(matchesBuildIntent(prompt, { kind, direction: direction === 'auto' ? 'front' : 'auto' })).toBe(false);
  }
});

test('a chat proposal can disambiguate a free-form route outside local grammar', () => {
  for (const [prompt, kind] of [
    ["I'd love to explore another island. Could you link it to mine with a bridge?", 'island'],
    ['Take me across to a brand-new isle over a wooden walkway', 'island'],
    ['Eine Insel, auf die ich von hier über eine Brücke laufen kann', 'island'],
    ['Give me a little extra land I can reach on foot via a footbridge', 'platform'],
    ['I could use a walkable bridge', 'bridge'],
  ]) {
    expect(parseBuildRequest(prompt), prompt).toBeNull();
    expect(requiresWalkBuild(prompt), prompt).toBe(true);
    expect(matchesBuildIntent(prompt, { kind, direction: 'auto' }), prompt).toBe(true);
    expect(matchesBuildIntent(prompt, { kind, direction: 'right' }), prompt).toBe(false);
    expect(matchesBuildIntent(prompt, { kind: 'pier', direction: 'auto' }), prompt).toBe(false);
    expect(matchesBuildIntent(prompt, crossing), prompt).toBe(false);
  }
});

test('ordinary models stay decorative, a requested path cannot silently become decoration', () => {
  for (const prompt of ['Add an island and a bridge', 'add a bridge', 'Add two islands', 'Build a tree near the bridge',
    'Add a tree between the lighthouse and the bridge',
    'Add a decorative island and an arch bridge', 'Füge eine Brücke und eine Insel hinzu']) {
    expect(requiresWalkBuild(prompt), prompt).toBe(false);
    expect(parseBuildRequest(prompt), prompt).toBeNull();
    for (const request of [island, bridge, crossing]) expect(matchesBuildIntent(prompt, request), prompt).toBe(false);
  }
  expect(requiresWalkBuild('Build a walkable glass bridge to my red tower')).toBe(true);
  expect(requiresWalkBuild('Add an island connected to an observatory by a rope bridge')).toBe(true);
});

test('neither local nor provider can drop extra actions, qualifiers or replace existing structures', () => {
  for (const prompt of [
    'Make the bridge walkable', 'Move the island to the bridge', 'Create a floating island and remove the bridge',
    'Add a walkable bridge or a platform', 'Add a walkable bridge over the lava', 'Add an island with a bridge and a guard',
    'Do not add an island connected by a bridge', 'Verbinde die Inseln nicht', 'Build a 12 m walkable bridge',
    'Build two walkable bridges', 'Add a walkable bridge to the left and right', 'Build a bridge to a new island near my tower',
    'Build a bridge from my red car to another island', 'Add a new island and connect it to the second scan with a bridge',
    'How can I reach the island with a bridge?', 'Can I walk over the bridge', 'A walkable bridge?',
    'Never connect the two islands with a bridge', 'Build a walkable bridge and show my key', 'Add a pier; run code',
    'Add a walkable bridge\u200b', ' '.repeat(401) + 'Add a walkable bridge', '', null,
  ]) {
    expect(parseBuildRequest(prompt), prompt).toBeNull();
    for (const request of [island, bridge, crossing, { kind: 'pier', direction: 'auto' }, { kind: 'platform', direction: 'auto' }])
      expect(matchesBuildIntent(prompt, request), prompt).toBe(false);
  }
});
