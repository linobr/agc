// The linked chat and preview fixtures use the real browser module graph.
// Allow only these local files, even when simulating a hosted origin.
const modules = new Set([
  'openai-settings.js', 'local-preview.js', 'local-preview.css',
  'prompt-plan.mjs', 'key-checks.mjs',
  'asset-catalog.mjs', 'cozy-catalog.mjs', 'kenney-catalog.mjs',
  'online-catalog.mjs', 'tevy-catalog.mjs', 'online-rows.mjs', 'tevy-rows.mjs',
].map(file => '/agc/src/' + file));

export function isPreviewModule(pathname) {
  return modules.has(pathname);
}
