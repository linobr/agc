import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const instructions = `AGC local editor

1. Install Node.js 22 or newer from https://nodejs.org/ if needed.
2. Extract this entire ZIP and open a terminal in the extracted folder.
3. Run node agc.mjs and open the local link it prints.
4. Choose OpenAI to use your own API key or skip it to use commands.

Keep the terminal open while editing. Save your project and press Ctrl+C
in the terminal to stop. No npm install is needed. Never put a key in a file
in this folder or share one with another person.
`;

// Small ZIP32 archive with fixed ASCII names and one central record per file.
// Node's zlib handles compression and CRCs without external programs.
function zip(entries) {
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const packed = deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12); // 1980-01-01
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4);
    central.writeUInt32LE(offset, 42);
    const path = Buffer.from(name);
    parts.push(local, path, packed);
    directory.push(central, path);
    offset += local.length + path.length + packed.length;
  }
  const records = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(records.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, records, end]);
}

export function portableEditor() {
  return {
    name: 'agc-portable-editor',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      // Only ship editor files from this build and the known public example.
      const assets = [
        'index.html', 'examples/pine-island.agc', 'examples/pine-island.glb',
        'assets/agc-playable-template.html', 'play/example/index.html',
        ...Object.keys(bundle).filter(name => /^assets\/(?:index|scan-analysis\.worker)-[\w-]+\.(?:js|css)$/.test(name)).sort(),
      ];
      const server = read('scripts/portable-server.mjs').toString()
        .replace('[/* AGC_ASSETS */]', JSON.stringify(assets));
      const entries = [
        ['README.txt', Buffer.from(instructions)], ['agc.mjs', Buffer.from(server)],
        ...['LICENSE', 'scripts/openai-prompt.mjs', 'scripts/loopback.mjs', 'src/prompt-plan.mjs'].map(name => [name, read(name)]),
        ...assets.map(name => ['agc/' + name, readFileSync(join(dir, name))]),
      ];
      writeFileSync(join(dir, 'agc-local.zip'), zip(entries));
    },
  };
}
