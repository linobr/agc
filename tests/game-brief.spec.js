import { expect, test } from '@playwright/test';
import { parseBrief, parseRevision } from '../src/game-brief.js';

test('both lighthouse briefs resolve the same gate, pickups and destination', () => {
  for (const text of [
    'Insel im Abendrot mit Leuchtturm als Ziel. Auf dem Weg liegen 3 Edelsteine. Alle drei öffnen das Tor der Holzbrücke.',
    'Zwei Inseln in der Abenddämmerung. Sammle drei Edelsteine vor der Holzbrücke und öffne das Tor. Nach einem Sturz geht es zurück zum Start. Das Ziel ist der Leuchtturm.',
  ]) expect(parseBrief(text)).toMatchObject({
    language: 'de', world: 'island', mood: 'sunset', collectibles: 3, item: 'gem',
    gate: true, bridge: true, lighthouse: true, checkpoints: 0, seconds: 0,
    approximated: [], open: [], questions: [],
  });
});

test('revision leaves the rest of the project alone', () => {
  for (const text of [
    'Die Brücke breiter bei Nacht',
    'Verbreitere die Holzbrücke. Wechsle zu Mondlicht. Alles andere bleibt gleich.',
    'Make it night, widen the wooden bridge.',
    'Make the bridge a little wider and switch to night.',
  ]) expect(parseRevision(text)).toEqual({ mood: 'night', width: 'wider' });
  expect(parseRevision('Make the bridge narrower and add fog')).toEqual({ width: 'narrower', weather: 'mist' });
  expect(parseRevision('Lass es regnen')).toEqual({ weather: 'rain' });
  expect(parseRevision('Make it day and remove rain')).toEqual({ mood: 'day', weather: 'clear' });
  for (const text of ['Add a lighthouse', 'Keep night and do not widen the bridge.',
    'Verbreitere den Weg neben der Brücke.', 'Make the gate wider. Leave the bridge.'])
    expect(parseRevision(text)).toEqual({});
});

test('timed course uses its checkpoint objective without inventing a pickup rule', () => {
  expect(parseBrief('Build a 45-second forest time trial with four checkpoints, two jumps and a barrier. Use WASD and Space.')).toMatchObject({
    language: 'en', world: 'forest', seconds: 45, checkpoints: 4, jumps: 2, obstacles: 1,
    collectibles: 0, gate: false, bridge: false, open: [], questions: [],
  });
  expect(parseBrief('Baue einen Zeitparcours in der Wüste mit Checkpoints und zwei Hürden.')).toMatchObject({
    language: 'de', world: 'desert', seconds: 60, checkpoints: 3, jumps: 2, collectibles: 0,
  });
  expect(parseBrief('A two-minute mountain race with one check point.')).toMatchObject({
    world: 'mountain', seconds: 120, checkpoints: 1,
  });
});

test('read all 8000 characters, including a final condition and more than four simultaneous requests', () => {
  const end = 'Der Ausgang bleibt bis zum Fund von 3 Edelsteinen gesperrt.';
  const start = 'Baue im Wald einen 90-Sekunden-Parcours mit 4 Checkpoints, 6 Bäumen, 3 Palmen, 4 Felsen, zwei Hindernissen, einem Gegner und einem Sprung. Bei Nacht mit Regen. ';
  const prompt = start + 'Zeige den Fortschritt. '.repeat(335);
  const text = prompt.padEnd(8000 - end.length) + end;
  expect(text).toHaveLength(8000);
  expect(parseBrief(text)).toMatchObject({
    seconds: 90, world: 'forest', mood: 'night', weather: 'rain', trees: 6, palms: 3, rocks: 4,
    enemies: 1, obstacles: 2, jumps: 1, checkpoints: 4, collectibles: 3, item: 'gem',
    gate: true, bridge: true, open: [], questions: [],
  });
  for (const invalid of [text + '!', ' ', null, undefined]) {
    expect(() => parseBrief(invalid)).toThrow(RangeError);
    expect(() => parseRevision(invalid)).toThrow(RangeError);
  }
});

