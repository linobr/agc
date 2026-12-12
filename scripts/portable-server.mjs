import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { createOpenAiHandler } from './scripts/openai-prompt.mjs';

const handleAi = createOpenAiHandler();
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.agc': 'application/json',
};
// Filled at build time. No request path is ever used for a filesystem read.
const files = new Map();
for (const name of [/* AGC_ASSETS */]) {
  files.set('/agc/' + name, { type: mime[extname(name)], data: readFileSync(new URL('./agc/' + name, import.meta.url)) });
}
files.set('/agc/', files.get('/agc/index.html'));
files.set('/agc/play/example/', files.get('/agc/play/example/index.html'));

const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  const host = '127.0.0.1:' + req.socket.localPort;
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
    return res.writeHead(403).end();
  if (req.url === '/agc/api/openai') return handleAi(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  if (req.url === '/agc/api/game-prompt')
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"available":false}');
  const file = files.get(req.url);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.data.length }).end(file.data);
});
server.listen(0, '127.0.0.1', () => {
  console.log('Open http://127.0.0.1:' + server.address().port + '/agc/ in your browser. Press Ctrl+C to stop.');
});
