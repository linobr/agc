import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { models } from './assets.mjs';

export function visionHome() {
  const override = process.env.AGC_VISION_HOME;
  if (override && !isAbsolute(override)) throw new Error('AGC_VISION_HOME must be an absolute directory.');
  return override || join(homedir(), '.agc', 'vision-v1');
}

// The native binaries are platform-specific. Changing a pin creates a fresh
// install instead of modifying another open editor's dependencies.
export function runtimePath() {
  const lock = readFileSync(new URL('./package-lock.json', import.meta.url));
  const version = createHash('sha256').update(lock).digest('hex').slice(0, 16);
  return join(visionHome(), 'runtime-' + process.platform + '-' + process.arch + '-' + version);
}

export const modulePath = dir => join(dir, 'node_modules', '@huggingface', 'transformers', 'dist', 'transformers.node.mjs');

export function assets(names = Object.keys(models)) {
  return names.flatMap(name => {
    const { repo, revision, files } = models[name];
    return Object.entries(files).map(([file, [size, digest]]) => ({
      path: join(visionHome(), 'models', name, file),
      url: 'https://huggingface.co/' + repo + '/resolve/' + revision + '/' + file,
      size, digest,
    }));
  });
}

export function runtimeReady() {
  const dir = runtimePath();
  return statSync(join(dir, '.installed'), { throwIfNoEntry: false })?.isFile() &&
    statSync(modulePath(dir), { throwIfNoEntry: false })?.isFile();
}

// Availability checks never download, import the ML runtime or hash a large
// file. The worker verifies the exact model bytes before loading them.
export function isReady() {
  try {
    return !!runtimeReady() && assets().every(({ path, size }) => statSync(path).size === size);
  } catch { return false; }
}

export async function verified({ path, size, digest }) {
  try {
    if (statSync(path).size !== size) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex') === digest;
  } catch { return false; }
}
