import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { createOpenAiHandler } from "../scripts/openai-prompt.mjs";

const key = "sk-" + "synthetic-test-only-".repeat(2);
const prompt = "Erstelle ein Spiel mit zwei Kristallen";
const plan = { action: "create", gems: 2, enemies: 0, behavior: "patrol", pace: "normal" };
const output = item => Response.json({ status: "completed", output: [{ type: "message", content: [item] }] });
const answer = value => output({ type: "output_text", text: JSON.stringify(value) });

let server;
test.afterEach(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
});

async function start(ttlMs, now) {
  const calls = [], replies = [];
  const mockFetch = async (url, options) => {
    calls.push(new Request(url, options));
    return replies.shift() ?? answer(plan);
  };
  server = createServer(createOpenAiHandler({ fetch: mockFetch, ttlMs, now }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  function send(method, headers, body) {
    return new Promise((resolve, reject) => {
      const req = request(origin + "/agc/api/openai", { method, headers }, res => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", chunk => { text += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
        res.on("error", reject);
      });
      req.on("error", reject);
      req.end(body);
    });
  }
  const post = (body, headers = {}) => send("POST", { origin, "content-type": "application/json", ...headers }, JSON.stringify(body));
  async function connect(secret = key) {
    const result = await post({ key: secret });
    expect(result.status).toBe(200);
    expect(result.headers["cache-control"]).toContain("no-store");
    expect(result.text).not.toContain(secret);
    const { token } = JSON.parse(result.text);
    expect(token).toEqual(expect.any(String));
    expect(token.length).toBeGreaterThanOrEqual(20);
    return token;
  }
  return { post, send, connect, calls, replies };
}

test("OpenAI setup is local, same-origin and refuses extra or oversized data", async () => {
  const { send, post, connect, calls } = await start();
  const discovery = await send("GET", { "sec-fetch-site": "same-origin" });
  expect(discovery.status).toBe(200);
  expect(JSON.parse(discovery.text)).toMatchObject({ available: true });
  expect((await send("POST", { "content-type": "application/json" }, JSON.stringify({ key }))).status).toBe(403);
  for (const headers of [
    { origin: "https://example.invalid" }, { "sec-fetch-site": "cross-site" },
    { host: "localhost:1", origin: "http://localhost:1" },
  ]) expect((await post({ key }, headers)).status).toBe(403);
  expect((await post({ key }, { "content-type": "text/plain" })).status).toBe(415);
  expect((await post({ key: "a".repeat(2048) })).status).toBe(413);
  const token = await connect();
  for (const body of [{ key: "invalid" }, { key: "sk-admin-" + "x".repeat(32) }, { key, prompt }, { token, prompt: key }, { token, prompt, scan: {} },
    { token, prompt: "  " }, { token, prompt: "a".repeat(401) }])
    expect((await post(body)).status).toBe(400);
  expect(calls).toHaveLength(0);
});

test("the loopback server accepts larger UTF-8 exchanges only in chat mode", async () => {
  const { post, connect, calls, replies } = await start();
  const token = await connect();
  const text = "Previous request: " + "🌊".repeat(200) + "\nAssistant: " + "🏝".repeat(350) + "\nCurrent request: yes";
  expect(Buffer.byteLength(text)).toBeGreaterThan(2048);
  expect((await post({ token, prompt: text })).status).toBe(413);
  expect((await post({ token, chat: true, prompt: "x".repeat(16384) })).status).toBe(413);
  expect(calls).toHaveLength(0);
  const response = { reply: "Which island?", groups: [], commands: [] };
  replies.push(answer(response));
  const result = await post({ token, chat: true, prompt: text });
  expect(JSON.parse(result.text)).toEqual({ plan: response });
  expect(calls).toHaveLength(1);
  expect(await calls[0].json()).toMatchObject({ store: false, input: text });
});

test("separate tabs use their own key only for explicit, structured previews", async () => {
  const { post, connect, calls } = await start();
  const first = await connect(), second = await connect(key + "B");
  expect(first).not.toBe(second);
  expect(calls).toHaveLength(0);
  const result = await post({ token: first, prompt });
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text)).toEqual({ plan });
  expect(calls).toHaveLength(1);
  const [call] = calls;
  expect(call.url).toBe("https://api.openai.com/v1/responses");
  expect(call.method).toBe("POST");
  expect(call.redirect).toBe("error");
  expect(call.headers.get("authorization")).toBe("Bearer " + key);
  const body = await call.text();
  expect(body).toContain(prompt);
  expect(body).not.toContain(key);
  expect(body).not.toContain(first);
  const { store, text: { format } } = JSON.parse(body);
  expect(store).toBe(false);
  expect(format).toMatchObject({ type: "json_schema", strict: true, schema: { additionalProperties: false } });
  expect(format.schema.required.sort()).toEqual(Object.keys(plan).sort());
  expect((await post({ token: first, disconnect: true })).status).toBe(200);
  expect((await post({ token: first, prompt })).status).toBe(401);
  expect((await post({ token: second, prompt })).status).toBe(200);
  expect(calls).toHaveLength(2);
  expect(calls[1].headers.get("authorization")).toBe("Bearer " + key + "B");
});

