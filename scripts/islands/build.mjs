// Always require a new directory. An earlier kit may contain saved games.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmod, copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {terrainFile} from '../../src/brief-terrain.js';
import {parseProject} from '../../src/project.js';
import {makePlayableHTML} from '../../src/playable-export.js';

const root=fileURLToPath(new URL('../../',import.meta.url));
const output=resolve(process.argv[2] || 'dist/islands');
const editor=join(output,'Editor','agc'), games=join(output,'Spiele');
if (process.env.VITE_AGC_PRIVATE_ORIGIN || process.env.VITE_AGC_PLANNER_URL)
  throw Error('Use a clean environment without a planner for the offline kit.');
const {default:config}=await import('../../vite.config.js');
await mkdir(resolve(output,'..'),{recursive:true});
await mkdir(output);
await mkdir(games);
await build({...config,root,envFile:false,configFile:false,
  define:{'import.meta.env.VITE_AGC_STATIC_KIT':JSON.stringify('1')},
  plugins:config.plugins.filter(p=>!['agc-portable-editor','agc-local-prompt'].includes(p.name)),
  build:{...config.build,outDir:editor,emptyOutDir:false}});
const template=await readFile(join(editor,'assets/agc-playable-template.html'),'utf8');
for (const name of ['Randflug','North']) {
  const text=await readFile(join(root,'examples/islands',name+'.agc'),'utf8');
  const project=parseProject(text);
  const source=project.objects[0].source;
  const bytes=Buffer.from(await terrainFile(source.fileName).arrayBuffer());
  assert.equal(bytes.length,source.byteLength);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256);
  await writeFile(join(games,name+'.agc'),text);
  await writeFile(join(games,name+'.html'),makePlayableHTML(template,text,bytes));
}
for(const file of ['AGC starten.command','Start.md']) {
  await copyFile(join(root,'scripts/islands',file),join(output,file));
}
await chmod(join(output,'AGC starten.command'),0o700);
console.log('Local editor and both playable islands built.');
