import { containsKey } from '../src/prompt-plan.mjs';

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const maxBytes = 2048;

export function isLocalRequest({ socket, headers, method }) {
  if (!loopback.has(socket.remoteAddress) || !loopback.has(socket.localAddress)) return false;
  const port = socket.localPort === (socket.encrypted ? 443 : 80) ? "" : `:${socket.localPort}`;
  if (!["localhost", "127.0.0.1", "[::1]"].some(name => headers.host === name + port)) return false;
  const site = headers["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  // Browsers normally omit Origin on same-origin fetch GET requests.
  if (method === "GET" && headers.origin === undefined) return site === "same-origin";
  return headers.origin === `${socket.encrypted ? "https" : "http"}://${headers.host}`;
}

export async function readJson(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers["content-type"] ?? "")) return 415;
  if (Number(req.headers["content-length"]) > maxBytes) return 413;
  const chunks = [];
  let size = 0;
  const timer = setTimeout(() => req.destroy(), 5000);
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxBytes) return 413;
      chunks.push(chunk);
    }
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return body && typeof body === "object" && !Array.isArray(body) ? body : 400;
  } catch {
    return 400;
  } finally {
    clearTimeout(timer);
    req.resume();
  }
}

export function validPrompt(text) {
  return typeof text === "string" && !!text.trim() && [...text].length <= 400 && text.isWellFormed() &&
    !containsKey(text);
}
