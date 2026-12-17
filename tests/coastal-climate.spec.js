import { test, expect } from '@playwright/test';
import { Vector3 } from 'three';
import { daylight, detailLevel, climate } from '../src/coastal-climate.js';
import { coastalLife } from '../src/coastal-life.js';
import { graniteMaterial, trailMaterial } from '../src/coastal-materials.js';
import { headland } from '../src/coastal-ground.js';
import { shoreline, tidalProfile } from '../src/coastal-shore.js';
import { DEFAULT_PRESENTATION, validatePresentation } from '../src/scan-cleanup.js';
import { analyzeWalk, WalkPlayer } from '../src/walk.js';
import { floorMesh, scanEntries } from './walk-fixtures.js';

test('a cycle returns to the original sun, honours moonlight and keeps still night lighting cached', () => {
  for (const night of [true,false]) {
    const sun=new Vector3();
    const a=climate({time:'cycle', night, sun, size:12, landing:16, shadowSize:1024});
    const start=sun.clone();
    expect(a.update(0).dark).toBe(+night);
    expect(a.update(30).amber).toBeGreaterThan(.9);
    expect(a.update(60).dark).toBe(1-Number(night));
    expect(a.update(120).dark).toBe(+night);
    expect(sun.distanceTo(start)).toBeLessThan(1e-5);
    for(let i=0;i<120;i++) {
      a.update(i);
      expect(sun.y).toBeGreaterThan(0);
    }
  }
  const fixed=climate({sun:new Vector3(),night:true,size:5,shadowSize:512,landing:0});
  fixed.key.shadow.needsUpdate=false;
  expect(fixed.update(640)).toEqual({dark:1,amber:0});
  expect(fixed.key.shadow.needsUpdate).toBe(false);
  expect(daylight(0,'sunset',false)).toEqual(daylight(60,'sunset',true));
});

test('island settings are optional, bounded and never override a software renderer', () => {
  const base=DEFAULT_PRESENTATION;
  expect(validatePresentation({...base,coastTime:'fixed',coastQuality:'auto',coastWeather:'clear'})).toEqual(base);
  for (const bad of [{coastWeather:'snow'},{coastTime:null},{coastQuality:3}])
    expect(()=>validatePresentation({...base,...bad})).toThrow(/atmosphere/);
  expect(detailLevel('auto',true,false)).toMatchObject({mobile:true,low:false});
  expect(detailLevel('low',false,false).pixels).toBeLessThan(detailLevel('medium',false,false).pixels);
  expect(detailLevel('high',false,false).shadowSize).toBeLessThan(detailLevel('ultra',false,false).shadowSize);
  expect(detailLevel('ultra',false,true)).toMatchObject({mobile:true,ultra:false,pixels:512*288});
  const rain=coastalLife({weather:'rain',mobile:true,landing:11});
  const drops=rain.children.find(o=>o.isLineSegments);
  rain.userData.update(3,{dark:0},true);
  expect(drops.visible).toBe(false);
  rain.userData.update(4,{dark:0},false);
  expect(drops.visible).toBe(true);
});

test('irregular shore, shelf and spray stay outside the deck and walkable square', () => {
  for(const size of [5,12]) {
    const line=tidalProfile(size);
    let worst=0;
    for(let i=0;i<line.length;i++){
      const a=2*Math.PI*(i+.5)/line.length;
      worst=Math.max(worst,Math.abs(shoreline(a,size/2)-line[i]*16/255));
    }
    expect(worst).toBeLessThan(.032);
    for(const tier of [{mobile:true},{software:true,mobile:true},{ultra:true},{}]) {
      const geo=headland({size,level:-1.42,...tier});
      const pos=geo.attributes.position;
      expect(geo.attributes.normal.array.every(Number.isFinite)).toBe(true);
      let room=Infinity, deck=Infinity;
      for(let j=0;j<pos.count;j++){
        const x=Math.abs(pos.getX(j)),z=pos.getZ(j);
        if (pos.getY(j)>.001) {
          room=Math.min(room,Math.max(x,Math.abs(z))-size/2);
          if (z>size/2) deck=Math.min(deck,x);
        }
      }
      expect(room).toBeGreaterThanOrEqual(0);
      expect(deck).toBeGreaterThan(1);
    }
  }
});

test('relief maps align with the albedo and the lighter fallback avoids the detail textures', () => {
  const opts={size:5,mobile:true,props:[{x:1.5,z:-1,radius:.6}]};
  for(const build of [trailMaterial,graniteMaterial]) {
    const a=build(opts), b=build({...opts,software:true});
    expect(a.map.image.width).toBe(a.normalMap.image.width);
    expect(a.aoMap).toBe(a.roughnessMap);
    expect(a.normalMap.image.data.some((v,i)=>i%4===0&&Math.abs(v-128)>8)).toBe(true);
    expect(b.normalMap).toBeNull();
    expect(b.roughnessMap).toBeNull();
  }
});

test('sprint is optional, bounded and leaves walking at its authored speed', () => {
  const data=analyzeWalk(scanEntries(floorMesh(24,24)));
  const player=new WalkPlayer(data);
  for(let i=0;i<120;i++) player.step(1/120);
  const x=player.position.x;
  for(let i=0;i<120;i++) player.step(1/120,1);
  expect(player.position.x-x).toBeCloseTo(3,4);
  for(let i=0;i<120;i++) player.step(1/120,-1,0,false,true);
  expect(player.position.x-x).toBeCloseTo(-1.65,4);
  expect(player.grounded).toBe(true);
});

test('atmosphere commands can be applied locally, edited in View and undone', async ({page})=>{
  const posts=[];
  await page.route('**/api/**',route=>{
    if(route.request().method()!=='GET') posts.push(route.request().method());
    return route.fulfill({json:{available:false}});
  });
  await page.goto('./');
  await page.click('#tryIslandBtn');
  await expect(page.locator('#playState')).toHaveText('Ready to play');
  for(const [text,id,expected] of [['Set the island to sunset','#coastTime','sunset'],['Make it rain','#coastWeather','rain']]){
    await page.fill('#gamePrompt',text);
    await page.press('#gamePrompt','Enter');
    await expect(page.locator('#promptStatus')).toContainText('islands with a bridge');
    await page.click('#applyPrompt');
    await expect(page.locator(id)).toHaveValue(expected);
  }
  await page.click('#undoPrompt');
  await expect(page.locator('#coastTime')).toHaveValue('sunset');
  await expect(page.locator('#coastWeather')).toHaveValue('clear');
  await page.click('#advancedTab');
  await page.click('[data-panel=viewPanel]');
  await page.selectOption('#coastQuality','low');
  await page.selectOption('#lightingMode','neutral');
  await expect(page.locator('#coastWeather')).toBeDisabled();
  await page.selectOption('#lightingMode','studio');
  await expect(page.locator('#coastTime')).toHaveValue('sunset');
  await expect(page.locator('#coastQuality')).toHaveValue('low');
  expect(posts).toEqual([]);
});
