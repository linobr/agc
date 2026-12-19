import { expect, test } from '@playwright/test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createWebPlanner } from '../scripts/web-planner.mjs';
import { plannerEndpoint, validWebToken, validWebPrompt, readBrief } from '../src/web-planner.js';

const origin = 'http://127.0.0.1:4188';
const token = 'test-user-' + '0'.repeat(24);
const other = token + 'B';
const key = 'sk-' + 'synthetic-test-only-'.repeat(2);
const env = {
  AGC_WEB_ORIGIN: origin, AGC_WEB_TOKENS: token + ',' + other,
  AGC_WEB_ENABLED: '1', AGC_WEB_BUDGET: '10', AGC_WEB_PROVIDER_KEY: key,
};
const prompt = 'Ich möchte eine Insel bei Sonnenuntergang.';
const brief = 'Insel bei Sonnenuntergang. Sammle 3 Kristalle.';
const answer = value => ({
  status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
});
const servers = [];
test.afterEach(async () => {
  for (const server of servers.splice(0).reverse()) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

async function listen(server) {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

// Use two actual HTTP listeners. No provider requests can leave loopback.
async function start({ budget = 10, timeoutMs, mock = false } = {}) {
  const calls = [], replies = [], destinations = [];
  const fake = await listen(createServer(async (req, res) => {
    let text = '';
    req.setEncoding('utf8');
    for await (const chunk of req) text += chunk;
    calls.push({ headers: req.headers, data: JSON.parse(text) });
    res.setHeader('Content-Type', 'application/json');
    const reply = replies.shift() ?? answer({ brief });
    if (typeof reply === 'function') return reply(res);
    res.end(JSON.stringify(reply));
  }));
  const service = createWebPlanner({ ...env, AGC_WEB_BUDGET: String(budget) }, {
    mock, timeoutMs,
    fetch(url, options) {
      destinations.push({ url, redirect: options.redirect });
      return fetch(fake, options);
    },
  });
  const url = await listen(service) + '/v1/plan';
  const post = (data = { prompt }, headers = {}, signal) => fetch(url, {
    method: 'POST', signal,
    headers: { origin, authorization: 'Bearer ' + token, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(data),
  });
  return { url, post, calls, replies, destinations };
}

test('off by default, no partial configurations, untrusted destinations or API keys as access tokens', () => {
  for (const name of Object.keys(env)) expect(() => createWebPlanner({ ...env, [name]: undefined })).toThrow();
  for (const invalid of [
    { AGC_WEB_ORIGIN: '*' }, { AGC_WEB_ORIGIN: 'http://example.invalid' },
    { AGC_WEB_TOKENS: key }, { AGC_WEB_TOKENS: 'short' }, { AGC_WEB_TOKENS: token + ',' + token },
    { AGC_WEB_BUDGET: '0' }, { AGC_WEB_BUDGET: '101' }, { AGC_WEB_BUDGET: '0.5' },
    { AGC_WEB_ENABLED: '0' }, { AGC_WEB_PROVIDER_KEY: 'sk-admin-' + token },
  ]) expect(() => createWebPlanner({ ...env, ...invalid })).toThrow();
  expect(validWebToken(key)).toBe(false);
  for (const url of [
    undefined, 'https://user@example.invalid/v1/plan', 'http://example.invalid/v1/plan',
    'https://example.invalid/v1/plan?key=bad', 'data:text/plain,foo', '//example.invalid/v1/plan',
  ]) expect(plannerEndpoint(url)).toBe('');
  expect(plannerEndpoint('https://example.invalid/v1/plan')).toBe('https://example.invalid/v1/plan');
});

test('explicit mock cannot dispatch even when provider settings exist', async () => {
  const { post, destinations } = await start({ mock: true });
  expect((await post({ prompt }, { authorization: '' })).status).toBe(401);
  const result = await post();
  expect(result.status).toBe(200);
  expect(readBrief(await result.json())).toContain('3 crystals');
  expect(destinations).toEqual([]);
});

test('single editor origin, authenticated requests, no project/context or unbounded input', async () => {
  const { url, post, destinations } = await start();
  expect(plannerEndpoint(url)).toBe(url);
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { origin, 'Access-Control-Request-Method': 'POST' } });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
  expect(preflight.headers.get('access-control-allow-headers')).toBe('Authorization, Content-Type');
  expect(preflight.headers.has('access-control-allow-credentials')).toBe(false);
  const forbidden = await post({ prompt }, { origin: origin + '.other.invalid' });
  expect(forbidden.status).toBe(403);
  expect(forbidden.headers.has('access-control-allow-origin')).toBe(false);
  expect((await fetch(url)).status).toBe(403);
  expect((await fetch(url, { headers: { origin } })).status).toBe(405);
  expect((await fetch(url + '?extra=1', { headers: { origin } })).status).toBe(404);
  expect((await post({ prompt }, { authorization: 'Bearer ' + token + 'A' })).status).toBe(401);
  expect((await post({ prompt }, { 'content-type': 'text/plain' })).status).toBe(415);
  for (const body of [{ prompt, scan: {} }, { prompt, project: {} }, { prompt, model: 'other' },
    { prompt: key }, { prompt: 'abc' + key }, { prompt: token }, { prompt: ' ' }, { prompt: '🌿'.repeat(8001) }, { prompt: {} }])
    expect((await post(body)).status).toBe(400);
  expect((await post({ prompt: 'a'.repeat(50000) })).status).toBe(413);
  expect(destinations).toEqual([]);
});

test('exactly the full prompt reaches a bounded server-selected model, only brief prose returns', async () => {
  const { post, calls, destinations } = await start();
  const text = '🌊'.repeat(7999) + 'Z';
  expect(validWebPrompt(text)).toBe(true);
  expect(validWebPrompt(text + 'X')).toBe(false);
  const result = await post({ prompt: text });
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.json()).toEqual({ brief });
  expect(destinations).toEqual([{ url: 'https://api.openai.com/v1/responses', redirect: 'error' }]);
  expect(calls).toHaveLength(1);
  expect(calls[0].headers.authorization).toBe('Bearer ' + key);
  expect(calls[0].data).toMatchObject({
    input: text, store: false, model: 'gpt-6-luna', max_output_tokens: 700,
    text: { format: { strict: true, schema: { additionalProperties: false, required: ['brief'] } } },
  });
  expect(JSON.stringify(calls)).not.toContain(token);
  expect(JSON.stringify(calls[0].data)).not.toContain(key);
});

test('rejects code, links, secrets, extra actions, incomplete and oversized outputs without echoing them', async () => {
  const { post, replies } = await start();
  expect(readBrief({ brief: 'a'.repeat(1200) })).toHaveLength(1200);
  replies.push(
    answer({ brief: '<script>alert(1)</script>' }), answer({ brief: 'alert(1)' }),
    answer({ brief: 'https://example.invalid' }), answer({ brief: 'abc' + key }), answer({ brief: token }),
    answer({ brief, script: 'bad' }), answer({ brief: 'a'.repeat(1201) }),
    { ...answer({ brief }), status: 'incomplete' }, answer({ brief: 'z'.repeat(70000) }),
    res => { res.statusCode = 403; res.end(key); },
  );
  for (let i = 0; i < 10; i++) {
    const response = await post({ prompt }, { authorization: 'Bearer ' + (i < 5 ? token : other) });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({});
  }
});

test('rate limits are per user and an attempt is reserved before a concurrent call or a failure', async () => {
  const { post, calls, replies } = await start({ budget: 6 });
  const arrived = Promise.withResolvers();
  replies.push(res => arrived.resolve(res));
  const first = post();
  const response = await arrived.promise;
  expect((await post()).status).toBe(429);
  response.statusCode = 500;
  response.end();
  expect((await first).status).toBe(502);
  for (let i = 0; i < 4; i++) expect((await post()).status).toBe(200);
  expect((await post()).status).toBe(429);
  const secondUser = () => post({ prompt }, { authorization: 'Bearer ' + other });
  expect((await secondUser()).status).toBe(200);
  expect((await secondUser()).status).toBe(429);
  expect(calls).toHaveLength(6);
});

test('timeout covers a stalled response body, never retries and consumes the hard budget', async () => {
  const { post, replies, calls } = await start({ budget: 1, timeoutMs: 200 });
  replies.push(res => res.write('{'));
  expect((await post()).status).toBe(504);
  expect((await post()).status).toBe(429);
  expect(calls).toHaveLength(1);
});

test('disconnect aborts the upstream HTTP request without restoring budget', async () => {
  const { post, replies, calls } = await start({ budget: 1 });
  const started = Promise.withResolvers(), closed = Promise.withResolvers();
  replies.push(res => {
    res.once('close', closed.resolve);
    started.resolve();
  });
  const controller = new AbortController();
  const attempt = post({ prompt }, {}, controller.signal);
  await started.promise;
  controller.abort();
  await expect(attempt).rejects.toHaveProperty('name', 'AbortError');
  await closed.promise;
  expect((await post()).status).toBe(429);
  expect(calls).toHaveLength(1);
});

test('private proxy headers, model override, replay protection and a durable budget across restarts',async({})=>{
  const {mkdtemp,rm,chmod,readdir,readFile,realpath}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const state=await realpath(await mkdtemp(join(tmpdir(),'agc-budget-')));
  const privateEnv={...env,AGC_WEB_ORIGIN:'https://editor.example.invalid',AGC_WEB_BUDGET:'2',AGC_WEB_MODEL:'gpt-test-1',AGC_WEB_PRIVATE:'1',AGC_WEB_STATE_DIR:state};
  let calls=0;
  const make=()=>createWebPlanner(privateEnv,{fetch:async(url,opts)=>{
    calls++;
    expect(JSON.parse(opts.body).model).toBe('gpt-test-1');
    return Response.json(answer({brief}));
  }});
  try {
    await chmod(state,0o755);
    expect(make).toThrow();
    await chmod(state,0o700);
    expect(()=>createWebPlanner({...privateEnv,AGC_WEB_MODEL:'http://example.invalid'})).toThrow();
    const start=async()=>{
      const url=await listen(make())+'/v1/plan';
      return (id=crypto.randomUUID(),csrf='plan-v1')=>fetch(url,{method:'POST',
        headers:{origin:privateEnv.AGC_WEB_ORIGIN,'Content-Type':'application/json',
          Authorization:'Bearer '+token,'X-AGC-CSRF':csrf,'X-AGC-Request-Id':id},
        body:JSON.stringify({prompt})}).then(r=>r.status);
    };
    const post=await start(), id=crypto.randomUUID();
    expect(()=>createWebPlanner({...privateEnv,AGC_WEB_ORIGIN:'http://127.0.0.1'})).toThrow();
    expect(await post(id,'other')).toBe(403);
    expect(await post(id)).toBe(200);
    expect(await post(id)).toBe(409);
    const again=await start();
    expect(await again(id)).toBe(429);
    expect(await again()).toBe(200);
    expect(await (await start())()).toBe(429);
    expect(calls).toBe(2);
    for(const name of await readdir(state)) expect(await readFile(join(state,name),'utf8')).toMatch(/^\d*$/);
  } finally {await rm(state,{recursive:true,force:true});}
});
