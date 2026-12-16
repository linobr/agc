export const MODEL_EXTENSIONS = Object.freeze(['glb', 'gltf', 'obj', 'stl', 'ply', 'off']);
export const convertedName = name => /\.glb$/i.test(name) ? name : name + '.glb';
