import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { localPrompt } from "../scripts/local-prompt.js";

const endpoint = "/agc/api/game-prompt";
const json = { "content-type": "application/json" };
let server, origin;

test.beforeAll(async () => {
  // Simulate an unsupported host only during synchronous installation. No
  // developer tools or local language model should run, even on a capable Mac.
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  let middleware;
  try {
    Object.defineProperty(process, "platform", { value: "linux" });
    localPrompt().configureServer({
      config: { base: "/agc/" },
      middlewares: { use(handler) { middleware = handler; } },
    });
  } finally {
    Object.defineProperty(process, "platform", platform);
  }
  server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
});

function send(method, headers, body, path = endpoint) {
  return new Promise((resolve, reject) => {
    const req = request(origin + path, { method, headers }, res => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
      res.on("error", reject);
    });
    req.on("error", reject);
    if (Array.isArray(body)) {
      for (const chunk of body) req.write(chunk);
      req.end();
    } else req.end(body);
  });
}

test("local prompt discovery accepts same-origin browser GET and reports an unavailable model", async () => {
  for (const headers of [{ origin }, { "sec-fetch-site": "same-origin" }]) {
    const result = await send("GET", headers);
    expect(result.status).toBe(200);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(result.text)).toEqual({ available: false });
  }
  expect((await send("GET", {})).status).toBe(403);
  expect((await send("GET", { origin: "https://example.invalid" })).status).toBe(403);
  expect((await send("GET", { origin }, undefined, "/api/game-prompt")).status).toBe(404);
});

test("local prompt rejects a foreign origin, host or port and requires Origin on POST", async () => {
  const body = JSON.stringify({ prompt: "Test" });
  const foreignHost = `example.invalid:${server.address().port}`;
  for (const headers of [
    {}, { "sec-fetch-site": "same-origin" }, { origin: "null" }, { origin: "https://example.invalid" },
    { origin, "sec-fetch-site": "cross-site" }, { host: "localhost:1", origin: "http://localhost:1" },
    { host: foreignHost, origin: `http://${foreignHost}` },
  ]) {
    expect((await send("POST", { ...json, ...headers }, body)).status).toBe(403);
  }
  expect((await send("PUT", { origin, ...json }, body)).status).toBe(405);
});

test("local prompt requires only non-blank, well-formed JSON prompt text", async () => {
  const body = JSON.stringify({ prompt: "Test" });
  expect((await send("POST", { origin, "content-type": "text/plain" }, body)).status).toBe(415);
  for (const invalid of [
    "{", "null", "[]", "{}", '{"prompt":42}', '{"prompt":"   "}', '{"prompt":"Test","scan":{}}',
    JSON.stringify({ prompt: "\ud800" }),
    Buffer.concat([Buffer.from('{"prompt":"'), Buffer.of(0xff), Buffer.from('"}')]),
  ]) {
    expect((await send("POST", { origin, ...json }, invalid)).status).toBe(400);
  }
});

test("local prompt limits characters and bytes for both fixed-length and streamed bodies", async () => {
  const post = async body => (await send("POST", { origin, "content-type": "application/json; charset=UTF-8" }, body)).status;
  const body = JSON.stringify({ prompt: "Test" });
  // 503 means the input passed validation and reached the unavailable-model check.
  expect(await post(JSON.stringify({ prompt: "🎲".repeat(400) }))).toBe(503);
  expect(await post(JSON.stringify({ prompt: "a".repeat(401) }))).toBe(400);
  expect(await post(body.padEnd(2048))).toBe(503);
  expect(await post(body.padEnd(2049))).toBe(413);
  expect(await post([body.padEnd(1024), " ".repeat(1025)])).toBe(413);
});
