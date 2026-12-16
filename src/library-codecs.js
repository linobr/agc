import { LoadingManager } from 'three';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { localGlbResourceURL } from './glb.js';

// These paths become data URLs inside the hashed script of the offline
// player. Never accept a decoder URL or script from an asset or a project.
const codecs = new Map([
  ['basis_transcoder.js', 'basis/basis_transcoder.js'],
  ['basis_transcoder.wasm', 'basis/basis_transcoder.wasm'],
]);
let renderer, ktx;
export function setLibraryRenderer(value) {
  renderer = value;
}

export function configureCompressedModel(loader) {
  if (!ktx) {
    // The glTF parser has a separate manager that accepts only data and
    // blob URLs. Only KTX2Loader itself can ask for the decoder files.
    const manager = new LoadingManager().setURLModifier(path => {
      const url = codecs.get(path);
      if (!url) return localGlbResourceURL(path);
      return url.startsWith('data:') ? url : import.meta.env.BASE_URL + url;
    });
    const loader = new KTX2Loader(manager).setWorkerLimit(1);
    loader.detectSupport(renderer ?? { extensions: { has: () => false } });
    ktx = loader;
  }
  return loader.setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx);
}
