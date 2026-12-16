import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assets, isReady, modulePath, runtimePath, verified, visionHome } from './ready.mjs';

import { normalizeQuery, recognize, validateInput } from './recognize.mjs';
export { discover, normalizeQuery, recognize, review, search, validateInput } from './recognize.mjs';

const options = {
  local_files_only: true, device: 'cpu', dtype: 'q8',
  session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
};
export async function detect({ images, query }) {
  validateInput({images,query});
  const target = normalizeQuery(query);
  if (!isReady()) throw Error('Vision setup required.');
  for (const file of assets([target ? 'dino' : 'florence', 'clip'])) {
    if (!await verified(file)) throw Error('Model integrity check failed. Run setup again.');
  }
  const { pipeline, AutoProcessor, Florence2ForConditionalGeneration, RawImage, env } =
    await import(pathToFileURL(modulePath(runtimePath())).href);
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = false;
  env.localModelPath = join(visionHome(), 'models') + '/';
  const detector = target ? await pipeline('zero-shot-object-detection', 'dino', options)
    : await Florence2ForConditionalGeneration.from_pretrained('florence', options);
  let classify;
  try {
    const processor = target ? null : await AutoProcessor.from_pretrained('florence', { local_files_only:true });
    classify = await pipeline('zero-shot-image-classification', 'clip', options);
    return await recognize({ images, query, detector, processor, classify, RawImage });
  } finally {
    await classify?.dispose();
    await detector.dispose();
  }
}
