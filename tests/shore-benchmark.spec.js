import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseBrief } from '../src/game-brief.js';
import { buildWorld } from '../src/brief-world.js';

// Set AGC_TEST_BUILD to the directory containing the compiled index.html.
// Frame times are diagnostics only. The path and geometry must be repeatable.
const root = process.env.AGC_TEST_BUILD;
const origin = 'https://editor.example.invalid';
test.skip(!root, 'Requires a Vite production build in AGC_TEST_BUILD');
test.use({hasTouch:true,viewport:{width:390,height:780},deviceScaleFactor:1});
test('shore benchmark · complete frames on the safe route',async({page,browser},info)=>{
 const plan=parseBrief('A daytime coast after the rain with palm trees, a fork, wooden bridge on the left, stepping stones on the right, one checkpoint and an exit gate.');
 const {project}=await buildWorld(plan);
 expect(project.objects[0].source.sha256).toBe('3334da7e57dde7d8897de55b5964c87f7cb59458ddb00d9f93423e0e2f9c1599');
 const fixture={name:'shore.agc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))};
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin || !url.pathname.startsWith('/agc/')) return route.abort();
   return route.fulfill({path:join(root,url.pathname.slice(5)||'index.html')});
 });
 // Advance the game at 40 ms per frame. Browser RAF timestamps stay real.
 // Count every WebGL draw on the game canvas, including any secondary pass.
 await page.addInitScript(()=>{
   let t=10;
   performance.now=()=>t;
   window.stepFrame=()=>{t+=40;};
   const p=WebGL2RenderingContext.prototype;
   const stats=window.stats={calls:0,tris:0};
   let gl,ext,q;
   const pending=[],times=[];
   for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
     const native=p[name];
     p[name]=function(...args){
      if(this.canvas.id==='sceneCanvas' && stats.track){
        if(!gl){gl=this;ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');}
        if(!q && ext){q=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,q);}
        stats.calls++;
        if(args[0]===4)stats.tris+=args[name.includes('Arrays')?2:1]*(name.endsWith('Instanced')?args.at(-1):1)/3;
      }
      return native.apply(this,args);
     };
   }
   window.beg=()=>{stats.track=true;stats.calls=stats.tris=0;};
   window.end=()=>{
    stats.track=false;
    if(q){gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q);q=null;}
    if(ext && gl.getParameter(ext.GPU_DISJOINT_EXT)) {stats.disjoint=true;for (const query of pending.splice(0)) gl.deleteQuery(query);times.length=0;}
    while(pending.length && gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
      const query=pending.shift(); times.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);gl.deleteQuery(query);
    }
    return [stats.calls,stats.tris];
   };
   window.results=()=>{
     const i=gl.getExtension('WEBGL_debug_renderer_info');
     const gpu=i?gl.getParameter(i.UNMASKED_RENDERER_WEBGL):'';
     return {buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],path:/SwiftShader|llvmpipe/i.test(gpu)?'software':/metal/i.test(gpu)?'ANGLE Metal':'unknown',timer:!!ext,disjoint:!!stats.disjoint,ms:stats.disjoint ? [] : times};
   };
 });
 await page.goto(origin+'/agc/');
 await expect(page.locator('#tryIslandBtn')).toBeEnabled();
 await page.setInputFiles('#projectInput',fixture);
 await expect(page.locator('#projectStatus')).toContainText('Generated world opened');
 await page.click('#gameBtn');
 const advance=n=>page.evaluate(async steps=>{
   for(let i=0;i<steps;i++){
     window.stepFrame();
     await new Promise(requestAnimationFrame);
   }
 },n);
 await advance(24);
 const frames=[];
 async function shot(name,position,flags){
   await expect(page.locator('#walkTelemetry')).toContainText(position+' · grounded');
   await expect(page.locator('#gameCheckpoint')).toContainText(flags+' / 1');
   await page.screenshot({path:info.outputPath(name+'.png')});
 }
 async function run(k,n) {
   await page.keyboard.down(k);
   frames.push(...await page.evaluate(async n=>{
     const f=()=>new Promise(requestAnimationFrame);
     let prev=await f(), rows=[];
     for(let j=0;j<n;j++){
       window.beg(); window.stepFrame(); const now=await f();
       rows.push([now-prev,...window.end()]);prev=now;
     }
     return rows;
   },n));
   await page.keyboard.up(k);
 }
 await shot('start','0.00, 0.00, -0.00',0);
 await run('w',25);await run('a',30);await run('w',67);await shot('bridge','-3.60, 0.00, -11.03',0);
 await run('w',58);await run('d',30);await run('w',38);await shot('flag','0.00, 0.00, -22.55',1);
 await run('w',53);await shot('finish','0.00, 0.00, -28.93',1);
 await advance(5);
 const metrics={browser:browser.version(),frames,...await page.evaluate(()=>window.results())};
 expect(frames).toHaveLength(301);
 expect(frames.every(([,draws,triangles])=>draws>0 && triangles>0)).toBe(true);
 expect(errors).toEqual([]);
 await writeFile(info.outputPath('frames.json'),JSON.stringify(metrics));
});
