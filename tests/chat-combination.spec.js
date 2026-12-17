import { test, expect } from '@playwright/test';
import { combinedChatPlan } from '../src/chat-combination.js';
import { validChatPlan } from '../src/prompt-plan.mjs';
import { conversationPreview } from '../src/conversation.js';
import { analyzeWalk } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

test('simple chat edits use the same game, challenge and library actions together', () => {
  for (const [text, commands, models] of [
    ['Make it night, add a guard and build a lighthouse', ['Night', 'Add a guard'], 1],
    ['Add a car and a guard', ['Add a guard'], 1],
    ['Make it night and add two stars', ['Night', 'Add 2 stars'], 0],
    ['Add a lighthouse, then switch the lighting to moonlight.', ['Night'], 1],
    ['Add a guard and set the time of day to daytime', ['Add a guard', 'Daylight'], 0],
    ['Setze einen Baum. Dann stelle die Beleuchtung auf Nacht.', ['Night'], 1],
    ['Mach es Nacht und füge eine Wache hinzu', ['Night', 'Add a guard'], 0],
    ['Build a lighthouse and add a jump pad', ['Add a jump pad'], 1],
    ['Night, two fast chasers, a checkpoint, and a car', ['Night', 'Add 2 fast chasers', 'Add a checkpoint'], 1],
    ['Could you make it day and set a 45 second timer?', ['Daylight', 'Time trial 45 seconds'], 0],
  ]) {
    const result = combinedChatPlan(text);
    expect(validChatPlan({reply:'Local preview',commands:result.commands,groups:result.models?.groups ?? []}), text).toBe(true);
    expect(result.commands).toEqual(commands);
    expect(result.models?.groups || []).toHaveLength(models);
  }
  expect(combinedChatPlan('Daylight and add two small blue cars to the right').models.groups).toMatchObject([
    { kind: 'asset', count: 2, scale: .7, color: '#0000ff', placement: 'right' },
  ]);
});

test('a whole local chat plan previews against one temporary scene', () => {
  const walk = analyzeWalk(scanEntries(floorMesh(30, 30)));
  walk.spawn.set(0, .04, 0);
  const state = { walk, presentation: { lighting: 'studio' }, scenery: [], definitions: [] };
  const { commands, models } = combinedChatPlan('Make it night, add a guard and build a lighthouse');
  const plan = { reply:'Local preview', commands, groups:models.groups };
  const preview = conversationPreview(plan, state, null, {
    lightingPreview: command => command === 'Night' ? { presentation: { lighting: 'moonlight' }, summary: 'Night.' } : null,
    checkCapacity: () => {}, describeScenery: () => 'Add lighthouse.',
  });
  expect(preview.presentation.lighting).toBe('moonlight');
  expect(preview.definitions).toContainEqual(expect.objectContaining({ type: 'enemy', behavior: 'guard' }));
  expect(preview.scenery).toMatchObject([{ kind: 'asset', assetId: 'lighthouse-small-v1' }]);
  expect(state).toMatchObject({ presentation: { lighting: 'studio' }, scenery: [], definitions: [] });
});

test('single-purpose lists and incomplete or contradictory combinations keep their normal route', () => {
  for (const text of [
    'Add a guard', 'Add a guard and two chasers', 'Add a tree and a house', 'Add a car and a moon puppy',
    'Add a car and a guard near the goal', 'Add a guard and two trees near the bridge',
    'Make it night and add a checkpoint at Star 2', 'Daylight and add a lighthouse with a red roof',
    'Add a guard and increase gravity', 'Add a guard and unlock flying', 'Add a guard and 8 cars and a moon puppy',
    'Make it night and add an island connected by a bridge', 'Add a guard and a walkable platform',
    'Add a guard or a tree', 'Do not add a car and a guard', 'Mach es Nacht und füge keine Wache hinzu',
    'Add a car and remove all enemies', 'Make it night and reset my score', 'What are a guard and a car?',
    'Night and daylight', 'Night and add 6 stars', 'Make it night and add 3 guards and 2 patrols',
    'Add a tree, then do not turn on night mode', 'Add a guard and change the lighting to day or night',
    'Add a tree, then set the scene to night and switch the lighting to daylight',
    'Add a car, a tree, a guard, a star and a house', 'Add a car and a guard and', 'Night and add 1,5 stars',
    'Add a car and a guard ' + 'sk-' + 'sample'.repeat(4), 'Night and add a guard\u200b',
  ]) expect(combinedChatPlan(text), text).toBeNull();
});

test('scan combinations account for every clause before staging a change', async()=>{
  const {combinedScanPlan}=await import('../src/chat-combination.js');
  const spin='Make the toy on my desk spin and launch me up. Put a star above it.';
  expect(combinedScanPlan('Add a house and '+spin).scan).toEqual({query:'toy',action:'challenge',copy:true});
  expect(combinedScanPlan('Lass ihn schneller drehen und mach es Nacht').extras.commands).toEqual(['Night']);
  expect(combinedScanPlan('Make it spin faster and add a guard')).toMatchObject({
    spin:{ name:'it',action:'faster' }, extras:{ commands:['Add a guard'] },
  });
  expect(combinedScanPlan('Füge eine Wache hinzu und lass ihn schneller drehen').extras.commands).toEqual(['Add a guard']);
  expect(combinedScanPlan(spin+' Add a house and an unknownzebra.').extras.models.missing).toEqual(['unknownzebra']);
  for(const text of [spin+' Delete my map.',spin+' Add another jump pad.',
    'Make it spin faster and delete everything',
    'Make it spin faster or add a house','Make it spin faster and make it night?'])
    expect(combinedScanPlan(text),text).toBeFalsy();
});

test('missing assets stay visible and a catalog title is never split into invented additions',()=>{
  const {commands,models} = combinedChatPlan('Add a guard and a house and an unknown animal');
  expect(commands).toEqual(['Add a guard']);
  expect(models.groups).toHaveLength(1);
  expect(models.missing).toEqual(['unknown animal']);
  expect(combinedChatPlan('Add a guard and a flying moon puppy').models.missing).toEqual(['flying moon puppy']);
  expect(combinedChatPlan('Night and a Plaza Table and Chairs').models).toMatchObject({
    groups:[], missing:['plaza table and chairs'], hints:['Plaza Table and Chairs']
  });
  const sides = combinedChatPlan('Night and add a car on the right and plant a tree on the left');
  expect(sides.models.groups.map(g=>g.placement)).toEqual(['right','left']);
});
