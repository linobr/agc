import { plannerEndpoint } from "./src/web-planner.js";
import { defineConfig } from "vite";
import { basisRuntime } from './scripts/basis-runtime.mjs';
import { catalogBase, tevyBase } from "./src/online-catalog.mjs";
import { playableTemplate } from "./scripts/playable-template.js";
import { portableEditor } from "./scripts/portable-editor.js";
import { browserVision } from './scripts/browser-vision.js';
import { browserCutout } from './scripts/browser-cutout.mjs';
import { cutoutModel } from './src/browser-cutout.js';
import { localPrompt } from "./scripts/local-prompt.js";

// GitHub Pages serves static HTML. Keep policy in the production document.
const privateOrigin = process.env.VITE_AGC_PRIVATE_ORIGIN;
if(privateOrigin && (!privateOrigin.startsWith('https://') || !plannerEndpoint(privateOrigin+'/v1/plan') ||
    process.env.VITE_AGC_PLANNER_URL)) throw Error('Specify a single HTTPS editor origin for the private build');
const planner = plannerEndpoint(process.env.VITE_AGC_PLANNER_URL);
const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  privateOrigin ? "connect-src 'self' data: blob:" : "connect-src 'self' data: blob: " + catalogBase + ' ' + tevyBase +
    " https://huggingface.co https://us.aws.cdn.hf.co " + cutoutModel.url + (planner ? " " + new URL(planner).origin : ""),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export default defineConfig({
  base: "/agc/",
  // The public editor compares its loaded script with the deployed entry.
  build: { manifest: 'editor-version.json' },
  // Discover worker-only addons up front so the first mesh import in dev
  // doesn't force Vite to reload the editor and lose unsaved changes.
  optimizeDeps: {
    include: ["three/addons/loaders/OBJLoader.js", "three/addons/loaders/PLYLoader.js", "three/addons/loaders/STLLoader.js"],
  },
  server: { host: "127.0.0.1", strictPort: true, watch: { ignored: ['**/test-results/**', '**/playwright-report/**'] }, headers: { "X-Frame-Options": "DENY" } },
  preview: { host: "127.0.0.1", strictPort: true, headers: { "X-Frame-Options": "DENY" } },
  plugins: [{
    name: "agc-content-security-policy",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: () => [{
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy },
        injectTo: "head-prepend",
      }],
    },
  }, browserVision(), browserCutout(), basisRuntime(), playableTemplate(), ...(!privateOrigin?[portableEditor(),localPrompt()]:[])],
});
