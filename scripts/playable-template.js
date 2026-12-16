import { embedBasis } from './basis-runtime.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makePlayableHTML, PLAYABLE_TEMPLATE_MARKER } from '../src/playable-export.js';

const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const licenseText = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').trim();
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function playableTemplate() {
  return {
    name: 'agc-playable-template',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const index = bundle['index.html']?.source?.toString();
        const entries = Object.values(bundle).filter(asset => index?.includes(`/${asset.fileName}"`));
        const chunks = entries.filter(asset => asset.type === 'chunk');
        const styles = entries.filter(asset => asset.type === 'asset' && asset.fileName.endsWith('.css'));
        const script = embedBasis(chunks[0]?.code?.replaceAll('\r\n', '\n') || '');
        const stylesheet = styles[0]?.source?.toString().replaceAll('\r\n', '\n');
        if (!index || chunks.length !== 1 || styles.length !== 1 || !script || !stylesheet ||
            chunks[0].imports.length || chunks[0].dynamicImports.length || /<\/script\b/i.test(script) || /<\/style\b/i.test(stylesheet)) {
          this.error('A playable HTML export requires one self-contained script and stylesheet.');
        }
        const csp = [
          "default-src 'none'",
          `script-src ${hash(script)} 'wasm-unsafe-eval'`,
          `style-src ${hash(stylesheet)}`,
          'img-src data: blob:',
          'connect-src data: blob:',
          'worker-src blob:',
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
        const notices = [
          ['AGC', 'LICENSE'],
          ['Three.js', 'node_modules/three/LICENSE'],
          ['cannon-es', 'node_modules/cannon-es/LICENSE'],
          ['meshoptimizer', 'node_modules/meshoptimizer/LICENSE.md'],
          ['MiniSearch', 'node_modules/minisearch/LICENSE.txt'],
          ['three-mesh-bvh', 'node_modules/three-mesh-bvh/LICENSE'],
          ['Basis Universal', 'scripts/basis.LICENSE.txt'],
        ].map(([name, path]) => `<h2>${name}</h2><pre>${escapeHtml(licenseText(path))}</pre>`).join('');
        const html = index
          .replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '')
          .replace(/<link\b[^>]*>/gi, '')
          .replace(/\sstyle=(["']).*?\1/gi, '')
          .replace(/<script\b[^>]*\bsrc=[^>]*>\s*<\/script>/gi, '')
          .replace(/<title>[^<]*<\/title>/i, '<title>AGC · Playable game</title>')
          // Keep the charset declaration in the first 1024 bytes. Without an
          // HTTP charset, decoding non-ASCII CSS early can break its CSP hash.
          .replace('<head>', () => `<head>\n<meta http-equiv="Content-Security-Policy" content="${csp}">`)
          .replace('</head>', () => `<style>${stylesheet}</style>\n</head>`)
          .replace('<body>', '<body class="agc-offline-player">')
          .replace('</body>', () => `<script type="application/json" id="agcOfflineGame">${PLAYABLE_TEMPLATE_MARKER}</script>\n<template id="agcPlayableLicenses">${notices}</template>\n<script type="module">${script}</script>\n</body>`);
        this.emitFile({ type: 'asset', fileName: 'assets/agc-playable-template.html', source: html });
        const exampleProject = readFileSync(new URL('../public/examples/pine-island.agc', import.meta.url), 'utf8');
        const exampleScan = readFileSync(new URL('../public/examples/pine-island.glb', import.meta.url));
        this.emitFile({
          type: 'asset', fileName: 'play/example/index.html', source: makePlayableHTML(html, exampleProject, exampleScan),
        });
      },
    },
  };
}