test("each preview renews eight hours of idle time and sleep cannot extend it", async () => {
  let time = 0;
  const hour = 60 * 60 * 1000;
  const { connect, post, calls } = await start(undefined, () => time);
  const first = await connect(), other = await connect();
  time = 7 * hour;
  expect((await post({ token: first, prompt })).status).toBe(200);
  time = 8 * hour;
  expect((await post({ token: other, prompt })).status).toBe(401);
  time = 15 * hour - 1;
  expect((await post({ token: first, prompt })).status).toBe(200);
  time += 8 * hour;
  expect((await post({ token: first, prompt })).status).toBe(401);
  expect(calls).toHaveLength(2);
});

test("expired OpenAI sessions cannot spend credits", async () => {
  const { connect, post, calls } = await start(20);
  const token = await connect();
  await delay(60);
  expect((await post({ token, prompt })).status).toBe(401);
  expect(calls).toHaveLength(0);
});

test("OpenAI refusals, unsafe plans and provider errors never reach the editor verbatim", async () => {
  const { connect, post, replies, calls } = await start();
  const token = await connect();
  replies.push(answer({ ...plan, script: key }), output({ type: "refusal", refusal: key }),
    Response.json({ error: { message: key } }, { status: 401 }));
  for (let i = 1; i <= 3; i++) {
    const result = await post({ token, prompt });
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.text).not.toContain(key);
    expect(result.text).not.toContain(token);
    expect(calls).toHaveLength(i);
  }
});

test('one-request mode counts an attempt before dispatch, even on failure or concurrent previews', async () => {
  const { post, calls, replies, connect } = await start();
  for (const body of [{ key, single: 1 }, { key, single: true, prompt }, { key, single: 'true' }])
    expect((await post(body)).status).toBe(400);
  const token = JSON.parse((await post({ key, single: true })).text).token;
  let release;
  replies.push(new Promise(resolve => { release = resolve; }));
  const first = post({ token, prompt });
  await expect.poll(() => calls.length).toBe(1);
  try {
    expect(await post({ token, prompt })).toMatchObject({ status: 409, text: JSON.stringify({error:'limit'}) });
  } finally {
    release(Response.json({}, { status: 429 }));
  }
  expect((await first).status).toBe(429);
  expect((await post({ token, prompt })).status).toBe(409);
  expect(calls).toHaveLength(1);
  expect((await post({ token: await connect(), prompt })).status).toBe(200);
  expect(calls).toHaveLength(2);
  expect((await post({ token, disconnect:true })).status).toBe(200);
});

test('a mission is explicit, strictly bounded and cannot carry code or a map', async () => {
  const { post, connect, calls, replies } = await start();
  const token = await connect();
  const body = { token, prompt: 'Give me a spooky 45-second treasure hunt.', mission: true };
  const design = { items: ['coin','star'], enemies: [
    { behavior: 'chase', pace: 'slow', trigger: 'activate', pickup: 1 },
  ], checkpoint: true, seconds: 45, lighting: 'night' };
  for (const bad of [{ ...body, mission: false }, { ...body, scene: {} }, { token, disconnect: true, mission: true }])
    expect((await post(bad)).status).toBe(400);
  expect(calls).toHaveLength(0);
  replies.push(answer(design), answer({ ...design, script: 'bad' }), answer({ ...design, items: [] }),
    answer({ ...design, enemies: [{ ...design.enemies[0], pickup: 4 }] }), answer(plan), answer(design));
  expect(JSON.parse((await post(body)).text)).toEqual({ plan: design });
  const payload = await calls[0].json();
  expect(payload).toMatchObject({ store: false, input: body.prompt, text: { format: {
    name: 'collection_mission', strict: true, schema: { additionalProperties: false },
  } } });
  expect(payload.text.format.schema.required.sort()).toEqual(Object.keys(design).sort());
  for (let i = 0; i < 4; i++) expect((await post(body)).status).toBe(422);
  expect((await post({ token, prompt })).status).toBe(422);
});
