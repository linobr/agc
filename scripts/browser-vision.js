import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// These optional files stay off the editor's initial request path. Serve
// the same bytes in development and production. No CDN executable code.
const assets = [
  ['@huggingface/transformers', 'transformers.min.js', '8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb'],
  ['onnxruntime-web', 'ort.webgpu.min.mjs', '5dd65363be87d182ce0617665489cab4b78359cea9f04d813b2a423c9be651a1'],
  ['onnxruntime-web', 'ort-wasm-simd-threaded.asyncify.mjs', '0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611'],
  ['onnxruntime-web', 'ort-wasm-simd-threaded.asyncify.wasm', '49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082'],
];
const read = path => readFileSync(new URL('../node_modules/' + path, import.meta.url));
const notice = `ONNX Runtime Web
Copyright (c) Microsoft Corporation. All rights reserved.
Licensed under the MIT License.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

function files() {
  const data = new Map(assets.map(([pkg, name, hash]) => {
    const source = read(pkg + '/dist/' + name);
    if (createHash('sha256').update(source).digest('hex') !== hash)
      throw Error('Unexpected browser vision dependency ' + name);
    return [name, source];
  }));
  const licenses = ['@huggingface/transformers', '@huggingface/jinja', '@huggingface/tokenizers']
    .map(pkg => pkg + '\n' + read(pkg + '/LICENSE').toString().trim());
  data.set('LICENSE.txt', Buffer.from([notice, ...licenses].join('\n\n')));
  return data;
}

export function browserVision() {
  return {
    name:'agc-browser-vision',
    generateBundle() {
      for (const [name,source] of files()) this.emitFile({ type:'asset', fileName:'browser-vision/' + name, source });
    },
    configureServer(server) {
      let data;
      server.middlewares.use((req,res,next) => {
        const path = req.url?.split('?')[0] ?? '';
        const prefix = server.config.base + 'browser-vision/';
        if (!path.startsWith(prefix)) return next();
        data ??= files();
        const file = data.get(path.slice(prefix.length));
        if (!file) return next();
        res.setHeader('Content-Type', path.endsWith('.wasm') ? 'application/wasm'
          : path.endsWith('.txt') ? 'text/plain' : 'text/javascript');
        res.end(file);
      });
    },
  };
}
