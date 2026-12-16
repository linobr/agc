import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { createOpenAiHandler } from './scripts/openai-prompt.mjs';

if (Number.parseInt(process.versions.node, 10) < 22) {
  console.error('AGC needs Node.js 22 or newer. Install it from https://nodejs.org/ and start AGC again.');
  process.exit(1);
}

import { createVisionHandler, visionPath } from './scripts/scan-vision.mjs';

const handleAi = createOpenAiHandler();
const handleVision = createVisionHandler();
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.agc': 'application/json',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.wasm': 'application/wasm', '.mjs': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.avif': 'image/avif', '.svg': 'image/svg+xml',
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
  if (visionPath(req.url)) return handleVision(req, res);
  if (req.url === '/agc/api/openai') return handleAi(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  if (req.url === '/agc/api/game-prompt')
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"available":false}');
  const file = files.get(req.url);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.data.length }).end(file.data);
});
function openBrowser(url) {
  // Only the fixed loopback URL from our own listening socket is passed to the OS.
  const [program, args] = process.platform === 'darwin' ? ['/usr/bin/open', [url]]
    : process.platform === 'win32'
      ? [join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/c', 'start', '', url]]
      : ['xdg-open', [url]];
  const child = spawn(program, args, { stdio: 'ignore', windowsHide: true });
  const manual = () => console.warn('Please open the local link above in your browser.');
  child.once('error', manual);
  child.once('exit', code => { if (code !== 0) manual(); });
  child.unref();
}

let temporary = false;
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && !temporary) {
    temporary = true;
    console.warn('The usual AGC address is busy. This session will use a temporary address with separate drafts and preferences.');
    server.listen(0, '127.0.0.1');
    return;
  }
  console.error('AGC could not start its local server. Check local network permissions and try again.');
  process.exitCode = 1;
});
server.once('listening', () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/agc/';
  console.log('Open ' + url + ' in your browser. Press Ctrl+C to stop.');
  if (process.env.AGC_NO_BROWSER !== '1' && process.argv.slice(2).includes('--open')) openBrowser(url);
});
server.listen(41683, '127.0.0.1');