test('fill gaps with a bounded language hint and never override explicit wishes', () => {
  const text = 'Baue ein Rennen im Wald mit zwei goldenen Münzen, ohne Gegner und ohne Zeitlimit. At sunset.';
  const hint = 'Desert course. At night, collect 9 stars, 4 enemies. 3 checkpoints and rain. 40 seconds.';
  expect(parseBrief(text, hint)).toMatchObject({
    language: 'de', world: 'forest', mood: 'sunset', weather: 'rain', item: 'coin', collectibles: 2,
    enemies: 0, checkpoints: 3, seconds: 0, questions: [],
  });
  expect(parseBrief('A gate and three gems.', 'No bridge, no pickups.')).toMatchObject({
    gate: true, bridge: true, collectibles: 3, questions: [],
  });
  expect(parseBrief('A course without a bridge or pickups.', 'Open a gate with three crystals.')).toMatchObject({
    bridge: false, gate: false, collectibles: 0, questions: [],
  });
  const over = parseBrief('A forest run.', 'six stars'.padEnd(1201));
  expect(over.item).toBe('gem');
  expect(over.open.join(' ')).toContain('1200');
});

test('all capped requests remain visible and playable fields stay bounded', () => {
  const capped = parseBrief('A 999-second race. Collect 13 stars, visit 8 checkpoints and avoid 5 enemies. Add 20 trees, 8 palm trees, 9 rocks, 5 obstacles and 7 jumps.');
  expect(capped).toMatchObject({ seconds: 600, collectibles: 12, item: 'star', checkpoints: 6, enemies: 3,
    trees: 10, palms: 6, rocks: 6, obstacles: 4, jumps: 4, questions: [] });
  expect(capped.approximated).toHaveLength(9);
  expect(parseBrief('A 5s time trial.')).toMatchObject({ seconds: 10, approximated: [expect.stringContaining('10')] });
  expect(parseBrief('Collect two stars, two more stars, and a coin.')).toMatchObject({
    collectibles: 5, item: 'star', shapes: ['star','star','star','star','coin'], approximated: [],
  });
});

test('unsupported player, controls or model keep the valid part of the brief', () => {
  const plan = parseBrief('Baue ein Inselspiel mit drei Sternen. Ich will als Drache fliegen, mit Gamepad und Multiplayer.');
  expect(plan).toMatchObject({ item: 'star', collectibles: 3, questions: [] });
  for (const term of ['Sondermodell', 'Fliegen', 'Touch', 'Mehrspieler']) expect(plan.open.join(' ')).toContain(term);
  expect(parseBrief('A totally unknown request.').open.length).toBeGreaterThan(0);
  expect(parseBrief('No multiplayer. A sunset island.').open).toEqual([]);
});

test('ask about major conflicts only, with a safe consistent draft', () => {
  for (const text of ['A gate without a bridge.', 'Ein Tor, aber keine Sammelobjekte.']) {
    const plan = parseBrief(text);
    expect(plan.questions).toHaveLength(1);
    expect(plan.bridge).toBe(true);
    expect(plan.collectibles).toBeGreaterThan(0);
  }
  expect(parseBrief('A race with no time limit and a 45-second timer.').questions).toHaveLength(1);
  expect(parseBrief('Ein Spiel ohne Zeitlimit, ohne Gegner und ohne Brücke.')).toMatchObject({
    seconds: 0, enemies: 0, bridge: false, questions: [],
  });
});

test('do not read avatar choices and jump key bindings as timer or hurdle requests', () => {
  const fox = parseBrief('Play as a fox in the forest. Press Space to jump.');
  expect(fox).toMatchObject({ world: 'forest', seconds: 0, jumps: 0, collectibles: 3, approximated: [] });
  expect(fox.open).toHaveLength(1);
  expect(parseBrief('A jump button and two hurdles. A 30s race.')).toMatchObject({ jumps: 2, seconds: 30 });
  expect(parseBrief('A one minute time trial.')).toMatchObject({ seconds: 60 });
});

