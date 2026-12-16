import { convertedName, MODEL_EXTENSIONS } from './model-formats.js';
import { checkScanName, fileName, MAX_GLB_BYTES } from './project.js';

export const modelAccept = [...MODEL_EXTENSIONS.map(ext => '.' + ext), 'model/gltf-binary', 'model/gltf+json'].join(',');
const extension = name => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();

// Keep project versions and the standalone player compatible with existing
// GLBs. The extra suffix also tells the editor which source it can reconvert.
export function originalModelName(name) {
  if (!name?.toLowerCase().endsWith('.glb')) return;
  const base = name.slice(0, -4);
  const ext = extension(base);
  return ext && ext !== 'glb' && MODEL_EXTENSIONS.includes(ext) ? base : undefined;
}

export function inspectModelFile(file) {
  const name = fileName(file.name);
  const ext = extension(name);
  if (!MODEL_EXTENSIONS.includes(ext))
    throw new Error('Unsupported file. Choose a GLB, embedded glTF, OBJ, STL, PLY or OFF mesh.');
  if (ext === 'glb' && file.size > MAX_GLB_BYTES)
    throw new Error('AGC supports GLB files up to 250 MB.');
  if (ext !== 'glb' && file.size > 32 * 1024 * 1024)
    throw new Error('Choose a model up to 32 MiB or export a GLB up to 250 MiB.');
  // Never display a credential-like filename, even in a conversion error.
  if (ext !== 'glb' && (name.length > 251 || name.includes(':')))
    throw new Error('Use a filename of up to 251 characters without a colon, then try again.');
  checkScanName(convertedName(name));
  return ext;
}

// Keep mesh loaders off the startup path. Files are immutable and structured
// cloned, so a failed conversion leaves the original available for a retry.
export async function convertModel(file) {
  if (extension(file.name) === 'glb') return file;
  const unavailable = 'Could not start the local model converter. Reload AGC or import a GLB.';
  let worker;
  try {
    worker = new Worker(new URL('./model-import.worker.js', import.meta.url), { type: 'module' });
  } catch {
    throw new Error(unavailable);
  }
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.file instanceof File) resolve(data.file);
        else reject(new Error(data.message || unavailable));
      };
      worker.onerror = event => { event.preventDefault(); reject(new Error(unavailable)); };
      worker.onmessageerror = () => reject(new Error(unavailable));
      worker.postMessage(file);
    });
  } finally {
    worker.terminate();
  }
}

export async function projectModelFile(file, source) {
  const original = originalModelName(source.fileName);
  const name = fileName(file.name);
  if (original && original === name) {
    inspectModelFile(file);
    file = await convertModel(file);
  }
  if (file.size !== source.byteLength || fileName(file.name) !== source.fileName) {
    if (original) throw new Error('Choose the unchanged ' + original + ' or its saved copy ' + source.fileName + '.');
    throw new Error('Choose ' + source.fileName + ' with exactly ' + source.byteLength + ' bytes.');
  }
  return file;
}
