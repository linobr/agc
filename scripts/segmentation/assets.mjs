// Only this exact, hash-pinned subset of the optional MediaPipe runtime may
// execute on the editor origin. Never expose arbitrary files under the cache.
import { createHash } from 'node:crypto';
import { readFile, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const runtime = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/';
const wasm = runtime + 'wasm/';
const model = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/';
export const assets = new Map([
  ['vision_bundle.mjs', [runtime, 136993, '55d7ab624fbb70dcc5adc4ae6d7ea9cfcb569139d3dbfbf2b1deafcb966bc0fe']],
  ['vision_wasm_internal.js', [wasm, 322044, 'e7fd9858e8e8f221d9b96eddc11f8e077f263e0b7bbd79d3cbe882b134274f8c']],
  ['vision_wasm_internal.wasm', [wasm, 11153617, '6a5c64584c2ab61c763b6e204afbdbc7ce1caf7f5216187322bca8df94f646bc']],
  ['vision_wasm_nosimd_internal.js', [wasm, 321847, '438d1fe8ff7f4d946025bc211c291543c037d8a3785ed4eee60f1f521b236296']],
  ['vision_wasm_nosimd_internal.wasm', [wasm, 10481398, '8a3092d34c79d3f57e6ba8592105e8a90f6b07c27891ffecd14cca428bfd3e31']],
  ['magic_touch.tflite', [model, 6227884, 'e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25']],
]);

export function segmentationHome() {
  const base = process.env.AGC_VISION_HOME || join(homedir(), '.agc', 'vision-v1');
  if (!isAbsolute(base)) throw Error('AGC_VISION_HOME must be an absolute directory.');
  return join(base, 'segmentation');
}

export function verified(name, bytes) {
  const entry = assets.get(name);
  return !!entry && bytes.length === entry[1] && createHash('sha256').update(bytes).digest('hex') === entry[2];
}

export async function readSegmentationAsset(name) {
  if (!assets.has(name)) return null;
  try {
    const path = join(segmentationHome(), name);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size !== assets.get(name)[1]) return null;
    const data = await readFile(path);
    if (!verified(name, data)) return null;
    const type = name.endsWith('.wasm') ? 'application/wasm'
      : name.endsWith('.tflite') ? 'application/octet-stream' : 'application/javascript';
    return { type, data };
  } catch {
    return null;
  }
}
