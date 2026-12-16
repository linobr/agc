// This installer runs explicitly at the command line, never in a request handler.
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assets, readSegmentationAsset, segmentationHome, verified } from './assets.mjs';

export async function setupSegmentation() {
  const home = segmentationHome();
  await mkdir(home, { recursive: true, mode: 0o700 });
  for (const [name, [base, size]] of assets) {
    if (await readSegmentationAsset(name)) continue;
    console.log('Downloading local object selection · ' + name);
    const response = await fetch(base + name, { redirect: 'error', signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw Error('Could not install ' + name + ' (HTTP ' + response.status + ').');
    const bytes = Buffer.alloc(size);
    let offset = 0;
    for await (const chunk of response.body) {
      if (offset + chunk.length > size) throw Error('Unexpected download size for ' + name);
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== size || !verified(name, bytes)) throw Error('Integrity check failed for ' + name);
    const temporary = join(home, randomUUID() + '.part');
    try {
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
      await rename(temporary, join(home, name));
    } finally {
      await rm(temporary, { force: true });
    }
  }
  console.log('Local object selection ready.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await setupSegmentation();
}
