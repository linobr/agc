import { execFile, spawnSync } from "node:child_process";
import { createOpenAiHandler } from "./openai-prompt.mjs";
import { isLocalRequest, readJson, validPrompt } from "./loopback.mjs";
import { release } from "node:os";
import { createVisionHandler, visionPath } from "./scan-vision.mjs";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./game-prompt.swift", import.meta.url));
const unsupported = { action: "unsupported", gems: 0, enemies: 0, behavior: "patrol", pace: "normal" };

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
  const openAi = createOpenAiHandler();
  const vision = createVisionHandler();
  const path = `${server.config.base}api/game-prompt`;
  // The /usr/bin/swift shim can prompt to install developer tools. Avoid that
  // on Macs without a selected toolchain, even for the first availability probe.
  const supported = process.platform === "darwin" && Number.parseInt(release(), 10) >= 25 &&
    spawnSync("/usr/bin/xcode-select", ["-p"], { stdio: "ignore", timeout: 1500 }).status === 0;
  let busy = false;
  let availableUntil = 0;
  server.middlewares.use(async (req, res, next) => {
    if (visionPath(req.url)) return vision(req, res);
    if (req.url === server.config.base + "api/openai") return openAi(req, res);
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
    const body = req.method === "POST" ? await readJson(req) : undefined;
    if (typeof body === "number") return send(body);
    if (body && (Object.keys(body).length !== 1 || !validPrompt(body.prompt))) return send(400);
    const prompt = body?.prompt.trim();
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
