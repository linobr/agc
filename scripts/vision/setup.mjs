// Explicit opt-in CLI only. The server and inference worker never import this file.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { assets, isReady, modulePath, runtimePath, runtimeReady, verified, visionHome } from './ready.mjs';

function installPackages(dir) {
  // npm.cmd cannot be launched with execFile on Windows. Run its CLI with
  // Node directly. On Unix invoke npm through PATH without a shell.
  const flags = ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--include=optional'];
  const options = { cwd: dir, stdio: 'inherit', windowsHide: true };
  if (process.platform !== 'win32') return execFileSync('npm', flags, options);
  const paths = [dirname(process.execPath), ...(process.env.PATH || '').split(delimiter).filter(isAbsolute)];
  const npm = paths.map(p => join(p, 'node_modules', 'npm', 'bin', 'npm-cli.js')).find(existsSync);
  if (!npm) throw new Error('Install Node.js 22+ with npm first.');
  execFileSync(process.execPath, [npm, ...flags], options);
}

async function runtime() {
  const dest = runtimePath();
  if (runtimeReady()) return;
  const dir = await mkdtemp(join(visionHome(), 'install-'));
  try {
    for (const name of ['package.json', 'package-lock.json']) {
      await copyFile(new URL(name, import.meta.url), join(dir, name));
    }
    installPackages(dir);
    // Test loading the native libraries before downloading hundreds of MB.
    // The child must exit before Windows can move the installed DLLs.
    execFileSync(process.execPath, ['--input-type=module', '-e', 'await import(process.argv[1])',
      pathToFileURL(modulePath(dir)).href], { stdio:'inherit', windowsHide:true });
    await writeFile(join(dir, '.installed'), 'AGC vision runtime\n');
    if (runtimeReady()) return;
    if (existsSync(dest)) await rename(dest, dest + '.incomplete-' + randomUUID());
    await rename(dir, dest);
  } finally { await rm(dir, { force: true, recursive: true }); }
}

async function download(asset) {
  if (await verified(asset)) return;
  const { path, url, digest, size } = asset;
  console.log('Downloading', url.slice('https://huggingface.co/'.length).replace(/\/resolve\/[a-f0-9]+\//, '/'));
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const file = path + '.' + randomUUID() + '.part';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(900000), credentials: 'omit' });
    if (!response.ok || !response.body || !response.url.startsWith('https://')) {
      throw new Error('Model download failed (HTTP ' + response.status + ').');
    }
    let bytes = 0;
    const hash = createHash('sha256');
    await pipeline(response.body, async function* (stream) {
      for await (const chunk of stream) {
        bytes += chunk.byteLength;
        if (bytes > size) throw new Error('Model exceeds its expected size.');
        hash.update(chunk);
        yield chunk;
      }
    }, createWriteStream(file, { flags: 'wx', mode: 0o600 }));
    if (bytes !== size || hash.digest('hex') !== digest) throw new Error('Model checksum mismatch.');
    await rename(file, path);
  } finally { await rm(file, { force: true }); }
}

async function setup() {
  if (Number.parseInt(process.versions.node, 10) < 22) throw new Error('Install Node.js 22+ with npm first.');
  console.log('AGC Local vision · Installing the CPU runtime and about 667 MB of models and tools.');
  await mkdir(visionHome(), { recursive: true, mode: 0o700 });
  await runtime();
  for (const asset of assets()) await download(asset);
  if (!isReady()) throw new Error('Vision files are incomplete.');
  if (process.platform==='darwin') {
    // The hardened Mac app cannot load third-party native libraries in its
    // bundled server. Start only the optional worker with the Node installation
    // that passed the setup check. No change to the app's signing entitlements.
    const worker = join(runtimePath(),'node');
    const temp = worker + '.' + randomUUID();
    try {
      await symlink(process.execPath,temp);
      execFileSync(temp,['--input-type=module','-e','await import(process.argv[1])',
        pathToFileURL(modulePath(runtimePath())).href],{stdio:'inherit'});
      await rename(temp,worker);
    } finally { await rm(temp,{force:true}); }
  }
  console.log('Object recognition is ready.');
  if (existsSync(new URL('../segmentation/setup.mjs', import.meta.url))) {
    const { setupSegmentation } = await import('../segmentation/setup.mjs');
    await setupSegmentation();
  } else console.warn('No segmentation installer in this copy. Only recognition is available.');
  const texture = new URL('./texture.mjs', import.meta.url);
  if (existsSync(texture)) execFileSync(process.execPath,[fileURLToPath(texture),'--install'],{stdio:'inherit'});
}

setup().catch(error => {
  console.error('Vision setup failed.', error.code === 'ENOENT' && error.syscall?.includes('npm')
    ? 'Install Node.js 22+ with npm first.' : error.message);
  console.error('Run node scripts/vision/setup.mjs again to resume. Already verified files will be reused.');
  process.exitCode = 1;
});
