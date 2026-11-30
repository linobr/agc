import { test, expect } from '@playwright/test';
import { makePlayableHTML, readPlayableData, PLAYABLE_TEMPLATE_MARKER, MAX_EMBEDDED_SCAN_BYTES } from '../src/playable-export.js';

const open = '<script type="application/json" id="agcOfflineGame">';
const close = '</script>';
const template = open + PLAYABLE_TEMPLATE_MARKER + close;

test('playable data preserves UTF-8 settings and all original scan bytes', () => {
  const project = JSON.stringify({ label: 'Überlauf <Fundstück>' });
  const scan = Uint8Array.from([0, 1, 127, 128, 254, 255]);
  const html = makePlayableHTML(template, project, scan);
  expect(html).not.toContain('Fundstück');
  const data = readPlayableData(html.slice(open.length, -close.length), 1024);
  expect(new TextDecoder().decode(data.project)).toBe(project);
  expect(data.scan).toEqual(scan);
});

test('playable serialization enforces its own template and byte limits', () => {
  expect(() => makePlayableHTML('<p>Page unavailable</p>', '{}', null)).toThrow(/template is unavailable/);
  expect(() => makePlayableHTML(template, '{}', new Uint8Array(MAX_EMBEDDED_SCAN_BYTES + 1))).toThrow(/16 MiB/);
  expect(() => readPlayableData('{"project":"AAAB","scan":""}', 2)).toThrow(/size limit/);
});
