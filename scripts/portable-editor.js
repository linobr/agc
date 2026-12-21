import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { ALL_MODELS, LIBRARY } from '../src/asset-catalog.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const instructions = `AGC local editor

Windows quick start in German: https://linobr.github.io/agc/windows.html

1. Install Node.js 22 or newer from https://nodejs.org/ if needed.
2. Extract the entire ZIP. No npm install is required.
3. On Windows double-click Start AGC.cmd. On macOS the unsigned starter
   Start AGC.command may be blocked. If you trust the source, open Terminal
   in the extracted folder and run node agc.mjs --open. The separate Mac
   app, when available, includes Node.js and needs no Terminal.
   Your default browser should open. You can also follow the local link
   in the terminal. Keep the terminal open while editing.
4. Try the example or choose Open Project and select your .agc file.
   Keep your original model or a downloaded GLB copy with it.
5. Save your project before stopping AGC with Ctrl+C in the terminal.

For a manual start on any supported system, open a terminal in the extracted
folder, run node agc.mjs and follow the link it prints. Use the address from
this launch. AGC normally uses http://127.0.0.1:41683/agc/ and chooses a
temporary address if that port is busy. Browser drafts and preferences are
specific to the address and browser profile.

Import a single GLB up to 250 MiB, or an embedded glTF, OBJ, STL, PLY or
OFF mesh up to 32 MiB. External files and loose points are not supported.
Check room dimensions in Advanced > Walk > Scan size before adding objects.
For a correction, enter the longest horizontal side of the scan in metres.
Drag or use two fingers on a trackpad to look in any direction while playing.
Press V for first person and C to reset the camera. WASD moves relative to
the new view. Press Space to jump and Esc to leave a test.

Scan items (optional, on this computer)
Choose Scan items to mark a surface by hand. Refine 3D item previews a
tabletop cut in millimetres without a model download. Export GLB saves
a standalone copy. Save to My items stores a copy in this browser profile
and site. Place it in a different scene with My items > Place in scene.
Placed copies are embedded in your project, drafts and playable export.
Back up your items before clearing site data. For optional recognition,
choose Search by name (about 360 MB) or Discover items (about 434 MB).
Both use a shared model, about 638 MB in total plus 28 MB of tools.
Scan images and search terms stay on this device during recognition.
Choose Remove saved browser models to clear search and cutout models.
For a separate local installation with Node.js 22+ and npm instead,
run Set up scan AI.command
(Mac) or Set up scan AI.cmd (Windows) once. From a terminal in this folder:
node scripts/vision/setup.mjs
This downloads local models and their runtime. Allow 3 GB of free space.
Use the local editor here, reopen Scan items, then choose Find items to
discover objects, or enter an English name like "fidget spinner". Rendered
views go only to this computer. No API key is needed. Review the location
and choose an action. Extract 3D item saves a separate GLB of the visible
surface. Check the preview before saving. In the browser this can also
start from a manually marked spot and downloads about 18 MB on first use.
Use "Turn all items in my scan into collectibles" to preview a group.
Enhance scan works without models. Advanced > Scan > Options > Save AI
texture copy uses the installed model or a browser download. The new GLB contains the original
images too. Keep both files private. See docs/texture.md for details.

Type in the AI Prompt chat on the right. Use + to pick an editable preset.
Press Enter for a local preview or Shift+Enter for a new line. Review each
change before applying or discarding it. You can collapse the chat and
reopen it with AI Prompt. Recent messages stay in memory for this scene.
Choose + then AI chat. Search 3D libraries first matches simple object
lists against bundled Kenney, Grab3D and tevy models. Check the names and any
missing items, then choose Apply changes. Browse all packs in + > 3D
library. Uncheck the search option to request a custom design.

Check online for missing models is optional. AGC checks GitHub for Kenney
matches. The tevy catalog is built in. GitHub or tevy.dev receives only
file requests, never your prompt, scan or API key. Browse online models
locally in + > 3D library. Opening a project with online
models may require downloading the models again. Export a playable ZIP
to play without a connection.

