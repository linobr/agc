import { test, expect } from '@playwright/test';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createOpenAiHandler } from '../scripts/openai-prompt.mjs';
import { ASSETS } from '../src/asset-catalog.mjs';
import { sceneryColors, validChatPlan } from '../src/prompt-plan.mjs';

const key = 'sk-' + 'synthetic-only-'.repeat(2);
const prompt = 'Platziere einen Leuchtturm und der fidgedspinner soll mich anch oben ktapultieren';
const question = { reply: 'Soll der Spinner dich nach oben katapultieren?', groups: [], commands: [] };
const tower = { shape: 'cylinder', color: '#eeeeee', x: 0, y: 1, z: 0, width: 1, height: 2, depth: 1 };
const plan = {
  reply: 'Markiere den Spinner, um ihn als Sprungfläche zu nutzen.',
  groups: [{ kind: 'custom', count: 1, color: null, placement: 'auto', scale: 1, parts: [
    tower, { ...tower, shape: 'box', color: '#facc15', y: 2.25, height: .5 },
    { ...tower, shape: 'cone', color: '#ee3333', y: 2.75, height: .5 },
  ] }],
  commands: ['Make the spinner launch me up'],
};

test('chat accepts questions, custom geometry and bounded editor commands', () => {
  for (const valid of [question, plan, { ...plan, commands: [] }, { ...question, reply: '🌲'.repeat(400) },
    { ...question, reply: 'Puedes probar con 1.5 metros.', commands: ['Add 2 coins', 'Night', 'Turn it', 'Add a jump pad'] }])
    expect(validChatPlan(valid)).toBe(true);
  for (const command of ['Make the floor launch me up', 'Make it bigger', 'Make it smaller', 'Daylight',
    'Add a checkpoint', 'Add a patrol', 'Add a slow chaser', 'Add 4 fast patrols', 'Add a chest', 'Add 5 stars',
    'Make all enemies faster', 'Make all enemies slower', 'Create a game with 3 gems and a guard',
    'Time trial 10 seconds', 'Time trial 60 seconds', 'Time trial 600 seconds',
    ...Object.keys(sceneryColors).map(color => 'Make it ' + color)])
    expect(validChatPlan({ ...question, commands: [command] }), command).toBe(true);
});

test('chat rejects untrusted text, fields, geometry and commands as a whole', () => {
  for (const bad of [null, {}, { ...plan, script: true }, { ...question, groups: Array(1) },
    { ...plan, groups: [{ ...plan.groups[0], count: 9 }] }, { ...plan, commands: Array(1) },
    { ...question, commands: Array(5).fill('Night') }, { ...plan, commands: 'Night' }])
    expect(validChatPlan(bad)).toBe(false);
  for (const reply of [null, '', ' ', 'x'.repeat(401), key, 'Try ' + key, '\ud800', 'a\nb', 'a\u202eb',
    '<svg onload=alert(1)>', 'javascript:alert(1)', 'https://example.org', 'example.invalid', '[click](/edit)'])
    expect(validChatPlan({ ...plan, reply })).toBe(false);
  for (const command of [null, 'Night\n', key, 'fetch("https://example.org")', 'Turn it;eval(1)', 'Remove all enemies',
    'Time trial 9 seconds', 'Time trial 601 seconds', 'Add 1e2 gems', 'Add -2 gems', 'Add 2.5 gems', 'Add 6 gems',
    'Add 5 guards', 'Add a fast guard', 'Create a game with 5 gem', 'Add 2 gems and delete everything', 'x'.repeat(101)])
    expect(validChatPlan({ ...plan, commands: ['Night', command] })).toBe(false);
});

// Pass requests directly to the loopback handler with an in-memory provider.
function service(...responses) {
  const calls = [];
  const handle = createOpenAiHandler({ fetch: async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [
      { type: 'output_text', text: JSON.stringify(responses.shift()) },
    ] }] });
  } });
  async function post(body) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST', socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 5555 },
      headers: { 'content-type': 'application/json', host: '127.0.0.1:5555', origin: 'http://127.0.0.1:5555' },
    });
    const res = Object.assign(new EventEmitter(), {
      writeHead(status) { this.status = status; }, end(text) { this.body = JSON.parse(text); },
    });
    await handle(req, res);
    return { status: res.status, ...res.body };
  }
  return { calls, post };
}

test('chat sends only the reviewed text once, with a strict schema and no implicit mode switch', async () => {
  const { calls, post } = service(plan);
  const { token } = await post({ key, single: true });
  const request = { token, prompt, chat: true };
  for (const patch of [{ prompt: key }, { prompt: 'a'.repeat(401) }, { chat: false }, { chat: 1 },
    { mission: true }, { scenery: true }, { scene: {} }, { history: [] }, { disconnect: true }])
    expect(await post({ ...request, ...patch })).toEqual({ status: 400 });
  expect(calls).toHaveLength(0);
  expect(await post(request)).toEqual({ status: 200, plan });
  expect(await post(request)).toEqual({ status: 409, error: 'limit' });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ store: false, input: prompt, text: { format: { strict: true, name: 'chat_plan' } } });
  const { schema } = calls[0].text.format;
  expect(schema.required).toEqual(['reply', 'groups', 'commands']);
  expect(schema.additionalProperties).toBe(false);
  expect(schema.properties.commands.maxItems).toBe(4);
  expect(schema.properties.groups.items.properties.parts.maxItems).toBe(16);
  for (const secret of [key, token]) expect(JSON.stringify(calls)).not.toContain(secret);
});

