// Ship the decoder from the pinned Three.js dependency. The editor only
// requests it for a confirmed model. A playable HTML needs no remote code.
import { staticBasis } from './basis-bindings.mjs';
import { readFileSync } from 'node:fs';

const binary = 'basis/basis_transcoder.wasm';
const wrapper = 'basis/basis_transcoder.js';
const files = new Map([binary, wrapper].map(name => [
  name, readFileSync(new URL('../node_modules/three/examples/jsm/libs/' + name, import.meta.url)),
]));
files.set(wrapper, staticBasis(files.get(wrapper)));
files.set('basis/LICENSE.txt', readFileSync(new URL('basis.LICENSE.txt', import.meta.url)));

export function embedBasis(script) {
  for (const name of [binary, wrapper]) {
    if (!script.includes(name)) throw Error('Missing texture decoder in the playable runtime: ' + name);
    const type = name === binary ? 'application/wasm' : 'text/javascript';
    script = script.replaceAll(name, 'data:' + type + ';base64,' + files.get(name).toString('base64'));
  }
  return script;
}

export function basisRuntime() {
  return {
    name: 'agc-basis-runtime',
    configureServer(server) {
      const base = server.config.base;
      server.middlewares.use((req, res, next) => {
        const file = req.url.startsWith(base) && req.url.slice(base.length);
        if (!files.has(file)) return next();
        if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
        const type = file === binary ? 'application/wasm' : file === wrapper ? 'text/javascript' : 'text/plain';
        res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : files.get(file));
      });
    },
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
