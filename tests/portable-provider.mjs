// Only preloaded by verify-portable.js in its isolated unpacked server.
// This test double has no network path and never reads an environment key.
import { appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';

globalThis.fetch = async (url, options) => {
  appendFileSync('preview-count', '1');
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(options.headers.Authorization, 'Bearer sk-' + 'portable-test-only-'.repeat(2));
  const payload = JSON.parse(options.body);
  assert.equal(payload.store, false);
  assert.equal(payload.input, 'Turn this scan into a treasure hunt with two gems.');
  assert.equal(payload.text.format.strict, true);
  const plan = { action: 'create', gems: 2, enemies: 0, behavior: 'patrol', pace: 'normal' };
  return Response.json({ status: 'completed', output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(plan) }] },
  ] });
};
