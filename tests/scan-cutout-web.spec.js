import { expect, test } from '@playwright/test';
import { cutoutModel, cutoutPath } from '../src/browser-cutout.js';
import { assets, verified } from '../scripts/segmentation/assets.mjs';

test('web cutout scripts and both WASM variants match the local runtime exactly',async ({request})=>{
  for (const [name] of assets) {
    const response = await request.get('/agc/'+cutoutPath+name);
    if (name === 'magic_touch.tflite') {
      expect(response.status()).toBe(404);
      continue;
    }
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain(name.endsWith('.wasm') ? 'application/wasm' : 'javascript');
    expect(verified(name,await response.body())).toBe(true);
  }
  const license = await request.get('/agc/'+cutoutPath+'LICENSE.txt');
  expect(await license.text()).toContain('Apache License');
});

test('browser item model is opt-in, cancellable and rejects corrupt data without sending any user content',async ({page})=>{
  const calls=[];
  await page.route(cutoutModel.url,route=>{
    const r=route.request();
    calls.push({method:r.method(),body:r.postData(),referer:r.headers().referer,cookie:r.headers().cookie});
    // Full-length, same-shape corruption must fail the digest check too.
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},body:Buffer.alloc(cutoutModel.bytes+calls.length-1,0)});
  });
  await page.route('**/agc/cutout-test',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>cutout test</title>'}));
  await page.goto('./cutout-test');
  const cancelled=await page.evaluate(async()=>{
    const api = await import('./src/browser-cutout.js');
    return api.prepareBrowserCutout(AbortSignal.abort()).catch(error=>error.name);
  });
  expect(cancelled).toBe('AbortError');
  expect(calls).toHaveLength(0);
  for (let i=0;i<2;i++) {
    const result=await page.evaluate(async()=>{
      const api = await import('./src/browser-cutout.js');
      const error = await api.prepareBrowserCutout().catch(e=>e.message);
      const ready = await api.browserCutoutReady();
      await api.clearBrowserCutout();
      return {error,ready};
    });
    expect(result.error).toMatch(/verification failed/);
    expect(result.ready).toBe(false);
  }
  expect(calls).toEqual(Array(2).fill({method:'GET',body:null,referer:undefined,cookie:undefined}));
});
