// Copy only the pin-checked production build and the planner's small Node closure.
// Never merge a new build into an existing directory or mark it ready here.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const [input,dest,origin]=process.argv.slice(2);
if (!input || !dest || !origin?.startsWith('https://') || new URL(origin).origin!==origin)
  throw Error('Specify a fresh private build directory, an empty destination path and the expected HTTPS origin.');
const dist=resolve(input), target=resolve(dest);
process.umask(0o077);
mkdirSync(target,{mode:0o700});
const tracked=new Map(execFileSync('git',['ls-files','-s','-z','public/'],{cwd:root,encoding:'utf8'})
  .split('\0').filter(Boolean).map(row=>{
    const [meta,name]=row.split('\t');
    const [mode,digest,stage]=meta.split(' ');
    if(mode!=='100644' || stage!=='0') throw Error('Unresolved or non-regular public file');
    return [name.slice('public/'.length),digest];
  }));
const generated=new Set([
  'index.html','editor-version.json','assets/agc-playable-template.html','play/example/index.html',
  'basis/LICENSE.txt','basis/basis_transcoder.js','basis/basis_transcoder.wasm',
  'browser-vision/LICENSE.txt','browser-vision/ort-wasm-simd-threaded.asyncify.mjs',
  'browser-vision/ort-wasm-simd-threaded.asyncify.wasm','browser-vision/ort.webgpu.min.mjs','browser-vision/transformers.min.js',
  ...['LICENSE.txt','vision_bundle.mjs','vision_wasm_internal.js','vision_wasm_internal.wasm',
    'vision_wasm_nosimd_internal.js','vision_wasm_nosimd_internal.wasm'].map(n=>'cutout/0.10.35/'+n),
]);
const entry=JSON.parse(readFileSync(join(dist,'editor-version.json'),'utf8'))['index.html'];
for(const name of [entry.file,...entry.css,...entry.assets]) {
  if(!/^assets\/(?:index|(?:model-import|browser-texture|browser-vision|scan-analysis)\.worker)-[\w-]+\.(js|css)$/.test(name))
    throw Error('Unexpected generated bundle name');
  generated.add(name);
}
function safeBytes(base,name) {
  const source=join(base,name);
  if(!lstatSync(source).isFile()) throw Error('Refusing non-regular file');
  const bytes=readFileSync(source);
  if(/(?:^|[^\w])sk-(?:proj-|svcacct-)?[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\/Users\/|\/Volumes\/|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/.test(bytes.toString('latin1')))
    throw Error('Unexpected sensitive marker in '+name);
  return bytes;
}
let count=0;
function output(path,data) {
  const out=join(target,path);
  mkdirSync(join(out,'..'),{recursive:true,mode:0o700});
  writeFileSync(out,data,{flag:'wx',mode:0o600});
  count++;
}
function visit(base='') {
  const here=join(dist,base);
  if(!lstatSync(here).isDirectory()) throw Error('Invalid build directory');
  for(const entry of readdirSync(here,{withFileTypes:true})) {
    if(entry.name.startsWith('.') || entry.name==='node_modules') throw Error('Unexpected build metadata');
    const name=join(base,entry.name);
    if(entry.isDirectory()) { visit(name);continue; }
    if(!generated.delete(name) && !tracked.has(name)) throw Error('Unapproved file '+name);
    const bytes=safeBytes(dist,name);
    if(tracked.has(name)) {
      const digest=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      if(digest!==tracked.get(name)) throw Error('Unverified public asset '+name);
      tracked.delete(name);
    }
    output('dist/'+name,bytes);
  }
}
visit();
if(generated.size || tracked.size) throw Error('Incomplete build');
if(!readFileSync(join(target,'dist',entry.file),'utf8').includes(origin) ||
   !readFileSync(join(target,'dist/index.html'),'utf8').replaceAll('&#39;',"'").includes("connect-src 'self' data: blob:;"))
  throw Error('Private origin or connection policy missing');
for(const path of ['scripts/web-planner.mjs','src/web-planner.js','src/key-checks.mjs'])
  output('server/'+path,safeBytes(root,path));
output('server/package.json',JSON.stringify({name:'agc-private-planner',private:true,type:'module',
  engines:{node:'>=22'},scripts:{start:'node scripts/web-planner.mjs --private'}},null,2)+'\n');
console.log(count+' files staged. Verify the package and add handoff and readiness separately.');
