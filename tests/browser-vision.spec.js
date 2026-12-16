import { test, expect } from '@playwright/test';
import { browserVision } from '../scripts/browser-vision.js';
import { cacheName, files } from '../src/browser-vision-cache.js';

test('browser vision ships pinned runtime code, never model weights or remote executables', () => {
  const emitted = [];
  browserVision().generateBundle.call({emitFile(asset) { emitted.push(asset.fileName); }});
  expect(emitted).toEqual([
    'browser-vision/transformers.min.js', 'browser-vision/ort.webgpu.min.mjs',
    'browser-vision/ort-wasm-simd-threaded.asyncify.mjs', 'browser-vision/ort-wasm-simd-threaded.asyncify.wasm',
    'browser-vision/LICENSE.txt',
  ]);
  expect(files.reduce((total,file) => total+file.size,0)).toBe(638105436);
  for (const file of files) {
    expect(file.url).toMatch(/^https:\/\/huggingface\.co\/[\w-]+\/[\w-]+\/resolve\/[0-9a-f]{40}\/[\w./-]+\.(?:onnx|json)$/);
    expect(file.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(file.key).toContain('/'+file.digest+'/');
  }
});

async function start(page,context,intercept) {
  const external = [];
  await page.goto('browser-vision/LICENSE.txt');
  const origin = new URL(page.url()).origin;
  await context.route('**/*', async route => {
    const request = route.request();
    if (new URL(request.url()).origin === origin) return route.continue();
    external.push({url:request.url(),method:request.method(),body:request.postData(),headers:request.headers()});
    return intercept ? intercept(route) : route.abort();
  });
  await page.evaluate(async () => { window.vision = await import('/agc/src/browser-vision.js'); });
  return external;
}

test('fresh setup is opt-in, rejects caller URLs and cancels before transferring image data', async ({page,context}) => {
  const external = await start(page,context);
  const result = await page.evaluate(async () => {
    const {browserVisionSupported,browserVisionReady,installBrowserVision,detectBrowser} = window.vision;
    const controller = new AbortController();
    controller.abort();
    const code = promise => promise.then(() => 'accepted',e => e.name);
    return [
      browserVisionSupported(),await browserVisionReady(),
      await code(installBrowserVision(controller.signal)),
      await code(detectBrowser([{url:'https://example.invalid/private.png'}],'secret')),
      await code(detectBrowser(Array(5).fill({url:'data:image/png;base64,'}),'')),
      await code(detectBrowser([{url:'data:image/png;base64,'}],'secret',controller.signal)),
    ];
  });
  expect(result).toEqual([true,false,'AbortError','Error','Error','AbortError']);
  expect(external).toEqual([]);
});

test('cancelling an active setup stops its worker, releases the lock and clears only AGC files', async ({page,context}) => {
  await start(page,context,route => route.abort());
  const result = await page.evaluate(async name => {
    const v = window.vision;
    const controller = new AbortController();
    const install = v.installBrowserVision(controller.signal,() => controller.abort());
    const busy = v.installBrowserVision().catch(e => e.message);
    const aborted = await install.catch(e => e.name);
    const retry = v.installBrowserVision().catch(e => e.name);
    await v.removeBrowserVision();
    return {busy:await busy,aborted,retry:await retry,cleared:!await caches.has(name)};
  },cacheName);
  expect(result).toEqual({busy:expect.stringContaining('Finish or cancel'),aborted:'AbortError',retry:'AbortError',cleared:true});
});

test('a short or corrupt model never enters the browser cache and requests carry no credentials', async ({page,context}) => {
  const external = await start(page,context,route => route.fulfill({
    status:200,headers:{'Access-Control-Allow-Origin':'*'},body:Buffer.alloc(files[0].size,1),
  }));
  const result = await page.evaluate(async name => {
    const v = window.vision;
    const other = await caches.open('agc-test-unrelated');
    await other.put('/other',new Response('keep'));
    const failure = await v.installBrowserVision().then(() => '',e => e.message);
    const keys = (await (await caches.open(name)).keys()).length;
    await v.removeBrowserVision();
    return {failure,keys,removed:!await caches.has(name),unrelated:!!await other.match('/other')};
  },cacheName);
  expect(result).toEqual({failure:expect.stringContaining('setup failed'),keys:0,removed:true,unrelated:true});
  expect(external.length).toBe(1);
  expect(external[0]).toMatchObject({url:files[0].url,method:'GET',body:null});
  for (const header of ['cookie','authorization','referer']) expect(external[0].headers[header]).toBeUndefined();
});

test('recognition rechecks cached bytes and evicts corruption without any downloads', async ({page,context}) => {
  const external = await start(page,context);
  const result = await page.evaluate(async ({files,name}) => {
    const cache = await caches.open(name);
    for (const f of files) await cache.put(f.key,new Response(new Uint8Array(Math.min(f.size,2048))));
    const canvas = document.createElement('canvas');
    canvas.width=canvas.height=800;
    const v = window.vision;
    const initial = await v.browserVisionReady();
    const message = await v.detectBrowser([{url:canvas.toDataURL()}],'private tree').then(() => '',e => e.message);
    return {initial,message,ready:await v.browserVisionReady()};
  },{files,name:cacheName});
  expect(result).toEqual({initial:true,message:expect.stringContaining('damaged'),ready:false});
  expect(external).toEqual([]);
});

// Optional end-to-end test. Seed an isolated browser profile from a
// previously installed AGC Local cache. No external model access is needed.
if (process.env.AGC_TEST_BROWSER_VISION === '1') test('offline browser workers detect named and discovered props', async ({page,context}) => {
  test.setTimeout(300000);
  const {createServer} = await import('node:http');
  const {createReadStream} = await import('node:fs');
  const {assets,isReady} = await import('../scripts/vision/ready.mjs');
  const {default:sharp} = await import('sharp');
  expect(isReady()).toBe(true);
  const local = new Map(assets().map(file => [file.digest,file]));
  const server = createServer((request,response) => {
    const file = local.get(request.url.slice(1));
    if (request.method !== 'GET' || !file) return response.writeHead(404).end();
    response.writeHead(200,{'Access-Control-Allow-Origin':'*','Content-Length':file.size});
    createReadStream(file.path).pipe(response);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const external = await start(page,context);
  try {
    await page.route(origin+'/**',route => route.continue());
    await page.evaluate(async ({files,name,origin}) => {
      const cache = await caches.open(name);
      for (const f of files) await cache.put(f.key,await fetch(origin+'/'+f.digest));
    },{files,name:cacheName,origin});
  } finally { server.close(); }
  expect(await page.evaluate(() => window.vision.installBrowserVision())).toBe(true);
  const parts = await Promise.all([
    'kenney-furniture-kit-chair-v1.webp','cozy-christmas-tree-v1.webp','kenney-food-kit-carrot-v1.webp',
  ].map(file => sharp('public/previews/'+file).resize({width:264,height:272,fit:'contain'}).png().toBuffer()));
  const canvas = await sharp({create:{width:800,height:800,channels:3,background:'#edeefd'}})
    .composite(parts.map((input,i) => ({input,left:[83,414,270][i],top:[154,86,465][i]}))).png().toBuffer();
  const url = 'data:image/png;base64,' + canvas.toString('base64');
  for (const query of ['christmas tree','']) {
    const hits = await page.evaluate(({url,query}) => window.vision.detectBrowser([{url}],query),{url,query});
    expect(hits.some(h => h.label === 'christmas tree' && h.view === 0 && h.box[0]>.5)).toBe(true);
    if (!query) expect(hits.some(h => h.label === 'carrot')).toBe(true);
  }
  await page.evaluate(() => window.vision.removeBrowserVision());
  expect(await page.evaluate(() => window.vision.browserVisionReady())).toBe(false);
  expect(external).toEqual([]);
});

test('named search and discovery share CLIP, resume separately and respect the confirmed budget',async ({page,context})=>{
  const external=await start(page,context);
  const state=await page.evaluate(async ({files,cacheName})=>{
    const v=window.vision;
    const empty=await v.browserVisionStatus();
    const cache=await caches.open(cacheName);
    // Test only presence checks. Real inference must reverify all bytes.
    for(const file of files) if(file.name!=='florence') await cache.put(file.key,new Response('stub'));
    const named=await v.browserVisionStatus();
    for(const file of files) if(file.name==='florence') await cache.put(file.key,new Response('stub'));
    const full=await v.browserVisionStatus();
    for(const file of files) if(file.name==='dino') await cache.delete(file.key);
    const discovery=await v.browserVisionStatus();
    await v.removeBrowserVision();
    const limit=await v.installBrowserVision(undefined,undefined,'named',discovery.named.missingBytes).catch(e=>e.name);
    const invalid=await v.installBrowserVision(undefined,undefined,'fake').catch(e=>e.name);
    return {empty,named,full,discovery,limit,invalid};
  },{files,cacheName});
  expect(state.empty).toMatchObject({named:{missingBytes:360466220},discover:{missingBytes:433565328}});
  expect(state.named).toMatchObject({named:{ready:true},discover:{ready:false,missingBytes:277639216}});
  expect(state.full).toMatchObject({named:{ready:true},discover:{ready:true}});
  expect(state.discovery).toMatchObject({named:{ready:false,missingBytes:204540108},discover:{ready:true}});
  expect(state.limit).toBe('Error');
  expect(state.invalid).toBe('Error');
  expect(external).toEqual([]);
});

test('only the requested package may be downloaded and retries use that same package',async ({page,context})=>{
  const external=await start(page,context,r=>r.abort());
  for(const purpose of ['discover','named']) {
    const failure=await page.evaluate(key=>window.vision.installBrowserVision(undefined,undefined,key).catch(e=>e.message),purpose);
    expect(failure).toContain('setup failed');
  }
  expect(external.map(req=>req.url)).toEqual(['clip','dino'].map(name=>files.find(file=>file.name===name).url));
});