test('a follow-up uses only explicit clarification text and never forwards an unsafe model response', async () => {
  const { calls, post } = service(question, plan, { ...plan, reply: key }, { ...plan, commands: ['Night', 'eval(1)'] });
  const { token } = await post({ key });
  const ask = prompt => post({ token, chat: true, prompt });
  const clarification = prompt + '\nJa, und der Turm soll 2.5 Meter hoch sein.';
  expect(await ask('Kannst du etwas mit dem Spinner machen?')).toEqual({ status: 200, plan: question });
  expect(await ask(clarification)).toEqual({ status: 200, plan });
  expect(calls[1].input).toBe(clarification);
  expect(JSON.stringify(calls[1])).not.toContain(question.reply);
  for (let i = 0; i < 2; i++) expect(await ask(prompt)).toEqual({ status: 422 });
  expect(calls).toHaveLength(4);
});

test('chat alone accepts 2400 reviewed code points including UTF-8, and rejects invalid context before spending a preview', async () => {
  const { calls, post } = service(question);
  const { token } = await post({ key, single: true });
  const first = 'Previous request: ' + '🌊'.repeat(400);
  const pair = '\nAssistant: ' + '🏝'.repeat(400) + '\nReply: ' + '🌲'.repeat(400);
  const last = '\nAssistant: ' + '🏠'.repeat(300) + '\nCurrent request: ';
  const thread = first + pair + pair + last;
  const exact = thread + 'y'.repeat(2400 - [...thread].length);
  expect([...exact]).toHaveLength(2400);
  expect(Buffer.byteLength(exact)).toBeGreaterThan(2048);
  for (const flags of [{}, { mission: true }, { scenery: true }])
    expect(await post({ token, prompt: exact, ...flags })).toEqual({ status: 413 });
  for (const invalid of [exact + 'x', first + 'x' + last + 'yes', first + last + 'x'.repeat(401),
    first + pair + 'x' + last + 'yes', first + pair + last + key, first + pair + '\nAssistant: ' + key + '\nCurrent request: yes',
    first + last + ' ', first + last + key, first + last + '\ud800', first + pair])
    expect(await post({ token, chat: true, prompt: invalid })).toEqual({ status: 400 });
  expect(await post({ token, chat: true, prompt: 'a'.repeat(16500) })).toEqual({ status: 413 });
  expect(calls).toHaveLength(0);
  expect(await post({ token, chat: true, prompt: exact })).toEqual({ status: 200, plan: question });
  expect(calls.map(call => call.input)).toEqual([exact]);
});

test('chat and existing editor modes never accept each other’s plans', async () => {
  const edit = { action: 'add', gems: 0, enemies: 1, behavior: 'guard', pace: 'normal' };
  const mission = { items: ['gem'], enemies: [], checkpoint: false, seconds: 0, lighting: 'keep' };
  const scenery = { groups: plan.groups };
  const { post } = service(edit, mission, scenery, plan, plan, plan, edit, mission, scenery);
  const { token } = await post({ key });
  const request = flags => post({ token, prompt: 'Add a guard', ...flags });
  const modes = [{}, { mission: true }, { scenery: true }];
  for (const [index, expected] of [edit, mission, scenery].entries())
    expect(await request(modes[index])).toEqual({ status: 200, plan: expected });
  for (const flags of modes) expect(await request(flags)).toEqual({ status: 422 });
  for (let i = 0; i < modes.length; i++) expect(await request({ chat: true })).toEqual({ status: 422 });
});

test('chat and scenery map library IDs from a strict enum and reject injected sources or extra fields', async () => {
  const id = ASSETS.find(asset => asset.aliases.includes('lighthouse')).id;
  const wire = { ...plan.groups[0], kind: id, parts: [] };
  const local = { ...wire, kind: 'asset', assetId: id };
  for (const mode of ['chat', 'scenery']) {
    const reply = item => mode === 'chat' ? { ...plan, groups: [item] } : { groups: [item] };
    const unsafe = [{ kind: 'https://example.invalid' }, { kind: 'unknown-model' }, { file: 'other.glb' },
      { assetId: id }, { kind: 'asset', assetId: id }, { parts: [tower] }];
    const { post, calls } = service(reply(wire), ...unsafe.map(changes => reply({ ...wire, ...changes })));
    const { token } = await post({ key });
    const ask = () => post({ token, prompt: mode === 'chat' ? prompt : 'Add a lighthouse', [mode]: true });
    expect(await ask()).toEqual({ status: 200, plan: reply(local) });
    const { properties } = calls[0].text.format.schema.properties.groups.items;
    expect(properties.kind.enum).toEqual(expect.arrayContaining(ASSETS.map(asset => asset.id)));
    expect(properties.kind.enum).not.toContain('asset');
    expect(properties).not.toHaveProperty('assetId');
    for (const asset of ASSETS) {
      expect(calls[0].instructions).toContain(asset.id);
      expect(calls[0].instructions).not.toContain(asset.file);
    }
    for (const _ of unsafe) expect(await ask()).toEqual({ status: 422 });
  }
});

test('game summary with a full-length prompt is bounded and confined to chat', async () => {
  const { calls, post } = service(question,question);
  const { token } = await post({key});
  const info = 'Game summary: 1 goal, 3 pickups.';
  const body = info + '\nCurrent request: ' + 'q'.repeat(400);
  for (const invalid of [body+'x',info+'\n'+key+'\nCurrent request: '+'y'.repeat(380),
    info+'x'.repeat(390)+'\nCurrent request: advice'])
    expect(await post({ token, prompt:invalid, chat:true })).toEqual({ status:400 });
  expect(await post({token,prompt:body})).toEqual({status:400});
  const follow = info + '\nPrevious request: '+'q'.repeat(360)+'\nAssistant: Ideas?\nCurrent request: yes';
  for (const prompt of [body,follow]) expect(await post({token,prompt,chat:true})).toEqual({status:200,plan:question});
  expect(calls.map(call=>call.input)).toEqual([body,follow]);
});