You can also ask questions or combine changes. Preview with
OpenAI can use API credits. For replies such as "you decide" after a question,
Include previous exchange is checked automatically. Review what will be sent
or uncheck it to send just the current message. A new command starts fresh.
Each message allows 400 characters, up to 2,400 with visible context.
Include game summary once adds the shown counts and settings for this
request only. Your scan and the rest of the conversation stay here.

For a free preview try "Add a lighthouse and make the floor launch me up".
Click a walkable spot, apply both edits and walk there in Walk Test.

On Pine Island, apply each command in turn. German commands also work.

1. Turn this scan into a treasure hunt with two stars and a guard.
2. Add a coin to the map.
3. Once I pick up the first star, turn off the guard.
4. Make it nighttime.

Choose Game Test. Walk forward with W to collect both stars and the coin,
then return to the start with S. Press Space to jump or Esc to edit again.

Try AI Prompt > + > Mission > Moonlight escape. Preview and apply the
mission. The star wakes a chaser. Collect the chest and run back to the goal.
All three example missions work without an API key.

In AI Prompt > + > Objects, try "Add two trees and a bench" for free. Use OpenAI
for custom shapes like "Build a windmill with red blades". You can move, turn
or resize these decorations. They do not block players. Save the project and
keep the model or a GLB copy with it. Decorations require v9 or newer and jump pads
require v10 or newer. Library models require v11 or newer. Portal pairs use v12.
Rotating scan copies require v13 and the original scan. Projects and drafts
store the selection frame, optional binary outline and spin speed.
Walk onto a blue pad to travel. Step off the other pad to use it again.
Keep the library folder in place. A playable ZIP includes each model your game uses once.

Use + > 3D library to choose up to 8 models in one prompt.
Add a lighthouse, apply it, then try "Place a boat next to the lighthouse".
Select the lighthouse in Objects. Under In game, preview a jump pad,
checkpoint or finish goal. The action moves with the model.

For a guided test, open How do I test my key? > Try one request on Pine
Island. A new tab opens with a prompt and the single-request limit enabled.

OpenAI is optional. Enter your key only in the local editor or confirmation
window. Choose Preview with OpenAI explicitly to request a preview that can
use API credits. Keep key files outside this folder.
If you are editing on linobr.github.io/agc/ and this launch shows port
41683, choose AI setup > Use AGC Local for this tab on the website. Check the
prompt before the countdown ends. Show AGC Local brings the review window
forward. With a compatible web editor, AGC Local reuses your key for this
tab by default after the first confirmation. Leave the local window open.
For one request only, open Advanced options in that window and uncheck
Keep key for this tab before confirming.
In AI chat, Send the next 5 chats from the editor is off by default. With
key reuse on, you can enable it under Advanced options for a tab you trust.
After confirming locally, click Preview with OpenAI for each of up to five
more chats. Each click can spend credits without a local prompt. Failed
attempts count. After five, confirm locally again. Other modes still require
local confirmation for each request.
Use Disconnect to finish. Reuse also ends when you close the local window,
reload the editor or leave the session idle for 8 hours.
On another port, work directly in the local editor.
`;

const macStarter = `#!/bin/sh
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export PATH
if ! command -v node >/dev/null 2>&1; then
  echo 'Install Node.js 22 or newer from https://nodejs.org/ and start AGC again.'
elif node "$(dirname "$0")/agc.mjs" --open; then
  exit 0
fi
echo 'Press Return to close.'
read -r reply
exit 1
`;

const windowsStarter = `@echo off
setlocal DisableDelayedExpansion
for %%N in (node.exe) do set "NODE_EXE=%%~$PATH:N"
if not defined NODE_EXE (
  echo Install Node.js 22 or newer from https://nodejs.org/ and start AGC again.
  pause
  exit /b 1
)
"%NODE_EXE%" "%~dp0agc.mjs" --open
if errorlevel 1 pause
`.replace(/\n/g, '\r\n');

const setupMac = `#!/bin/sh
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export PATH
echo 'Install optional local scan recognition? Allow 3 GB for models and tools.'
printf 'Type yes to download: '
read -r reply
if [ "$reply" = yes ]; then
  node "$(dirname "$0")/scripts/vision/setup.mjs"
  echo 'Press Return to close.'
  read -r reply
