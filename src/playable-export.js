import { MAX_GLB_BYTES, MAX_SCENERY, MAX_PROJECT_VERSION, parseProject, projectForStorage } from './project.js';
import { ALL_MODELS, assetById } from './asset-catalog.mjs';

export const MAX_EMBEDDED_SCAN_BYTES = 16 * 1024 * 1024;
const externalName = 'scan.glb';
export const PLAYABLE_TEMPLATE_MARKER = 'AGC_EMBEDDED_GAME_V1';
const encodedLength = bytes => Math.ceil(bytes / 3) * 4;
// Each trusted catalog entry can occur at most once in the offline payload.
const maxAssetText = ALL_MODELS.map(entry => encodedLength(entry.bytes) + entry.id.length + 8)
  .sort((a, b) => b - a).slice(0, MAX_SCENERY).reduce((sum, size) => sum + size, 0);

function encode(bytes) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(binary);
}

function requiredAssets(project) {
  const ids = new Set();
  if (Array.isArray(project?.scenery)) {
    for (const item of project.scenery) if (item?.kind === 'asset') ids.add(item.assetId);
  }
  return ids;
}

function encodeAssets(project, assets) {
  const ids = requiredAssets(project);
  if (!(assets instanceof Map) || assets.size !== ids.size)
    throw new Error('The library assets do not match this project.');
  if (!ids.size) return;
  return Array.from(ids, id => {
    const bytes = assets.get(id);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength !== assetById(id).bytes)
      throw new Error('Missing or incomplete library asset. Reopen the project and export again.');
    return [id, encode(bytes)];
  });
}

export function makePlayableHTML(template, projectText, scanBytes) {
  return renderGame(template, projectText, scanBytes);
}

function renderGame(template, projectText, scanBytes, externalScan, assets) {
  const marker = template.indexOf(PLAYABLE_TEMPLATE_MARKER);
  if (marker < 0 || !template.slice(0, marker).endsWith(' id="agcOfflineGame">')) {
    throw new Error('The playable template is unavailable. Open the production build and try again.');
  }
  if (scanBytes && scanBytes.byteLength > MAX_EMBEDDED_SCAN_BYTES) {
    throw new Error('A playable HTML export supports an original GLB up to 16 MiB.');
  }
  const data = JSON.stringify({
    project: encode(new TextEncoder().encode(projectText)),
    scan: scanBytes ? encode(new Uint8Array(scanBytes)) : '',
    externalScan, assets,
  });
  return template.slice(0, marker) + data + template.slice(marker + PLAYABLE_TEMPLATE_MARKER.length);
}

export function readPlayableData(text, maxProjectBytes) {
  if (text.length > encodedLength(maxProjectBytes) + encodedLength(MAX_EMBEDDED_SCAN_BYTES) + maxAssetText + 100) {
    throw new Error('The embedded game exceeds the export size limit.');
  }
  const data = JSON.parse(text);
  if (data?.externalScan !== undefined && (data.externalScan !== externalName || data.scan !== '')) {
    throw new Error('Invalid external scan reference.');
  }
  const decode = (encoded, maxBytes) => {
    if (typeof encoded !== 'string' || encoded.length > encodedLength(maxBytes)) {
      throw new Error('The embedded file exceeds its size limit.');
    }
    const raw = atob(encoded);
    if (raw.length > maxBytes) throw new Error('The embedded file exceeds its size limit.');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  };
  const project = decode(data?.project, maxProjectBytes);
  const settings = JSON.parse(new TextDecoder().decode(project));
  const ids = requiredAssets(settings);
  let assets;
  if (ids.size || settings?.version === 11 || data.assets !== undefined) {
    if (!Number.isInteger(settings?.version) || settings.version < 11 || settings.version > MAX_PROJECT_VERSION ||
        !ids.size || !Array.isArray(data.assets) || data.assets.length !== ids.size)
      throw new Error('The embedded library assets do not match this project.');
    // Validate the complete ID list and base64 sizes before decoding any GLBs.
    // The model loader verifies each digest before using the geometry.
    for (const pair of data.assets) {
      if (!Array.isArray(pair) || pair.length !== 2 || !ids.delete(pair[0]))
        throw new Error('Unexpected or duplicate embedded library asset.');
      const [id, encoded] = pair;
      const entry = assetById(id);
      if (!entry || typeof encoded !== 'string' || encoded.length !== encodedLength(entry.bytes) ||
          encoded.length / 4 * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0) !== entry.bytes)
        throw new Error('Invalid embedded library asset or size.');
    }
    assets = new Map(data.assets.map(([id, encoded]) => {
      const size = assetById(id).bytes;
      const bytes = decode(encoded, size);
      if (bytes.length !== size) throw new Error('Incomplete embedded library asset.');
      return [id, bytes];
    }));
  }
  return {
    project,
    scan: decode(data?.scan, MAX_EMBEDDED_SCAN_BYTES),
    ...(assets && { assets }),
    ...(data.externalScan ? { externalScan: externalName } : {}),
  };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function updateCRC(bytes, crc = 0xffffffff) {
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  return crc;
}