test('preserve the requested number when the pickup model needs a substitute', () => {
  const keys = parseBrief('Sammle vier Schlüssel im Wald um das Tor zu öffnen.');
  expect(keys).toMatchObject({ world: 'forest', gate: true, collectibles: 4, item: 'gem', questions: [] });
  expect(keys.approximated).toEqual([expect.stringContaining('Kristalle')]);
  expect(parseBrief('Collect eight dragon eggs.', '2 stars')).toMatchObject({ collectibles: 8, item: 'gem' });
});

test('neither the hint nor the fallback reintroduces a forbidden theme', () => {
  const plan = parseBrief('No island. No night. No rain. No timer. If you die, restart.',
    'Island at night. Rain and a 60 second timer.');
  expect(plan).toMatchObject({ language: 'en', mood: 'day', weather: 'clear', seconds: 0, questions: [] });
  expect(plan.world).not.toBe('island');
  expect(parseBrief('Nicht in der Wüste, sondern im Wald. Kein Regen.', 'Desert with rain.'))
    .toMatchObject({ world: 'forest', weather: 'clear' });
});

test('mixed pickups, typos, explicit checkpoint order and full Unicode length',()=>{
  expect(parseBrief('Race on an iland. Cross a brige, collect a coin, a star and a treasure chest.')).toMatchObject({
    world:'island',bridge:true,shapes:['coin','star','chest'],
  });
  expect(parseBrief('Drei Kontrollpunkte in der Reihenfolge 2, 3, 1. 45 Sekunden.')).toMatchObject({
    order:[2,3,1],checkpoints:3,seconds:45,questions:[],
  });
  expect(parseBrief('Cross checkpoints 2 then 1.')).toMatchObject({order:[2,1],checkpoints:2});
  expect(parseBrief('Race through checkpoints 2, 2, 1.').questions).toHaveLength(1);
  const tail=' Gate after 2 gems.';
  expect(parseBrief('🌿'.repeat(8000-tail.length)+tail)).toMatchObject({gate:true,collectibles:2});
});

test('simultaneously target mission, atmosphere, bridge and collectibles',()=>{
  expect(parseRevision('Switch to night and widen the stone bridge. Set a 42 second timer. Replace the coins with stars.'))
    .toEqual({mood:'night',seconds:42,width:'wider',replace:'star',from:'coin'});
  expect(parseRevision('Ersetze Kristalle durch Münzen und verbreitere die Holzbrücke. Ohne Zeitlimit.'))
    .toEqual({seconds:0,width:'wider',replace:'coin',from:'gem'});
});

test('a dock hunt uses the requested lights without treating lighting as pickups',async()=>{
  const {buildWorld}=await import('../src/brief-world.js');
  const {matchesRoute}=await import('../src/starter-game.js');
  for(const [request,n] of [
    ['Finde zwei Lichter und kehre zum Steg zurück',2],
    ['Find one light and head back to the pier',1],
    ['Sammle fünf Münzen. Dann zurück zum Holzsteg.',5],
    ['Collect three glowing lights and return to the jetty.',3],
  ]) {
    const plan=parseBrief(request);
    expect(plan).toMatchObject({returnDock:true,collectibles:n,open:[]});
    const {project:p}=await buildWorld(plan);
    expect(matchesRoute(p.route,p.walk.spawn,p.gameplay)).toBe(true);
    expect(p.gameplay.slice(0,n).map(o=>o.shape)).toEqual(Array(n).fill(n===5?'coin':'star'));
    expect(p.objects.some(o=>o.name==='Pier plank')).toBe(true);
  }
  expect(parseBrief('Place two lights on a path at night. Find a coin.').shapes).toEqual(['coin']);
  expect(parseBrief('Find a light blue gem in light rain.').shapes).toEqual(['gem']);
  expect(parseBrief('Find two lights. Do not return to the dock.').returnDock).toBeUndefined();
  const long=parseBrief('Collect six lights then return to the dock.');
  expect(long.returnDock).toBeUndefined();
  expect(long.open.join(' ')).toContain('1–5');
  expect(long.shapes).toEqual(Array(6).fill('light'));
});
