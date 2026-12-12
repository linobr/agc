import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { parseProject, MAX_PROJECT_BYTES, MAX_GLB_BYTES } from '../src/project.js';
import {
  archivePlayableGame, MAX_EMBEDDED_SCAN_BYTES, PLAYABLE_TEMPLATE_MARKER, readPlayableData,
} from '../src/playable-export.js';

const open = '<script type="application/json" id="agcOfflineGame">';
const close = '</script>';
const template = open + PLAYABLE_TEMPLATE_MARKER + close;
const hash = data => createHash('sha256').update(data).digest('hex');
const readExample = name => readFile(new URL('../public/examples/' + name, import.meta.url));
const unpackPage = bytes => readPlayableData(bytes.toString('utf8').slice(open.length, -close.length), MAX_PROJECT_BYTES);

// Read the stored members by their central directory offsets, independently
// checking both record types and each CRC against the platform implementation.
function members(buffer) {
  const end = buffer.length - 22;
  expect(buffer.readUInt32LE(end)).toBe(0x06054b50);
  const files = new Map();
  let offset = buffer.readUInt32LE(end + 16);
  for (let i = 0; i < buffer.readUInt16LE(end + 10); i++) {
    expect(buffer.readUInt32LE(offset)).toBe(0x02014b50);
    const local = buffer.readUInt32LE(offset + 42);
    expect(buffer.readUInt32LE(local)).toBe(0x04034b50);
    const length = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + length);
    expect(buffer.toString('utf8', local + 30, local + 30 + length)).toBe(name);
    const start = local + 30 + length;
    const bytes = buffer.subarray(start, start + buffer.readUInt32LE(offset + 24));
    expect(crc32(bytes)).toBe(buffer.readUInt32LE(offset + 16));
    expect(buffer.readUInt32LE(local + 14)).toBe(buffer.readUInt32LE(offset + 16));
    files.set(name, bytes);
    offset += 46 + length;
  }
  expect(offset).toBe(end);
  return files;
}

test('large ZIP stores the original scan separately and keeps its checksum for the offline picker', async () => {
  const original = Buffer.alloc(MAX_EMBEDDED_SCAN_BYTES + 123, 67);
  original[original.length - 1] = 201;
  const project = JSON.parse(await readExample('pine-island.agc'));
  const source = project.objects.find(o => o.kind === 'model').source;
  Object.assign(source, { byteLength: original.length, sha256: hash(original), fileName: 'My room.glb' });
  const scan = new File([original], source.fileName);
  scan.arrayBuffer = () => { throw new Error('Large scans must be read in slices'); };
  const zip = await archivePlayableGame(template, JSON.stringify(project), scan);
  const files = members(Buffer.from(await zip.arrayBuffer()));
  expect([...files.keys()]).toEqual(['index.html', 'scan.glb']);
  expect(files.get('index.html').length).toBeLessThan(100_000);
  expect(hash(files.get('scan.glb'))).toBe(source.sha256);
  const data = unpackPage(files.get('index.html'));
  expect(data.externalScan).toBe('scan.glb');
  expect(data.scan.length).toBe(0);
  const saved = parseProject(new TextDecoder().decode(data.project));
  expect(saved.objects.find(o => o.kind === 'model').source).toEqual({ ...source, fileName: 'scan.glb' });
  expect(saved.gameplay).toEqual(project.gameplay);
});

test('small ZIP still opens from a single HTML file', async () => {
  const original = await readExample('pine-island.glb');
  const project = await readExample('pine-island.agc');
  const zip = await archivePlayableGame(template, project.toString(), original);
  const files = members(Buffer.from(await zip.arrayBuffer()));
  expect([...files.keys()]).toEqual(['index.html']);
  const data = unpackPage(files.get('index.html'));
  expect(data.externalScan).toBeUndefined();
  expect(hash(data.scan)).toBe(hash(original));
  expect(hash(data.project)).toBe(hash(project));
});

test('archive requires an exact size and checksum and never accepts arbitrary scan paths', async () => {
  const project = JSON.parse(await readExample('pine-island.agc'));
  const source = project.objects.find(o => o.kind === 'model').source;
  const make = scan => archivePlayableGame(template, JSON.stringify(project), scan);
  await expect(make({ byteLength: MAX_GLB_BYTES + 1 })).rejects.toThrow(/250 MiB/);
  await expect(make(new Blob([]))).rejects.toThrow(/original GLB/);
  await expect(make(new Uint8Array(20))).rejects.toThrow(/original GLB/);
  source.sha256 = null;
  await expect(make(new Uint8Array(source.byteLength))).rejects.toThrow(/original GLB/);
  for (const externalScan of ['../private.glb', 'https://example.org/scan.glb', null]) {
    expect(() => readPlayableData(JSON.stringify({ project: '', scan: '', externalScan }), 100)).toThrow(/reference/);
  }
  expect(() => readPlayableData('{"project":"","scan":"AQ==","externalScan":"scan.glb"}', 100)).toThrow(/reference/);
});

test('large exports can stop between slices, without reading the full scan or building a ZIP', async () => {
  const project = JSON.parse(await readExample('pine-island.agc'));
  const size = MAX_EMBEDDED_SCAN_BYTES + 1;
  project.objects.find(o => o.kind === 'model').source.byteLength = size;
  const scan = new Blob([new Uint8Array(size)]);
  const controller = new AbortController();
  let slices = 0;
  scan.slice = (...args) => {
    slices++;
    return Blob.prototype.slice.apply(scan, args);
  };
  const progress = [];
  const options = {
    signal: controller.signal,
    onProgress: percent => { progress.push(percent); controller.abort(); },
  };
  await expect(archivePlayableGame(template, JSON.stringify(project), scan, options)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(archivePlayableGame(template, JSON.stringify(project), scan, options)).rejects.toMatchObject({ name: 'AbortError' });
  expect(slices).toBe(1);
  expect(progress).toHaveLength(1);
  expect(progress[0]).toBeGreaterThan(0);
  expect(progress[0]).toBeLessThan(100);
});
