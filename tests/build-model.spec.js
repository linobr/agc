import { test, expect } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createOpenAiHandler } from '../scripts/openai-prompt.mjs';
import { buildFromChat, validChatPlan } from '../src/prompt-plan.mjs';

const plan = (...commands) => ({ reply: 'Let me check the route.', groups: [], commands });
const island = 'Build walkable island auto';
const tree = { kind: 'tree', count: 1, scale: 1, color: null, placement: 'auto', parts: [] };

test('chat only requests a construction type and a side, leaving the route to the editor', () => {
  for (const kind of ['bridge', 'crossing', 'pier', 'platform', 'island']) {
    for (const direction of ['auto', 'front', 'back', 'left', 'right']) {
      const input = plan('Build walkable ' + kind + ' ' + direction);
      expect(validChatPlan(input)).toBe(true);
      expect(buildFromChat(input)).toEqual(kind === 'crossing'
        ? { kind: 'bridge', direction, existing: true } : { kind, direction });
    }
  }
  for (const normal of [plan(), plan('Night'), { ...plan(), groups: [tree] }]) {
    expect(validChatPlan(normal)).toBe(true);
    expect(buildFromChat(normal)).toBeNull();
  }
});

test('a single connection can share a preview with scenery and gameplay', () => {
  const mixed = { ...plan('Night', island, 'Add a guard'), groups: [tree] };
  expect(validChatPlan(mixed)).toBe(true);
  expect(buildFromChat(mixed)).toEqual({ kind: 'island', direction: 'auto' });
});

test('a connection cannot be duplicated or carry unchecked parameters', () => {
  for (const bad of [
    plan(island, island), plan('Build walkable pier auto', island),
    { ...plan(island), groups: [{ ...tree, count: 0 }] }, { ...plan(island), position: [0, 0, 0] },
    plan({ kind: 'island', direction: 'auto' }), plan('Build walkable island'),
    plan('Build walkable custom auto'), plan('Build walkable bridge 0 1 2'),
    plan(island + ' left'), plan(island + '\n'), plan(island + ';run()'),
  ]) {
    expect(validChatPlan(bad)).toBe(false);
    expect(buildFromChat(bad)).toBeNull();
  }
});

test('the chat transport preserves a pending connection and rejects partial or injected replies', async () => {
  const mixed = { ...plan(island, 'Night'), groups: [tree] };
  const inputs = [], responses = [plan(island), mixed, plan(island, island), { ...plan(island), groups: [{ ...tree, count: -1 }] }];
  const handler = createOpenAiHandler({ fetch: async (_, options) => {
    inputs.push(JSON.parse(options.body));
    const content = [{ type: 'output_text', text: JSON.stringify(responses.shift()) }];
    return Response.json({ status: 'completed', output: [{ type: 'message', content }] });
  } });
  async function post(data) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]), {
      method: 'POST', socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 5555 },
      headers: { 'content-type': 'application/json', host: '127.0.0.1:5555', origin: 'http://127.0.0.1:5555' },
    });
    const res = Object.assign(new EventEmitter(), {
      writeHead(status) { this.status = status; }, end(text) { this.data = JSON.parse(text); },
    });
    await handler(req, res);
    return { status: res.status, ...res.data };
  }
  const { token } = await post({ key: 'sk-' + 'synthetic-only-'.repeat(2) });
  const prompt = 'Previous request: füge die schwebende insel neben die jetzige und setzte die brücke so auf die beiden sinseln das jedes ende der brücke eine insel berührt' +
    '\nAssistant: Soll ich beides als Dekoration hinzufügen?\nCurrent request: ja führe aus';
  const request = { token, prompt, chat: true };
  expect(await post(request)).toEqual({ status: 200, plan: plan(island) });
  const [body] = inputs;
  expect(body).toMatchObject({ input: prompt, store: false, max_output_tokens: 4096,
    text: { format: { name: 'chat_plan', strict: true } } });
  const command = new RegExp(body.text.format.schema.properties.commands.items.pattern);
  expect(command.test(island)).toBe(true);
  expect(command.test(island + ' at (3, 5, 7)')).toBe(false);
  expect(body.instructions).toContain(island);
  expect(body.instructions).toContain('ja führe aus');
  expect(await post({ ...request, prompt: 'Add an island connected by a bridge, a tree and make it night' }))
    .toEqual({ status: 200, plan: mixed });
  for (let i = 0; i < 2; i++) expect(await post(request)).toEqual({ status: 422 });
  expect(inputs).toHaveLength(4);
  await post({ token, disconnect: true });
});
