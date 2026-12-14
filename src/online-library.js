import { LIBRARY } from './asset-catalog.mjs';
import { ONLINE, catalogBase } from './online-catalog.mjs';
import { queryLibrary } from './library-query.js';

const catalogLimit = 3 * 1024 * 1024;
let cached;

// Treat the current upstream catalog as an availability list only. Never
// follow URLs or execute instructions supplied by the response or project.
export function availableModels(data) {
  if (data?.version !== 1 || !Array.isArray(data.packs)) throw new Error('Invalid catalog.');
  const available = new Map();
  for (const pack of data.packs) {
    if (pack?.author !== 'Kenney' || pack.license !== 'CC0-1.0' ||
        typeof pack.id !== 'string' || pack.url !== 'https://kenney.nl/assets/' + pack.id ||
        !Array.isArray(pack.models)) continue;
    for (const item of pack.models) {
      if (typeof item?.id === 'string' && item.id.startsWith(pack.id + '/') &&
          item.file === 'packs/' + item.id + '.glb') available.set(item.id, item.size);
    }
  }
  const entries = ONLINE.filter(entry => available.get(entry.key) === entry.bytes);
  if (!entries.length) throw new Error('No verified models in catalog.');
  return Object.freeze(entries);
}

async function catalog(signal) {
  signal.throwIfAborted();
  if (cached && cached.until > Date.now()) return cached.entries;
  const response = await fetch(catalogBase + 'main/catalog.json', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-cache',
  });
  if (!response.ok || !response.body) throw new Error('Catalog unavailable.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, json = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > catalogLimit) throw new Error('Catalog too large.');
      json += decoder.decode(value, { stream: true });
    }
    const entries = availableModels(JSON.parse(json + decoder.decode()));
    signal.throwIfAborted();
    cached = { entries, until: Date.now() + 300000 };
    return entries;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function resolveOnline(local, signal) {
  if (!local.lookupText || !local.missing.length || local.pinned) return local;
  let fallback;
  try {
    fallback = await catalog(signal);
  } catch {
    signal.throwIfAborted();
    return { ...local, onlineUnavailable: true };
  }
  const result = queryLibrary(local.lookupText, LIBRARY, { bare: true, fallback, vocabulary: ONLINE });
  return result ? { ...result, allowOnline: true } : local;
}
