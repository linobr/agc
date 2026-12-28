import {defineConfig} from '@playwright/test';
import {resolve,join} from 'node:path';
import {accessSync} from 'node:fs';

const kit=resolve(process.env.AGC_ISLAND_KIT || 'dist/islands');
process.env.AGC_ISLAND_KIT=kit;
process.env.AGC_TEST_BUILD=join(kit,'Editor','agc');
for(const name of ['Editor/agc/index.html','Spiele/North.html','Spiele/Randflug.html'])
  accessSync(join(kit,name));

export default defineConfig({
  testDir:'./tests', testMatch:['island-kit.pw.js','surface-rules.spec.js','brief-delivery.spec.js'],
  grep:/island kit ·|mixed crystals ·/, workers:1, timeout:120000, reporter:'list',
  use:{offline:true,serviceWorkers:'block',screenshot:'only-on-failure',
    viewport:{width:1440,height:900},
    launchOptions:{proxy:{server:'http://127.0.0.1:1'},
      args:['--disable-background-networking','--disable-component-update','--use-gl=angle',
        process.platform==='darwin'?'--use-angle=metal':'--use-angle=swiftshader',
        '--enable-gpu','--enable-webgl','--ignore-gpu-blocklist']}},
});
