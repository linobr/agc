import { fork } from 'node:child_process';
import { isLocalRequest, validPrompt } from './loopback.mjs';
import { textureReady } from './vision/texture.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isReady, runtimePath } from './vision/ready.mjs';
import { readSegmentationAsset } from './segmentation/assets.mjs';

const limit = 16 * 1024 * 1024;
const macApp = process.platform==='darwin' && process.argv[1]?.endsWith('/mac-server.mjs');
const workerNode = () => macApp ? join(runtimePath(),'node') : process.execPath;
const texturePath = '/agc/api/vision/texture';
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const prefix = '/agc/vision/segmentation/';

function imageBytes(s) {
  if (typeof s !== 'string' || !s.startsWith('iVBORw0KGgo') || s.length > 4 * 1024 * 1024) return null;
  const b = Buffer.from(s, 'base64');
  if (b.length < 45 || !b.subarray(0,16).equals(png) ||
      b.readUInt32BE(16) !== 800 || b.readUInt32BE(20) !== 800 ||
      b[24] !== 8 || ![2,6].includes(b[25])) return null;
  return b;
}

// Only the local editor can submit bounded renders. No URLs, GLBs, credentials,
// output paths or package names are accepted by this endpoint.
export function decodeViews(data) {
  if (!data || typeof data.query !== 'string' || data.query.length > 80 ||
      (data.query !== '' && (!validPrompt(data.query) || /[\u0000-\u001f<>]/.test(data.query))) ||
      Object.keys(data).length !== 2 ||
      !Array.isArray(data.images) || !data.images.length || data.images.length > 4) return null;
  const images = data.images.map(imageBytes);
  return images.every(Boolean) ? { query:data.query.trim(), images } : null;
}

async function readViews(req, texture) {
  const type = req.headers['content-type'];
  const bound = texture ? 32 * 1024 * 1024 : limit;
  if (texture && !['image/png','image/jpeg'].includes(type)) return 415;
  if (!texture && !/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) return 415;
  if (Number(req.headers['content-length']) > bound) return 413;
  const parts = [];
  const timer = setTimeout(() => req.destroy(), 15000);
  try {
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn:false })) {
      if ((size += chunk.length) > bound) return 413;
      parts.push(chunk);
    }
    const data = Buffer.concat(parts);
    if (texture) {
      const jpeg = type==='image/jpeg';
      const magic = jpeg ? Buffer.from([255,216,255]) : png;
      if (data.length<24 || !data.subarray(0,magic.length).equals(magic)) return 400;
      return { texture:data, format:jpeg ? 'jpeg' : 'png' };
    }
    return decodeViews(JSON.parse(data.toString('utf8'))) || 400;
  } catch { return 400; }
  finally { clearTimeout(timer); req.resume(); }
}

// Running inference out of process also releases the model weights on cancel,
// failure or completion. Never inherit API keys or arbitrary Node options.
function infer(payload, res) {
  const env = {};
  for (const key of ['HOME','USERPROFILE','SystemRoot','TEMP','TMP','TMPDIR','AGC_VISION_HOME']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return new Promise(resolve => {
    const child = fork(new URL('./scan-inference.mjs', import.meta.url), [], {
      env, execPath:workerNode(), execArgv: [], serialization: 'advanced', stdio: ['ignore','ignore','ignore','ipc'],
    });
    const cancel = () => finish(499);
    const timer = setTimeout(() => finish(504), 180000);
    let done = false;
    function finish(value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      res.off('close', cancel);
      if (child.exitCode === null) child.kill('SIGKILL');
      resolve(value);
    }
    res.once('close', cancel);
    child.once('message', data => {
      if (payload.texture) return finish(Buffer.isBuffer(data) ? data : 422);
      finish(Array.isArray(data) ? data.slice(0, 80) : 503);
    });
    child.once('error', () => finish(503));
    child.once('exit', () => finish(503));
    child.send(payload, error => { if (error) finish(503); });
  });
}

export function visionPath(url) {
  return url === '/agc/api/vision' || url === texturePath || url.startsWith(prefix);
}

export function createVisionHandler() {
  let busy = false;
  return async (req, res) => {
    const send = (status, body = { available:false }) => {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type':'application/json' }).end(JSON.stringify(body));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    if (!isLocalRequest(req)) return send(403);
    if (req.url.startsWith(prefix)) {
      if (req.method !== 'GET') return send(405);
      try {
        const asset = await readSegmentationAsset(req.url.slice(prefix.length));
        if (!asset) return send(404);
        res.writeHead(200, { 'Content-Type':asset.type, 'Content-Length':asset.data.length }).end(asset.data);
      } catch { send(503); }
      return;
    }
    const texture = req.url===texturePath;
    const available = () => (texture ? textureReady() : isReady()) && existsSync(workerNode());
    if (req.method === 'GET') return send(200, { available:available() });
    if (req.method !== 'POST') return send(405);
    if (busy) return send(429);
    busy = true;
    try {
      const payload = await readViews(req,texture);
      if (typeof payload === 'number') return send(payload);
      if (!available()) return send(503);
      if (res.destroyed) return;
      const result = await infer(payload, res);
      if (typeof result === 'number') return send(result);
      if (texture) {
        if (!res.destroyed) res.writeHead(200, { 'Content-Type':req.headers['content-type'], 'Content-Length':result.length }).end(result);
        return;
      }
      send(200, { results:result });
    } catch { send(503); }
    finally { busy = false; }
  };
}
