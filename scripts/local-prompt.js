import { execFile, spawnSync } from "node:child_process";
import { release } from "node:os";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./game-prompt.swift", import.meta.url));
const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const unsupported = { action: "unsupported", gems: 0, enemies: 0, behavior: "patrol", pace: "normal" };
const maxBytes = 2048;

function isLocalRequest({ socket, headers, method }) {
  if (!loopback.has(socket.remoteAddress) || !loopback.has(socket.localAddress)) return false;
  const port = socket.localPort === (socket.encrypted ? 443 : 80) ? "" : `:${socket.localPort}`;
  if (!["localhost", "127.0.0.1", "[::1]"].some(name => headers.host === name + port)) return false;
  const site = headers["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  // Browsers normally omit Origin on same-origin fetch GET requests.
  if (method === "GET" && headers.origin === undefined) return site === "same-origin";
  return headers.origin === `${socket.encrypted ? "https" : "http"}://${headers.host}`;
}

async function readPrompt(req) {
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
    if (typeof body?.prompt !== "string" || Object.keys(body).length !== 1 ||
        !body.prompt.trim() || [...body.prompt].length > 400 || !body.prompt.isWellFormed()) return 400;
    return body.prompt.trim();
  } catch {
    return 400;
  } finally {
    clearTimeout(timer);
    req.resume();
  }
}

// Fixed executable and script. Only the prompt text goes to stdin, never shell
// arguments, the scan, or application state. Keep Swift diagnostics private.
function runModel(prompt, res) {
  return new Promise((resolve, reject) => {
    const args = prompt ? [script] : [script, "--available"];
    const child = execFile("/usr/bin/swift", args, {
      timeout: 20000, killSignal: "SIGKILL", maxBuffer: 8192,
    }, (error, stdout) => error ? reject(error) : resolve(stdout.trim()));
    const cancel = () => child.kill("SIGKILL");
    res.once("close", cancel);
    child.once("close", () => res.off("close", cancel));
    child.stdin.on("error", reject);
    child.stdin.end(prompt);
  });
}

function readPlan(output, prompt) {
  const { action, gems, enemies, behavior, pace } = JSON.parse(output);
  if (!["create", "add", "remove", "tune"].includes(action) ||
      !["patrol", "guard", "chase"].includes(behavior) || !["normal", "slow", "fast"].includes(pace) ||
      !Number.isInteger(gems) || gems < 0 || gems > 5 || !Number.isInteger(enemies) || enemies < 0 || enemies > 4 ||
      (action === "create" && !gems) || (action === "add" && !enemies)) return unsupported;
  // A model may round a fractional count or silently cap an excessive one.
  if (/\d[.,]\d|[-−]\s*\d/.test(prompt) ||
      prompt.match(/\d+/g)?.some(n => Number(n) > (action === "add" ? 4 : 5))) return unsupported;
  return {
    action, gems: action === "create" ? gems : 0,
    enemies: action === "create" || action === "add" ? enemies : 0,
    behavior, pace,
  };
}

function install(server) {
  const path = `${server.config.base}api/game-prompt`;
  // The /usr/bin/swift shim can prompt to install developer tools. Avoid that
  // on Macs without a selected toolchain, even for the first availability probe.
  const supported = process.platform === "darwin" && Number.parseInt(release(), 10) >= 25 &&
    spawnSync("/usr/bin/xcode-select", ["-p"], { stdio: "ignore", timeout: 1500 }).status === 0;
  let busy = false;
  let availableUntil = 0;
  server.middlewares.use(async (req, res, next) => {
    if (req.url !== path) return next();
    function send(status, data = { available: false }) {
      if (res.destroyed) return;
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(data));
    }
    if (!isLocalRequest(req)) return send(403);
    if (!["GET", "POST"].includes(req.method)) return send(405);
    const prompt = req.method === "POST" ? await readPrompt(req) : undefined;
    if (typeof prompt === "number") return send(prompt);
    const unavailable = () => send(prompt ? 503 : 200);
    if (!supported || res.destroyed) return unavailable();
    if (!prompt && Date.now() < availableUntil) return send(200, { available: true });
    if (busy) return unavailable();
    busy = true;
    try {
      const output = await runModel(prompt, res);
      if (!prompt && output !== "available") return unavailable();
      const result = prompt ? readPlan(output, prompt) : { available: true };
      availableUntil = Date.now() + 30000;
      send(200, result);
    } catch {
      availableUntil = 0;
      unavailable();
    } finally {
      busy = false;
    }
  });
}

export function localPrompt() {
  return {
    name: "agc-local-prompt",
    apply: "serve",
    configureServer: install,
    configurePreviewServer: install,
  };
}