// Stored ZIP32 records. Both filenames are constants, never user-controlled paths.
function archive(html, scan, scanCRC) {
  const encoder = new TextEncoder();
  const page = encoder.encode(html);
  const entries = [['index.html', page, page.length, updateCRC(page)]];
  if (scan) entries.push([externalName, scan, scan.size, scanCRC]);
  return storedArchive(entries);
}

// A share package is built only from the selected item. File names are fixed,
// never derived from a scan name, project label or user-entered credit.
export function itemArchive(item,thumbnail,manifest) {
  const entries=[['item.glb',item],['preview.png',thumbnail],['item.json',new TextEncoder().encode(JSON.stringify(manifest,null,2))]];
  return storedArchive(entries.map(([name,bytes])=>[name,bytes,bytes.length,updateCRC(bytes)]));
}
function storedArchive(entries) {
  const encoder = new TextEncoder();
  const parts = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [filename, data, size, crc] of entries) {
    const name = encoder.encode(filename);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 33, true); // Minimum DOS date (1980-01-01).
    local.setUint32(14, crc ^ 0xffffffff, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4, 26), 6);
    central.setUint32(42, offset, true);
    parts.push(local, name, data);
    directory.push(central, name);
    offset += local.byteLength + name.length + size;
    directorySize += central.byteLength + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

export function archivePlayableHTML(html) {
  return archive(html);
}

export async function archivePlayableGame(template, projectText, scan, { signal, onProgress, assets = new Map() } = {}) {
  signal?.throwIfAborted();
  const size = scan instanceof Blob ? scan.size : scan?.byteLength;
  if (!size || size > MAX_GLB_BYTES) throw new Error('Select the original GLB up to 250 MiB.');
  const project = parseProject(projectText);
  const source = project.objects.find(entry => entry.kind === 'model')?.source;
  if (!source?.sha256 || size !== source.byteLength) {
    throw new Error('Reopen the original GLB over HTTPS or localhost before exporting.');
  }
  const embedded = encodeAssets(project, assets);
  if (size <= MAX_EMBEDDED_SCAN_BYTES) {
    const bytes = scan instanceof Blob ? await scan.arrayBuffer() : scan;
    signal?.throwIfAborted();
    return archivePlayableHTML(renderGame(template, projectText, bytes, undefined, embedded));
  }

  // The player checks the original SHA-256 on file selection. Retain the File
  // in the download Blob and only read small slices to compute the ZIP CRC.
  source.fileName = externalName;
  const html = renderGame(template, JSON.stringify(projectForStorage(project)), null, externalName, embedded);
  const file = scan instanceof Blob ? scan : new Blob([scan]);
  const chunk = 2 * 1024 * 1024;
  let crc = 0xffffffff;
  for (let i = 0; i < size; i += chunk) {
    const bytes = await file.slice(i, i + chunk).arrayBuffer();
    signal?.throwIfAborted();
    if (bytes.byteLength !== Math.min(chunk, size - i)) throw new Error('Could not read the entire original GLB.');
    crc = updateCRC(new Uint8Array(bytes), crc);
    onProgress?.(Math.floor((i + bytes.byteLength) / size * 100));
    signal?.throwIfAborted();
  }
  return archive(html, file, crc);
}
