// The public editor loads executable files only from its own origin. Source
// them from the locked npm dependency at build time, never a remote CDN.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { assets, verified } from './segmentation/assets.mjs';
import { cutoutPath, cutoutModel } from '../src/browser-cutout.js';

const require = createRequire(import.meta.url);

function runtime() {
  const dir = dirname(require.resolve('@mediapipe/tasks-vision'));
  const files = new Map();
  for (const [name, [base, size, hash]] of assets) {
    if (name === 'magic_touch.tflite') {
      if (base + name !== cutoutModel.url || size !== cutoutModel.bytes || hash !== cutoutModel.hash)
        throw Error('The two scan editors must use the same pinned Magic Touch model.');
      continue;
    }
    const path = name === 'vision_bundle.mjs' ? join(dir, name) : join(dir, 'wasm', name);
    const source = readFileSync(path);
    if (!verified(name, source)) throw Error('MediaPipe integrity check failed for ' + name);
    files.set(cutoutPath + name, source);
  }
  files.set(cutoutPath + 'LICENSE.txt', readFileSync(new URL('./browser-cutout.LICENSE.txt', import.meta.url)));
  return files;
}

export function browserCutout() {
  return {
    name: 'agc-browser-cutout',
    configureServer(server) {
      // Serve the exact same bytes in dev, without Vite transforming vendor JS.
      let files;
      const base = server.config.base;
      server.middlewares.use((req, res, next) => {
        if (!req.url.startsWith(base + cutoutPath)) return next();
        files ??= runtime();
        const data = files.get(req.url.slice(base.length));
        if (!data) return res.writeHead(404).end();
        if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
        const type = req.url.endsWith('.wasm') ? 'application/wasm'
          : req.url.endsWith('.txt') ? 'text/plain' : 'application/javascript';
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : data);
      });
    },
    generateBundle() {
      for (const [fileName, source] of runtime()) this.emitFile({type:'asset', fileName, source});
    },
  };
}