fi
`;
const setupWindows = `@echo off
setlocal DisableDelayedExpansion
echo Install optional local scan recognition? Allow 3 GB for models and tools.
choice /c YN /m "Download and install"
if errorlevel 2 exit /b
for %%N in (node.exe) do set "NODE_EXE=%%~$PATH:N"
if not defined NODE_EXE (
  echo Install Node.js 22 or newer with npm first.
) else (
  "%NODE_EXE%" "%~dp0scripts\\vision\\setup.mjs"
)
pause
`.replace(/\n/g, '\r\n');

// Small ZIP32 archive with fixed ASCII names and one central record per file.
// Node's zlib handles compression and CRCs without external programs.
function zip(entries) {
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, data, executable] of entries) {
    const packed = deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12); // 1980-01-01
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4); // Unix creator so extractors preserve the macOS launcher's mode.
    local.copy(central, 6, 4);
    central.writeUInt32LE((executable ? 0o100755 : 0o100644) * 65536, 38);
    central.writeUInt32LE(offset, 42);
    const path = Buffer.from(name);
    parts.push(local, path, packed);
    directory.push(central, path);
    offset += local.length + path.length + packed.length;
  }
  const records = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(records.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, records, end]);
}

export function portableEditor() {
  return {
    name: 'agc-portable-editor',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      // Ship only catalogued files. Never include unrelated uploads from public/.
      const assets = [
        'index.html', 'windows.html', 'examples/pine-island.agc', 'examples/pine-island.glb',
        'assets/agc-playable-template.html', 'play/example/index.html',
        ...new Set([...LIBRARY.map(e => e.file), ...ALL_MODELS.map(e => e.thumb)]),
        ...Object.keys(bundle).filter(name =>
          /^assets\/(?:index|scan-analysis\.worker|model-import\.worker|browser-(?:texture|vision)\.worker)-[\w-]+\.(?:js|css)$/.test(name) ||
          /^(?:browser-vision|cutout|basis)\/[\w./-]+\.(?:m?js|wasm|txt)$/.test(name)).sort(),
      ];
      const server = read('scripts/portable-server.mjs').toString()
        .replace('[/* AGC_ASSETS */]', JSON.stringify(assets));
      const entries = [
        ['README.txt', Buffer.from(instructions)], ['agc.mjs', Buffer.from(server)],
        ['Start AGC.command', Buffer.from(macStarter), true],
        ['Start AGC.cmd', Buffer.from(windowsStarter)],
        ['Set up scan AI.command', Buffer.from(setupMac), true],
        ['Set up scan AI.cmd', Buffer.from(setupWindows)],
        ...['scripts/scan-vision.mjs', 'scripts/scan-inference.mjs',
          'scripts/vision/engine.mjs', 'scripts/vision/recognize.mjs', 'scripts/vision/ready.mjs', 'scripts/vision/assets.mjs',
          'scripts/vision/setup.mjs', 'scripts/vision/package.json', 'scripts/vision/package-lock.json',
          'scripts/vision/texture.mjs', 'scripts/vision/texture-glb.mjs', 'scripts/vision/texture-pixels.mjs', 'docs/texture.md',
          'scripts/segmentation/assets.mjs', 'scripts/segmentation/setup.mjs',
          'LICENSE', 'scripts/openai-prompt.mjs', 'scripts/loopback.mjs', 'src/prompt-plan.mjs', 'src/key-checks.mjs',
          'src/asset-catalog.mjs', 'src/cozy-catalog.mjs', 'src/kenney-catalog.mjs',
          'src/tevy-catalog.mjs', 'src/tevy-rows.mjs', 'src/online-catalog.mjs', 'src/online-rows.mjs'].map(name => [name, read(name)]),
        ...assets.map(name => ['agc/' + name, readFileSync(join(dir, name))]),
      ];
      writeFileSync(join(dir, 'agc-local.zip'), zip(entries));
    },
  };
}
