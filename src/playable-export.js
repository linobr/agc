export const MAX_EMBEDDED_SCAN_BYTES = 16 * 1024 * 1024;
export const PLAYABLE_TEMPLATE_MARKER = 'AGC_EMBEDDED_GAME_V1';

function encode(bytes) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(binary);
}

export function makePlayableHTML(template, projectText, scanBytes) {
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
  });
  return template.slice(0, marker) + data + template.slice(marker + PLAYABLE_TEMPLATE_MARKER.length);
}

export function readPlayableData(text, maxProjectBytes) {
  const maxEncodedLength = bytes => Math.ceil(bytes / 3) * 4;
  if (text.length > maxEncodedLength(maxProjectBytes) + maxEncodedLength(MAX_EMBEDDED_SCAN_BYTES) + 100) {
    throw new Error('The embedded game exceeds the export size limit.');
  }
  const data = JSON.parse(text);
  const decode = (encoded, maxBytes) => {
    if (typeof encoded !== 'string' || encoded.length > maxEncodedLength(maxBytes)) {
      throw new Error('The embedded file exceeds its size limit.');
    }
    const raw = atob(encoded);
    if (raw.length > maxBytes) throw new Error('The embedded file exceeds its size limit.');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  };
  return {
    project: decode(data?.project, maxProjectBytes),
    scan: decode(data?.scan, MAX_EMBEDDED_SCAN_BYTES),
  };
}

// A single stored file only needs the ZIP local header, central directory and
// end record. The 16 MiB scan cap keeps this well below the ZIP32 size limit.
export function archivePlayableHTML(html) {
  const encoder = new TextEncoder();
  const name = encoder.encode('index.html');
  const bytes = encoder.encode(html);
  const table = Uint32Array.from({ length: 256 }, (_, initial) => {
    let value = initial;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    return value;
  });
  let checksum = 0xffffffff;
  for (const byte of bytes) checksum = (checksum >>> 8) ^ table[(checksum ^ byte) & 255];
  checksum = (checksum ^ 0xffffffff) >>> 0;

  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(4, 20, true);
  local.setUint16(12, 33, true); // Minimum DOS date (1980-01-01).
  local.setUint32(14, checksum, true);
  local.setUint32(18, bytes.length, true);
  local.setUint32(22, bytes.length, true);
  local.setUint16(26, name.length, true);

  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(4, 20, true);
  new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4, 26), 6);

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, central.byteLength + name.length, true);
  end.setUint32(16, local.byteLength + name.length + bytes.length, true);
  return new Blob([local, name, bytes, central, name, end], { type: 'application/zip' });
}
