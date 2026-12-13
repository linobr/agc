// Bundle the existing portable build for macOS. Only --release submits to Apple.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const src = join(root, 'scripts/mac');
const output = join(root, 'build/mac');
const cache = join(output, 'cache');
const archive = join(root, 'dist/agc-local.zip');
const release = process.argv[2] === '--release';
if (process.platform !== 'darwin') throw Error('Build the Mac app on macOS 14+ with Xcode Command Line Tools.');
if (process.argv.length !== (release ? 3 : 2)) throw Error('Usage: node scripts/build-mac.mjs [--release]');
if (!existsSync(archive)) throw Error('Run npm run build first.');
const identity = release ? process.env.AGC_MAC_IDENTITY : '-';
const profile = process.env.AGC_MAC_NOTARY_PROFILE;
if (release && (!identity?.startsWith('Developer ID Application: ') || !profile))
  throw Error('A release needs AGC_MAC_IDENTITY and AGC_MAC_NOTARY_PROFILE. See docs/MAC.md.');
const run = (tool, ...args) => execFileSync('/usr/bin/' + tool, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const sign = (...args) => run('codesign', '--force', '--options', 'runtime', '--sign', identity,
  ...(release ? ['--timestamp'] : []), ...args);
const pack = (app, path) => run('ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', app, path);

// https://nodejs.org/dist/v24.24.0/SHASUMS256.txt. Verify cached files too.
const version = 'v24.24.0';
const runtimeHashes = {
  arm64: 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
  x64: '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272',
};
mkdirSync(cache, { recursive: true });
const stage = mkdtempSync(join(output, 'package-'));
const app = join(stage, 'AGC Local.app');
const contents = join(app, 'Contents');
const resources = join(contents, 'Resources');
const appVersion = JSON.parse(readFileSync(join(root, 'package.json'))).version;
const zip = release ? 'agc-local-mac.zip' : 'agc-local-mac-dev.zip';

function runtime(arch) {
  const folder = 'node-' + version + '-darwin-' + arch;
  const name = folder + '.tar.gz';
  const file = join(cache, name);
  const download = join(stage, name);
  const source = existsSync(file) ? file : download;
  if (source === download) run('curl', '--fail', '--silent', '--show-error', '--max-time', '180',
    '--retry', '2', '--output', download, 'https://nodejs.org/dist/' + version + '/' + name);
  if (createHash('sha256').update(readFileSync(source)).digest('hex') !== runtimeHashes[arch])
    throw Error('Unexpected SHA-256 for ' + name + '. Remove the invalid cache entry and check the official release.');
  if (source === download) renameSync(download, file);
  run('tar', '-xzf', file, '-C', stage, folder + '/bin/node', folder + '/LICENSE');
  const binary = join(stage, folder, 'bin/node');
  run('codesign', '--verify', '--strict', binary);
  if (arch === 'arm64') copyFileSync(join(stage, folder, 'LICENSE'), join(resources, 'Node-LICENSE.txt'));
  // V8 on Intel uses executable memory without MAP_JIT. Limit that entitlement
  // to the Intel helper slice. The native launcher gets no runtime exceptions.
  const key = arch === 'arm64' ? 'allow-jit' : 'allow-unsigned-executable-memory';
  const entitlements = join(stage, arch + '.plist');
  writeFileSync(entitlements, '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>' +
    '<key>com.apple.security.cs.' + key + '</key><true/></dict></plist>');
  sign('--entitlements', entitlements, '--identifier', 'io.github.linobr.agc.local.node', binary);
  return binary;
}

function compile(arch) {
  const binary = join(stage, 'Launcher-' + arch);
  run('xcrun', 'swiftc', '-swift-version', '5', '-parse-as-library', '-target', arch + '-apple-macosx14.0', '-O',
    join(src, 'Launcher.swift'), '-o', binary);
  return binary;
}

function makeIcon() {
  const set = join(stage, 'AGC.iconset');
  mkdirSync(set);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const px = String(size * scale);
      const path = join(set, 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png');
      execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-z', px, px, join(src, 'icon.svg'), '--out', path]);
    }
  }
  run('iconutil', '-c', 'icns', set, '-o', join(resources, 'AGC.icns'));
}

try {
  for (const name of ['Resources', 'MacOS', 'Helpers']) mkdirSync(join(contents, name), { recursive: true });
  const info = join(contents, 'Info.plist');
  writeFileSync(info, readFileSync(join(src, 'Info.plist'), 'utf8').replaceAll('AGC_VERSION', appVersion));
  run('plutil', '-lint', info);
  run('unzip', '-q', archive, 'agc.mjs', 'agc/*', 'src/*', 'scripts/*', 'LICENSE', '-d', resources);
  copyFileSync(join(src, 'mac-server.mjs'), join(resources, 'mac-server.mjs'));
  makeIcon();
  run('lipo', '-create', runtime('arm64'), runtime('x64'), '-output', join(contents, 'Helpers/node'));
  run('lipo', '-create', compile('arm64'), compile('x86_64'), '-output', join(contents, 'MacOS/AGC Local'));
  sign(app);
  run('codesign', '--verify', '--strict', '--deep', '--all-architectures', app);
  if (release) {
    const submission = join(stage, 'submission.zip');
    pack(app, submission);
    const result = JSON.parse(execFileSync('/usr/bin/xcrun', ['notarytool', 'submit', submission,
      '--keychain-profile', profile, '--wait', '--output-format', 'json'], { encoding: 'utf8' }));
    if (result.status !== 'Accepted') throw Error('Apple did not accept the build. Check notary submission ' + result.id);
    run('xcrun', 'stapler', 'staple', app);
    run('xcrun', 'stapler', 'validate', app);
    execFileSync('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose', app], { stdio: 'inherit' });
  }
  pack(app, join(stage, zip));
  rmSync(join(output, 'AGC Local.app'), { recursive: true, force: true });
  renameSync(app, join(output, 'AGC Local.app'));
  renameSync(join(stage, zip), join(output, zip));
  console.log((release ? 'Notarized' : 'Local test only, do not distribute') + ' · build/mac/' + zip);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
