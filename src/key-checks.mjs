export const validKey = key => typeof key === 'string' && /^sk-(?!admin-)[a-zA-Z0-9_-]{20,509}$/.test(key);
// A word ending in "sk" (e.g. desk-photogrammetry-2026.glb) isn't a key.
// Still catch explicit project/service key prefixes pasted against other text.
export const containsKey = text => /(?:^|[^\p{L}\p{N}]|(?=sk-(?:proj|svcacct|admin)-))sk-[a-zA-Z0-9_-]{16,}/u.test(text);
