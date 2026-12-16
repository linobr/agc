import { convertModel } from './model-import.js';

self.onmessage = async ({ data: file }) => {
  try {
    self.postMessage({ file: await convertModel(file) });
  } catch (error) {
    self.postMessage({ message: error.message });
  }
};
