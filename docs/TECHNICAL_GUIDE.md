# AGC technical guide

[← Project overview](../README.md)

This guide covers editor controls, game rules, project files and testing. Run commands from the repository root. For the quick start and diagrams, see the [README](../README.md).

## Navigation

- [Editor controls](#controls)
- [No-code gameplay](#make-a-small-game-without-code)
- [Save/Open](#save-and-reopen-a-project)
- [Limits](#prototype-limits)
- [Checks](#checks)
- [Walkability and spawn](#walk-test-regions-steps-and-spawn)
- [Scan cleanup and optimization](#reversible-scan-cleanup-project-v5)
- [Recovery points](#source-and-recovery-points)

## Controls

**Try example** opens Pine Island. Rebuild its model and project from source with `node scripts/build-island.js`. The two generated files in `public/examples/` must stay together because the project includes the scan checksum. The smaller room fixture remains available for manual import checks.

- Select **Import 3D model**, use **Import model** in the editor or drop one mesh file into the viewport.
- Use Move / Rotate / Scale to edit the selected object's transform. Focus recenters the camera; Ground rests its bounds on the floor; Reset restores its import transform.
- Choose Static or Physics, then **Physics Test**. In test mode, click an object and drag it; release to let it fall. **Reset test** restores the exact edited transforms.
- Show collider overlays to inspect the current simplified bounds. Colliders are deliberately coarse boxes; they are not a repaired scan surface or a walkable-surface guarantee.
- The included primitives make repeatable physics checks possible without the private scan.

### Import formats and scale

GLB files up to 250 MiB use the original loader. AGC converts the following single-file formats locally, up to 32 MiB each. A mesh needs faces. Point clouds and external resources are unsupported.

| Format | Import details |
| --- | --- |
| glTF 2.0 | Embedded base64 buffers and PNG, JPEG or WebP images. Data is repacked into one binary chunk. |
| OBJ | Polygon faces with local vertex positions, normals, UVs and vertex colors. Groups are combined. No companion MTL or texture files are loaded. |
| STL | ASCII and binary triangles |
| PLY | ASCII or binary, either byte order. Vertex properties followed by triangle or quad faces with a single index list. |
| OFF | ASCII OFF or COFF polygon meshes |

OBJ, STL, PLY and OFF conversion allows up to 600,000 triangles. OBJ, PLY and OFF also allow up to 600,000 source vertices. Walk and cleanup budgets apply separately.

AGC treats one scene unit as one metre. Align Y up and compare a known length with **Advanced → Walk → Scan size** before adding primitives, decorations or gameplay. Metric room scans retain their 1:1 scale. Unit hints are estimates. If needed, enter the longer horizontal side of the bounding box in metres under **Longest side (m)** and choose **Set size**. AGC scales all axes around the floor center and recalculates Auto Spawn. Verify the result in **Walk Test**. **Undo size** restores the prior scale and walk settings while the fitted transform is intact.

Only a new standalone scan smaller than 1 m in all three dimensions without a valid start triggers an automatic 40 m trial. AGC rolls back if the trial fails. Projects and recovered drafts skip this step. **Fit scan to 40 m** is also available manually for eligible non-room scans with a horizontal extent under 4 m.

## Make a small game without code

**Create starter game** requires a valid spawn and a gameplay list that is empty or contains only jump pads. Pick 1–5 gems. AGC checks straight paths first and can turn at right angles in the same walkable region. It takes steps of 0.75 m, up to 20 outward steps. The first pickup is at least 2.25 m from the start. Each candidate needs floor support and player clearance. The controller replays the outward and return directions at 120 Hz. The search limits probes, physics contacts and replay attempts. Failure leaves the scene untouched. A verified route covers the base game before adding enemies. Tight corridors, jumps and disconnected floors can require manual placement.

**Undo starter game** remains available until a gameplay edit or reload. A generated route stores foot positions. The editor discards guidance when the spawn, terrain or checkpoint layout changes. A plain one-gem game can use direct guidance. Rule messages have priority over directions.

### Prompt and 3D preview

Type in the **AI Prompt** chat, even before loading a scan. The draft carries into the first scene. Once the player has a valid start, press **Enter** for a local preview. **Shift+Enter** inserts a new line. Paid requests require an explicit **Preview with OpenAI** action.

Use **+** for presets in **Edit game**, **Objects** and **Mission**. A preset fills the input for review. Collapse the chat to expand the scene and reopen it with **AI Prompt**. Recent messages stay in memory for the current scene. They are excluded from drafts, project files and exports. **+ → AI chat** accepts questions and mixed requests through the separate `chat: true` format. For short replies, design details or delegated choices such as “u decide”, the editor preselects **Include previous exchange** and displays the combined message. The original brief and latest question take priority over intermediate exchanges. Omitted pairs are flagged. Standalone commands clear the automatic selection. The user can deselect it before submission. Other requests require a manual check to include context. Each message allows up to 400 characters. The visible follow-up including context allows up to 2,400 characters. The web editor checks that AGC Local supports longer requests before sharing them. Older versions can still accept a short message on its own. Local result messages, scene labels and geometry are excluded. **Include game summary once** adds a visible line of counts and settings for that request only. It is off by default. A reply can ask a question or propose decorations and up to four supported actions. Local checks run before the combined preview. A scanned launch spot requires a click on walkable ground. **Advanced** shows one of Object, Scan, Gameplay, Walk or View at a time.

Try “Turn this scan into a treasure hunt with two stars and a guard” or “Make a game where I collect three gems and avoid a patrolling enemy”. The preview draws separate models and a dashed route in the viewport. Only applied changes are saved. **Apply changes** commits the proposed objects. **Replace gameplay** replaces all existing gameplay and rules. **Discard** closes the preview. **Undo** and **Redo** retain up to 20 applied edits in this tab. A new edit clears the redo branch. Changes to gameplay, spawn, walk data or lighting invalidate stale history and proposals.

The built-in commands support English and German. On loopback, Vite dev and preview can use the local Apple Foundation Models framework through Swift on a compatible Mac with the system model available. The optional endpoint accepts a same-origin JSON request containing only `prompt` (up to 400 characters and a 2 KiB request body). It processes one request at a time. Model output can specify an action, counts, behaviour and pace. All coordinates and IDs come from the editor. Projects and offline games contain the applied result only. They do not retain prompt text or depend on a model for playback.

To expand an existing route, try “Add a coin to the map”. To edit one enemy, “Turn the first guard into a chaser” changes its role and “Slow the first chaser down” changes its speed. “Enemy #2” refers to a name. “The second enemy” refers to the current list order. An ambiguous name blocks the edit. Use a separate prompt for lighting or a pickup rule such as “Once I pick up the first star, turn off the guard”.

A new game can have 1–5 gems and up to four new enemies per prompt. Adding an enemy to a blank scan also creates a gem and return goal. Other commands change or remove enemies in an existing game. A rule that targets an enemy must be edited before removing the group. If the Mac model is unavailable or disagrees with an explicit command, AGC identifies the local command in the preview. This fallback requires an unambiguous supported command. A conflicting OpenAI response is rejected without sending another request.

Under **+ → Edit game**, **Treasure run** creates a star, coin, chest and guard in a single local preview. **Star switch** adds a collected event that disables the guard. Each group in a mixed prompt needs an explicit number or article. If any placement fails, the proposal is discarded in full. Use ordinals to distinguish duplicates, for example “When I collect the second star, disable the first guard”. These changes reuse the existing gameplay and project formats.

With a key connected, only **Preview with OpenAI** can send a prompt to the local OpenAI relay. **Preview locally** uses built-in commands. The optional one-request setting is enforced by the relay for that session before dispatch. Cancelling or failing an attempt does not restore it. The UI counts attempts, not token usage or charges. The editor does not automatically retry. To exercise the packaged editor without an API key run `npm run build` and `node scripts/verify-portable.js`. This check unpacks the ZIP and preloads a fake provider in a separate local process. The fake provider ships only with the tests.

### Decorative objects

Use **+ → 3D library** to choose up to eight models. The picker shows 833 bundled models by default. **Include online models** adds 3,069 optional downloads. Online tevy models show a cube and transfer size. Filter by provider or collection and manage the selection across pages in the tray. At preview time, AGC asks before downloading any selected **↓ Online** files directly from the pinned revision. The unchanged model list preserves exact IDs even when display names repeat. The [bundled catalog](../src/asset-catalog.mjs) includes the [original 24 Grab3D models](asset-import.md), [53 Grab3D Cozy models](cozy-sources.md), [749 models from 12 Kenney packs](kenney-sources.md) and [7 from tevy](tevy.md). All are CC0.

In **+ → AI chat**, **Search 3D libraries first** is checked by default. For explicit object additions such as “Add a lighthouse, a palm tree and a fire pit”, **Preview library models** searches the bundled libraries in the browser. The [query parser](../src/library-query.js) uses names, aliases and compound nouns for placement. Broader tag matches help with browsing. No API key or paid request is needed. AGC Local supports these searches offline.

The parser accepts lists such as “Could you add a house, two trees and a moon puppy?” and quantities like “2x trees”. In AI chat, **Check online for missing models** is off by default. If enabled, submitting a library request with unmatched items can trigger a [GitHub catalog check](kenney-sources.md#optional-online-models) for up to 1,408 additional Kenney models. A [second provider](tevy.md) offers 1,661 pinned tevy downloads. The browser matches names locally. Each provider sees its own file requests and the IP address. Search text, scans and API keys stay out of these requests.

The [library preview](../src/library-preview.js) reports missing models, failed downloads and insufficient room separately. If the full set does not fit, AGC tries one of each type before repeats and previews the copies it can place. **Apply changes** commits the preview in one edit. If nothing can be placed, the scene stays unchanged. Uncheck **Search 3D libraries first** to ask OpenAI for a custom design. The guided one-request API test starts with that box unchecked.

**Edit game** and **Objects** keep recognized requests for the original Grab3D models local even with an active OpenAI session. Use **AI chat** for optional online searches and the library picker to choose a specific variant. **AI chat** can combine model choices with supported actions after explicit confirmation. A jump from a scanned surface needs a click on the map. Moving that marker reuses the pending preview.

The [offline checks](asset-import.md) verify all three collections. The original models use thumbnails and four height bands for placement. Cozy and Kenney models use a single grounded clearance box. The OpenAI schema accepts versioned IDs from the original selection in its `kind` enum. The relay converts that to `kind: "asset"` plus `assetId` and validates the result. The client loads bundled GLBs from its own origin and approved online GLBs from a pinned GitHub revision. It checks byte length and SHA-256, then shares geometry and textures across placements and undo. Opening a project asks for confirmation before any required online downloads. A playable ZIP embeds only the used models, once per ID. The offline loader always uses embedded bytes.

AI chat can resolve two to four short clauses with different tools locally. For example, “Make it night, add a guard and build a lighthouse” groups lighting, gameplay and a library match into one preview. AGC distinguishes unavailable models from unknown actions. A missing or unplaceable model is listed in a partial preview. Ambiguous actions keep the normal chat and library options. A spin edit and a new guard can share the same preview. AGC simulates an existing jump challenge again with the guard present, including a delayed turn and enemy contact. With an active provider, users can uncheck **Search 3D libraries first** to ask OpenAI about a combination.

A request for a walkable connection uses a separate construction path. Local commands and validated AI chat actions select a destination and direction. The editor finds level shore contacts from the player start, rejects occupied sites and simulates an out-and-back walk with the actual collision geometry before offering a preview. An existing-bank crossing requires a second bank. An island or platform includes a new landing. A pier ends over the gap. The bounded search tries straight approaches first, then offset paths with up to two turns. It can fit a narrower deck through an opening. If no direct path is verified, a new island or platform can use an explicitly labelled portal alternative. Both directions must pass the player simulation including the portal transitions. The optional editor.bridgePath holds two to four positions for the Walk Test guide. It replays movement inputs, respects collisions and stops on manual input or loss of the route.

One physical connection can share an edit with game commands and decorations. For a new landing, AGC places requested models on its static surface while reserving the player path. The chosen items replace default ornamental pines. The combined draft passes project validation before the editor changes. Missing catalog items are listed before a partial edit can be accepted.

The result is a batch of standard static primitives. It counts towards the 500-object and 100,000 collision triangle limits. The original scan and gameplay remain separate. The parts support movement in Walk Test, Game Test and offline play. Scan-derived regions still determine automatic starts and item placement. Preview meshes stay outside the saved project, and undo removes only that batch.

**AI Prompt → + → Objects** accepts “Add two trees and a bench” or “Füge zwei Bäume und eine Bank hinzu”. The 16 built-in designs are also available through **Preview changes** or **Preview locally**. A follow-up such as “Add a guard” can start here. Use **AI chat** for mixed gameplay and decoration requests. Local commands can combine a jump pad with scenery. After **Apply changes**, **Placed objects** supports moving on walkable ground, rotating, resizing and removing decorations. These changes share the prompt history. Models remain non-solid. **In game** can link a jump pad, checkpoint or finish goal to the base. See [linked actions](../AGC_PROJECT_FORMAT.md#gameplay-at-a-models-base). Linked actions follow validated edits and share undo history. Rules referencing an action block its removal.

“Place a boat next to the lighthouse” resolves an applied decoration before placement. Exact names take precedence over broader categories. A choice among matches is local and cannot authorize a paid preview. Each batch shares one reference. A missing reference or lack of clearance stops the proposal. The project stores only the resulting positions. Chat also checks the current request for requested models and scanned jump spots when the previous exchange is included.

A custom object such as “Build a small lighthouse with a red roof” requires **Preview with OpenAI** and may use credits even if placement fails. Before requesting a custom design, AGC checks whether the known presets in the same request fit on the map. The final placement depends on the shapes returned. The hosted editor checks the local window for scenery support before sending the prompt. If this fails, restart with the latest AGC Local package. The local endpoint accepts `{token, prompt, scenery: true}` separately from mission and game edits. Only the brief, fixed instructions and response schema go to the provider.

Each response contains groups of `kind`, `count`, `scale`, `color`, `placement` and `parts`. The relay, confirmation window and editor validate the design. A request allows up to 8 objects, 16 parts per custom design and 32 parts across groups before repetition. A scene holds 48 decorations. AGC checks explicit counts, kinds and attributes against the request and places objects locally. Outside library search, built-in river and footbridge commands use bounded custom parts. They are separate decorations without collision. For a completely recognized scenery request, chat can replace a mismatched provider draft with a fresh local preview. A failed provider match is never partially applied or retried. Placement hints are `auto`, `spawn`, `goal`, `bridge`, `left` and `right`. The [scenery schema](../AGC_PROJECT_FORMAT.md#scenery-in-versions-911) permits bounded geometry and colors and excludes code, URLs and external models.

Placement checks use the walkable surface, the player start, the current route and nearby objects. New gameplay placements also account for existing scenery. Custom designs are checked part by part against scan triangles. Rounded parts use their enclosing boxes, so tight spaces may be rejected. Overlaps between decorations are estimated from their horizontal radius and vertical extent. Manual moves and restored projects can still create conflicts. **Review objects** identifies the first affected decoration and **Reposition** starts a move. This warning does not prevent a playtest.

### Mission previews and local placement

**AI Prompt → + → Mission** keeps its own draft and offers an explicit OpenAI action. Built-in designs run locally, including edits to their timer values. A custom design uses the same local endpoint with `mission: true` and a separate structured response. The server and editor validate the item list, bounded enemy entries, pickup references, lighting, checkpoint flag and duration. The editor creates and checks a round trip before adding the requested checkpoint and enemies. Pickup events complete objectives and can activate or deactivate an enemy. One transaction captures gameplay, route, timer and presentation. Missions use existing project fields and run in the offline player.

The hosted editor can open a local confirmation window at `http://127.0.0.1:41683/agc/#confirm-preview`. Both ends check the exact origin and window reference. Other projects can share a GitHub Pages origin, so the user must inspect the displayed prompt and confirm in the local window. A fresh random ID correlates the request. The local service accepts same-origin requests only.

When both versions support key reuse, **Keep key for this tab** is on by default. After the first confirmation, the local window keeps the session token in memory. The hosted tab retains a window reference. Each follow-up needs a new ID and, by default, another local confirmation. To limit the key to one request, uncheck **Keep key for this tab** under **Advanced options** before confirming locally. The local service clears a single-use key on dispatch. The popup waits for session cleanup before returning a validated plan or a fixed error code. Choosing **Disconnect**, closing the local window, reloading or leaving the editor, or 8 hours of inactivity ends reuse.

In **AI chat**, **Send the next 5 chats from the editor** is off by default. It requires key reuse and explicit approval in the local window. It delegates up to five additional chat submissions to the linked document through a private MessagePort. Each requires a trusted click on **Preview with OpenAI** in the editor. The popup counts attempts before dispatch, rejects duplicate IDs and closes the port after five. Ordinary window messages cannot use the grant. The other modes still require local confirmation. A lost connection never causes an automatic retry. The portable verification script intercepts the hosted site, runs the unpacked server and simulates the provider.

When AGC finds a landmark, **+ → Edit game → Place at a landmark** lets you choose a place and object. **Use in prompt** fills the chat input. AGC checks GLB node and mesh labels and searches a limited area of the scan. The direct approach must pass floor and clearance checks. Distant points, places behind a wall and noisy scans can yield no matches. A numbered landmark uses the current list, while the resulting object saves ordinary coordinates. The list is recomputed when the start or collision geometry changes. Save and reopen the project with the same original GLB.

For time trials, the readiness and export checks use a lower bound based on horizontal speed and contact widths. They account for alternate goals and finish rules. The estimate cannot certify a path through obstacles. A checkpoint return or respawn inside a finish area requires leaving and re-entering the area, even for a low pad.

### Enemies

Use **Gameplay → Add Enemy** for individual placement. Up to eight sentries can guard their position, patrol the X or Z axis, or chase the player inside their home radius. Configure speed and radius in the inspector. Contact sends the player back to the start or checkpoint with progress intact and a brief grace period. Returning to a goal this way requires leaving and re-entering it to win. Restart still resets the game.

Chasers try the direct path first. If blocked, each chaser searches up to 160 positions on a local 0.4 m grid, checking the floor and body clearance every 0.2 m. The search runs across several physics ticks and uses fewer probes on detailed scans. A narrow passage, a long detour or stacked floors can defeat this search. Chasers can use static bridge decks and the verified portal pair on the active crossing route. They approach the pad on foot and check the exit before crossing. Leaving the chase radius sends the chaser back toward home.

### Manual placement

For manual placement, use the following steps.

1. Import and align a scan. Check its walkable region and spawn with **Walk Test**.
2. In **Gameplay**, use **Add Trigger**, **Add Goal** and **Add Collectible**. They appear near the current spawn (or the world origin before a valid spawn exists).
3. Select a gameplay object from the dropdown or by clicking it in the scene. Edit its name, world-space position and XYZ size in the Gameplay inspector. Trigger boxes are blue, goals green and collectibles gold; the selected outline is orange. **Delete gameplay object** also removes rules targeting that object, with a notice.
4. On a trigger, **Add rule**, select **Player enters zone** or **Player leaves zone**, then an action. Collectibles offer **Collectible collected**. A message is plain text; activation actions choose another gameplay object; objective actions take a label. Multiple rules run in their displayed order, up to eight per object.
5. Goals finish the game on contact. Enable **Require all collectibles** to lock the goal until every defined collectible is collected. This includes initially inactive collectibles: add an activation rule if you intend to use them. Gold items disappear when collected. A locked goal has an orange floor pad during play. The editor shows the full contact volume.
6. Click **Game Test**. Movement, slope/step handling and spawn validation are shared with Walk Test. The HUD shows collected/total, completed objective labels, elapsed seconds and rule messages. On success the game freezes and displays time/count plus **Restart game** and **Back to Editor**.
7. **Restart**, **Respawn**, **R**, or an automatic fall respawn restores every item, activation flag, objective and timer. **Esc** returns to the editor. Save Project to keep the authored configuration; no runtime progress is exported.

The separate **Walk Test** remains a movement/collision diagnostic without gameplay events; **Physics Test** remains the original rigid-body test. Gameplay editing is locked while any test is running. Gameplay objects are separate, non-solid, axis-aligned volumes; changing them does not rebuild or modify scan collision. Position is the volume center and size is its full XYZ extent. A player-sized bounding box determines contact, so a trigger can fire near a volume edge and a collectible can be reached through a very thin wall; there is no line-of-sight test.

Allowed actions are **Show message**, **Activate object**, **Deactivate object**, **Mark objective complete**, and **Finish game**. Targets are gameplay objects only, not scan/physics meshes. Objective completion is an idempotent set of labels shown in the HUD; it is not an additional goal prerequisite. A Finish game rule is an independent win path and can intentionally bypass a goal's collectible requirement.

### Rule safety and deterministic behavior

At most 100 gameplay objects and eight rules per object. Names/objective labels are limited to 100 characters, messages to 500; sizes are 0.1–100 m per axis. Projects validate known types, field sets, unique IDs and existing target references before replacing the current scene. Executable/unknown gameplay fields and persisted runtime fields are rejected. Messages/names are rendered as text. There is no JavaScript action, expression parser, `eval`, network action or timer action.

Each fixed physics step first snapshots contacts/active flags and gathers enter, leave and collected events. It then executes matching actions in object/rule order, then checks goals. Actions do not emit events, so activation references (even self-references) cannot recursively execute. Activating a trigger while the player is already inside does not create an enter event: leave and re-enter to fire it. A player starting inside an active zone counts as entering on the first step. Pickups fire once per run, and reactivating a collected item does not uncollect it. A final pickup while already inside an active goal unlocks that goal immediately. Time measures active play since restart. The clock and movement stop while the tab is hidden, a modal is open or the user selects Pause (P). In an exported game, Change mode returns to the play mode picker.

The game editor supports the rule actions listed above. Trigger volumes remain axis-aligned. Invalid geometric spawn blocks Game Test.

## Save and reopen a project

**Save Project** downloads `scene.agc` with settings only. Keep the source model or use **Download GLB copy** after conversion. **Open Project** asks for the original GLB or, for converted scans, **Choose model or GLB copy**. Select the unchanged source (for example `room.obj`) or its saved copy (`room.obj.glb`). AGC reconverts a source before comparing the GLB filename, size and any stored SHA-256 digest. A stored digest requires HTTPS or localhost.
Opening replaces the scene only after validation; a failed load or **Cancel
opening** keeps the current scene. Empty and primitive-only projects open directly.

Transforms, object names, primitive colors, body behavior, collider shape and
visibility, reset transforms, selection, active tool and camera are restored.
Project v5 stores slope limit, step height, minimum region area, spawn mode/coordinates,
gameplay definitions/rules and scan cleanup recipes. Versions 1–4 migrate to v5. A project with enemies or a generated route saves as version 6. A custom collectible shape or moonlight requires version 7. Checkpoints or a time limit require version 8. Decorations require version 9. Jump pads require version 10 or later. Library models require version 11 or later. Portal pairs require [version 12](../AGC_PROJECT_FORMAT.md#portal-pairs-in-version-12). Each pair consists of two primitive pads that share a `portal` UUID v4. Rotating surface copies require version 13. They store their selection frame, optional binary outline and speed. Removing a feature restores the lowest compatible version on save.
Collected items, completed objectives, enabled overrides, time and win state are
never saved; opening always restores the authored starting state.
Export during a physics test saves the edited starting transforms, not a transient
simulation position. Opening always returns to editor mode. Leaving the physics test restores the edited start. Reset Transform restores the imported pose.

Browser drafts recover unsaved settings and keep the last download per working scene, up to eight copies per origin across all tabs. The browser cannot confirm delivery, so check the downloaded file before replacing the scene. Restoring another tab's draft creates an independent working copy. Disabling autosave removes download copies and the active drafts across open tabs for the same origin. Older drafts remain available for individual deletion. Keep the `.agc` and source model or GLB copy as
your backup. See [the project format specification](../AGC_PROJECT_FORMAT.md) for limits,
validation and the decision against embedding large scans.

### Share a playable ZIP

Apply or discard prompt and crop previews first. Cropping changes the displayed geometry. The ZIP still includes the entire imported GLB, including geometry hidden by cropping. Remove private geometry and textures from the source file before importing it. **Cancel export** stops preparation. Changing scenes or editing the game during preparation prevents the older ZIP from downloading. Changing tools or moving the camera keeps the export running.

In the production editor, select **Export playable ZIP** below **Game Test**. The ZIP embeds GLBs up to 16 MiB after conversion in `index.html`. For larger scans up to 250 MiB it bundles `scan.glb` next to the HTML. Export requires a valid spawn and a possible win condition. Browser checksums require a secure context when exporting.

Unzip the archive and open `index.html` directly in a current WebGL 2 browser on a desktop, or place the file on static HTTPS hosting and share its URL. For larger exports, extract both files and select the bundled `scan.glb` when prompted. Choose a play mode, select **Play**, then use WASD or the arrow keys to move and Space to jump. On touch devices, hold the on-screen arrows and tap **Jump**. The game runs offline. Share the ZIP only when you have permission to share the scan. Save the separate `.agc` and GLB for future editing.

## Prototype limits

This is an editor MVP, not a game engine. It handles one imported model at a time and uses Three.js rendering plus Cannon.js rigid-body boxes. The separate Physics Test retains its box/segment approximations. Walk Test uses static scan triangles; inspect its dedicated overlay. GLB material and texture data are preserved by the loader. Source and optimized assets can be compared later; this MVP does not silently downscale the source. WebGL speed depends on the user's GPU and scan complexity.

The user's Scaniverse palm is a local-only test file and is not included in this repository. Do not commit private uploads, derived assets, credentials, browser recordings or runtime data.

AGC checks the GLB container, resource references, declared buffer and accessor sizes, and node hierarchy before decoding. A scan must carry its own textures and buffers. The production page allows local resources and access to the pinned GitHub library. Importing a scan makes no external requests. Development and preview servers listen on loopback by default.

**Game readiness** follows activation chains and checks the final action on each target per event. A required pickup that permanently disables the only finish blocks export. Reaching another finish or reactivating the goal can restore a win path. The editor samples standing positions inside contact areas and checks short approaches for walls. The limited obstacle checks can miss longer routes or complex geometry. Select a warning to locate its object. Use **Game Test** to verify the full route, collisions and rule order.

## Checks

Install Playwright's Chromium browser once before the browser tests:

```sh
npx playwright install chromium
```

Then run:

```sh
npm test
npm run build
npm audit --audit-level=moderate
```

Playwright tests cover the local editor flow with generated GLBs and primitives. They do not imply mobile-GPU performance or support for every malformed GLB.

With the production preview running on port 4189, run `node scripts/verify-playable-export.js` with `unzip` installed. The script exports the example and completes the game from disk and from a static URL.

### Check chat quality before changing the model

AGC Local uses the [Responses request in the local relay](../scripts/openai-prompt.mjs). Compare model or instruction changes against the same starting scene, with the same library setting and the same previous exchange. Start with the simulated provider. These tests spend no API credits.

```sh
npx playwright test tests/build-model.spec.js tests/construction.spec.js tests/chat-context.spec.js tests/chat-combination.spec.js
```

| Request or situation | Expected outcome |
| --- | --- |
| “Add an island connected with a bridge. AND also a tree” | On Pine Island, one preview includes the bridge, a reachable island and a tree on the landing. With library search enabled this needs no model request. |
| “Make it night, add a guard and build a lighthouse” | One preview covers lighting, gameplay and scenery. One undo restores the original state. |
| “You decide” after a request for design details | Keep pending items and counts. A fresh request starts a separate task. |
| The provider replies with the wrong model or a refusal | Preserve the requested objects in a verified local draft where available. Show any missing model before applying. |
| A room lacks a clear exit | Preview the tested portal alternative where possible. Leave the scan and spawn untouched. |

For an optional paid comparison, use synthetic prompts and change one variable at a time. Track complete previews, omitted items, unnecessary questions, round-trip time, and actual request counts. Compare input, cached input and output token counts only when reported by the provider. Record aggregate numbers without saving credentials, conversation text or scan data. Keep the shared instructions stable within each mode and put changing text in the input. A simulated response does not measure model quality, cache hits, latency or cost.

## Prototype preview

The checked-in captures show the local-only start screen, the palm scan with its coarse collider, and the primitive physics test:

| Start                                 | Scan + collider                                              | Physics test                               |
| ------------------------------------- | ------------------------------------------------------------ | ------------------------------------------ |
| ![AGC start](../artifacts/agc-start.png) | ![Imported scan and bounds](../artifacts/agc-scan-collider.png) | ![Physics test](../artifacts/agc-physics.png) |

The private source GLB is intentionally absent. See [AGC_PROGRESS.md](../AGC_PROGRESS.md) for the current main baseline, test evidence and limits.

## Walk Test: regions, steps and spawn

Import and project opening analyze the scene once. Slope, step-height and region-area input changes recalculate when committed (blur/Enter); no scan analysis runs per frame. Move/Rotate/Scale and added objects invalidate the derived data; click **Recalculate walk surfaces** afterwards. Original GLB geometry and the separate Cannon Physics Test remain unchanged.

In Walk Test, Game Test and exported games, **WASD / arrows** move relative to the camera on the horizontal plane. Drag with the mouse, scroll on a trackpad or swipe on touch to look around. **V** switches between the default follow camera and first person. **C** restores the starting view. **Space** jumps when grounded and **R / Respawn** resets the player. In the editor, **Esc / Back to Editor** restores the pre-test view.

A ray from the player to the desired camera position shortens the viewing distance at walls or ceilings in the collision mesh. The avatar hides at close range. The check covers the centre of the view, so edges and differences between a simplified proxy and the original scan may still clip.

### Connected regions and slope

World-space geometric normals, not noisy imported shading normals, determine walkability. **Slope Limit** defaults to **40°**, configurable **0–50°**. Steeper triangles remain colliders and cannot provide grounded support or be climbed by the rounded player feet. Reversed winding is not generally repaired.

Shared edges are joined using union/find and a 1 mm coordinate key. Unmatched boundary edges can also join when both endpoints are within **3 cm**, their vertical difference is at most **2 cm**, and neighboring normals differ by at most **45°**. A vertex touch does not connect islands. Vertically separated floors stay separate. This endpoint-based method does not solve arbitrary T-junctions or unmatched subdivisions.

Very small triangles can contribute to a large floor: the old per-triangle area filter has been replaced by **Minimum region area**, default **0.1 m²**. Smaller isolated components are omitted from walkability, while their collision remains. Triangles with the same three vertices after 1 mm quantization are deduplicated in derived data; if duplicate winding disagrees, the more upward orientation wins. Nearby arbitrary overlapping surfaces are not merged. Area is therefore still an estimate.

Each region has summed area, triangle count, area-weighted center and minimum/maximum height. The inspector displays region count, active region, area and height range using a fixed number of elements. Auto Spawn tries up to 512 distributed candidates across at most 16 regions, usually largest first. A broad, flat floor beneath a likely roof can take priority in a room. A smaller region can win if larger ones have no tested usable spawn. Regions are geometric components, not a navigation mesh or a guarantee of reachability.

### Spawn editing and validation

The blue marker is visible in the editor under **Show Spawn / Player**. **Place Spawn** lets you click a rendered surface; alternatively edit **Spawn X/Y/Z** in world coordinates. **Auto Spawn / Reset** returns to the automatically chosen position. Invalid positions are shown red and blocked at Walk Test start with a reason. Manual spawn coordinates stay fixed when the scan is transformed, so recalculate and reposition them if necessary.

Validation checks all five player spheres and extra respawn headroom, a walkable region beneath the center, and at least four of five support probes. Outer probes allow height changes consistent with the slope limit; one missing outer probe tolerates a small hole. Center support is mandatory. Auto candidates include a slope-dependent foot clearance. These checks do not fill holes or repair geometry; large gaps and obstacles still collide or cause falls. All saved positions are revalidated against the reopened scan.

### Step-up and collision strategy

The existing kinematic controller remains: a 1.8 m tall, 0.6 m wide player approximated by five overlapping spheres, double-sided static triangle collision, a 2 m spatial hash, 120 Hz fixed steps and four penetration passes. All scene objects are frozen in Walk Test. No body per triangle, no sampling that silently drops colliders, and no source-mesh reduction are used. The separate Physics Test retains selectable bounding/segmented boxes.

**Step Height** defaults to **0.20 m**, bounded to **0–0.40 m**; zero disables it. A grounded, moving player probes 0.38 m ahead for the nearest walkable surface. A rise must be more than 2.5 cm and no higher than Step Height. The raised capsule and landing require clearance. The player then lifts at no more than **1.5 m/s**, with collision checks each 1/120 s step; horizontal motion stays at **3 m/s**. It never snaps across the step. Reversing/stopping, lost clearance or a 0.6 s timeout cancels the lift. Airborne players cannot initiate it. Steep faces and raised platform edges cannot provide an accidental lift from rounded-foot collision.

This works for small, sufficiently wide thresholds and steps, not arbitrary stair reconstruction. Tight treads, low ceilings, jagged risers and conflicting geometry can still block movement. Collision is discrete rather than a full swept capsule: severe penetrations, narrow corners and thin features remain limitations.

### Performance limits and measurement

Hard limits remain **100,000 input triangles**, **500,000 triangle–cell references**, **4,000 triangles per cell**; region seam matching additionally stops at **2,000,000 comparisons**. Exceeding a budget reports a readable error and preserves the editor. Render/decode costs of the original scan remain; these tests do not establish real-scan or mobile-GPU performance. Analysis is synchronous and may briefly block the main thread; a worker is the next performance step.

Run the reproducible synthetic-grid benchmark with `node scripts/benchmark-walk.js`. It measures extraction/walkability, region construction and collider indexing separately, plus total analysis including spawn search. Three runs per size, median per phase, no CI timing threshold. The Playwright suite also checks 10k/50k/100k cases for valid results and bounded structures. Benchmark measurements for this increment are recorded in [AGC_PROGRESS.md](../AGC_PROGRESS.md).

**Show Walkable**, **Show Collision** and **Show Spawn / Player** toggle the derived overlays. The old **Colliders** button still shows Physics Test bounds. Regions, collision structures, overlays and player state are not serialized; they are rebuilt from the original scan. Project v5 persists walk settings, spawn, gameplay definitions and cleanup, with migration from v1/v2/v3/v4.

Known difficult inputs: inverted winding, unsupported animated/instanced meshes, large holes, sub-millimetre noise, steep or rough slopes, thin ledges, vegetation, overlapping/non-manifold geometry, wrong scale and enclosed spaces without headroom. The heuristics deliberately prefer rejecting an uncertain start over claiming a repaired scan.

Production smoke check (preview server must already run):

```sh
node scripts/verify-production.js http://127.0.0.1:4189/agc/
node scripts/verify-production.js https://linobr.github.io/agc/
```

It verifies HTTP 200, JS/CSS responses, editor startup, synthetic scan import, walking, ground contact, respawn and return to the editor without a production debug API.

No-code gameplay production smoke (real keyboard, no debug API):

```sh
node scripts/verify-gameplay.js http://127.0.0.1:4189/agc/
node scripts/verify-gameplay.js https://linobr.github.io/agc/
```

It authors a trigger, gated goal and collectible through the inspector, plays through pickup/win, restarts, saves/reopens v5, and returns to an editable scene using only a generated local scan.

## Reversible scan cleanup (project v5)

Import a GLB locally, then use **SCAN QUALITY** in the inspector. The compact analysis
shows triangles, meshes, approximate dimensions/bounds, connected components, isolated
small parts and normal issues. **Good / Needs cleanup / Poor scan quality** are geometry
heuristics, not a visual quality certificate: holes, textures, recognizable objects and
all forms of frayed edges cannot be evaluated automatically. Coordinates assume metres.

**Auto Clean Scan** derives a separate geometry copy. It welds exact positions for component
analysis within each mesh (including UV/normal seams), preserves the largest surface-area
component, removes only separated parts below 0.5% of its area and 10% of its diagonal,
and removes distant fragments beyond three main diagonals if below 2% of the main area.
A 1%-diagonal separation margin protects nearby details. Overlapping component bounds
are retained conservatively. Missing, invalid or substantially opposing normals are
recomputed using the source indexing/seams (smooth where vertices are shared, flat where
unshared). The derived scan is centered horizontally and grounded; its offset is displayed.
Auto Clean does not perform destructive edits, GLB export or decimation.

**Crop workflow:** click **Crop Scan**, move the blue box with Center X/Y/Z and resize it
with Size X/Y/Z. Orbit the viewport to inspect all sides. **Keep Inside** retains only
triangles whose three vertices are inside; **Remove Inside** removes triangles touching
the box. This can exclude a table, monitor or border even when connected to the main scan.
Each application adds another crop step, measured against original scan-root coordinates.
Up to 32 steps can be combined. Choose the preview operation and **Preview Crop** to inspect
the prospective retained geometry as a cyan wireframe. This is transient: applying Keep/Remove
commits a step; Cancel Preview, saving or starting a test restores the applied scene first.
**Undo Last Step** restores the previous cleanup/optimization/proxy recipe (20 session steps).
View switches do not consume undo. **Reset Crop** clears all crop steps; Crops do not cap cut surfaces or split triangles at
box boundaries; coarse meshes may lose large boundary faces. Empty results are rejected.

Switch **Original / Cleaned / Optimized** at any time to compare triangles, removed automatic
components, bounds and dimensions. **Reset Cleanup** clears the recipe and restores source
geometry, normals and bounds exactly. Editable transforms remain independent. The original
GLB is always unchanged and must be retained separately for Save/Open. Project v5 stores
only recipes, optimization/proxy parameters and lighting; v1/v2/v3/v4 migrate.

Studio uses neutral hemisphere, key and fill lighting with sRGB output and ACES tone
mapping. Neutral reduces directional contrast; Original restores the previous editor light
rig. Exposure and light/dark backgrounds are saved. Lighting cannot remove baked shadows,
recover missing textures, repair holes or reversed triangle winding, or turn damaged photogrammetry into a finished asset.
**Optimized** is an optional simplification of Cleaned, generated on demand. A pinned, small
`meshoptimizer@1.3.0` dependency supplies its standalone WASM simplifier (no runtime network
resource). The default target is 200k triangles with a 0.1% estimated relative error limit;
50k/100k/200k presets and a numeric target are available. UVs, normals and vertex colors
participate in the error metric; material groups and open borders are preserved. Surviving
vertex attributes are copied, never written back to source. The target may not be reached:
quality, seams and topology take precedence. This is lossy, not a visual quality guarantee;
inspect thin details and texture distortion before using a coarser error setting.
See [Meshoptimizer simplifier documentation](https://github.com/zeux/meshoptimizer/tree/master/js#simplifier).

Geometry switches and cleanup rebuild walk collision triangles, surface regions and spawn
validation without deleting gameplay objects/rules/goals/collectibles. Physics Test still
uses its documented box/compound approximations, now based on active compacted geometry;
it is not a triangle-accurate collider and can bridge empty space. Walk Test and Walkability
use a separate **Collision Proxy** when available. The default proxy target is 20k triangles
with estimated absolute error at most 0.01 scan units. The proxy ignores visual UV/material
seams, welds only exactly matching positions, and preserves open borders; it does not fill
holes, prune components or sample away arbitrary triangles. Original mode has its own proxy;
Cleaned/Optimized share a proxy derived from Cleaned, so visual simplification settings do
not affect collision. Show Collision Proxy displays it in magenta in the editor. The existing
Show Collision overlay displays the triangles actually used by Walk Test.

Proxies are used only below 100k triangles and an estimated world-space error of 0.025 units;
later scale edits can invalidate this guard. Otherwise Walk falls back to visual geometry
and retains all existing triangle, region, spatial and spawn guards. A proxy can still be
unusable for walking (dense cells, narrow surfaces, no headroom), even below the triangle
budget. Lower its target, crop, or author a collision mesh externally. Small scans below the
proxy target use visual triangles directly. Proxy generation never alters the visual mesh. Cleanup supports static meshes up to 600k triangles; above that,
counts/bounds remain available but connectivity and cleanup are explicitly disabled.
Analysis runs at import/open and cleanup on user action, never per frame. Supported static
scans with up to 64 MiB of analysis geometry use a Web Worker when available. Other scans
use the same analysis with periodic yields. **Cancel analysis** discards a staged scan and
keeps the active scene. Decoding, normals and buffer allocation can still briefly block on
large files. Quality-analysis components remain per mesh. The position-only proxy can weld
exact coincident positions across meshes. Cached visual variants
and proxies require additional RAM while preserving the original for reversible comparison.

Local visual verification: `node scripts/verify-scan.js http://127.0.0.1:4189/agc/ /absolute/path/to/scan.glb`
uses a running production preview and stores ignored screenshots/metrics in `artifacts/scan-verification`.
The optional private scan is accepted only on localhost; live verification uses generated
fixtures. Never add private GLBs, screenshots or traces to Git.

Optimized/proxy production check (generated scan for live; private file allowed only locally):

```sh
node scripts/verify-optimized.js http://127.0.0.1:4189/agc/
node scripts/verify-optimized.js http://127.0.0.1:4189/agc/ /absolute/path/to/scan.glb
node scripts/verify-optimized.js https://linobr.github.io/agc/
```

The comparison displays all four triangle counts, active mode, achieved vs requested target,
estimated errors and generation timings. Cached variants are reused on view switches;
recipe changes regenerate affected data and revalidate walkability/spawn. Crop preview and
undo history are intentionally session-only; saved crop steps and optimization/proxy settings
are rebuilt from the verified GLB when opening a v5 project.

Representative local scan check (448,567 triangles): default Optimized produced 199,999
triangles without a pronounced degradation in the inspected overview/detail screenshots.
The default proxy produced 19,939 triangles but hit the existing per-cell Walk density guard.
For this scan, proxy target 5,000 with error 0.02 produced 7,195 triangles (7,101 after Walk's
duplicate filtering), with valid spawn and grounded Walk Test. The base proxy defaults remain 20k/0.01; automatic tuning can now select this coarser
collision setting when it validates successfully. Its estimated error was 0.01983 scan units; the target
was intentionally not forced. Neither variant repairs the scan's holes, frayed leaves or
baked texture defects. Local screenshots/metrics stay in the ignored verification folder.

Visual and collision targets are independent. For unusually low visual targets, lower the
proxy target too if needed; a strict collision error budget may still retain more triangles.

### Automatic proxy tuning, presets and health

New imports enable **Auto Tune Proxy** above the current proxy target. Optimization, applied
cleanup and crop changes also tune when the checkbox is enabled. At most six target/error
pairs are tried: 1k/0.005, 3k/0.01, 5k/0.02, 10k/0.01, 20k/0.005 and current manual values
(duplicates skipped). No new attempt starts after 30 seconds; a running geometry pass can
finish later. Each trial observes the 600k source budget, 100k collision budget, world-error,
spatial-density and region guards. All scene collision objects participate. Current slope,
step height and region area apply, and a manual spawn must remain valid. Among successful
trials the smallest **actual** triangle count wins; equal counts favor lower estimated error.
This is a bounded search, not proof of a global optimum or complete gameplay traversal.
Trials do not change the visual scan or gameplay objects. If none passes, previous collision
data stays active and status explains the block or usable fallback. Use crop/alignment/scale
or manual collision authoring when appropriate. Manual **Rebuild Proxy** disables automatic
tuning; re-enable the checkbox explicitly. Explicit tuning remains available. Opening a
project rebuilds saved parameters without retuning, preserving the chosen result.

Presets apply only on **Apply Preset Defaults**, never merely on recommendation:

| Preset | Visual target | Proxy target / error (scan units) | Slope | Step (m) | Min region (m²) |
| --- | ---: | --- | ---: | ---: | ---: |
| Object | 100k | 5k / 0.005 | 35° | 0.15 | 0.05 |
| Room | 200k | 20k / 0.01 | 40° | 0.20 | 0.20 |
| Outdoor | 200k | 20k / 0.02 | 45° | 0.30 | 0.50 |
| Vegetation | 200k | 5k / 0.02 | 40° | 0.20 | 0.10 |

Presets never crop, remove islands or move geometry; every value remains editable. Existing
cleanup recipes remain intact. Recommendation uses maximum original scan dimension (>30:
Outdoor, >6: Room), then density (>100k triangles: Vegetation, otherwise Object). It assumes
scan units are metres and is **not semantic recognition**; a dense object can be misclassified.
The health summary reports active render complexity (low ≤50k, medium ≤200k, high >200k),
actual selected collision geometry, walk/spawn state and a next action. `valid` means a proxy
with validated spawn, `fallback` means validated visual/previous collision data, and `blocked`
means walking is unvalidated or unavailable. Changing spawn/transform can invalidate it.

**Performance HUD** is optional in Walk/Game Test and session-only. It shows measured frame
interval/FPS using a 0.1-weight exponential moving average, refreshed twice per second;
measurement resets outside test mode, when toggled or on visibility changes. Frame time is
wall-clock interval, not isolated CPU/GPU work. Render triangles are the renderer's actual
previous-frame triangle count, including visible helpers/gameplay; proxy triangles count
selected proxy buffers before Walk duplicate filtering. These are different measurements.
Software GPU/headless measurements are not a hardware performance guarantee. No profiling,
analysis or proxy generation runs per frame.

Production verification (private path accepted only with localhost URL):

```sh
node scripts/verify-intelligence.js http://127.0.0.1:4189/agc/ /absolute/path/to/scan.glb
node scripts/verify-intelligence.js https://linobr.github.io/agc/
```

## Source and recovery points

The original Walk Test MVP is preserved as [GitHub release v1.0.0](https://github.com/linobr/agc/releases/tag/v1.0.0), pinned to `6594030`. The walkability increment is preserved as [v1.1.0-walkability](https://github.com/linobr/agc/releases/tag/v1.1.0-walkability), pinned to `b9af19e`. These releases are source recovery points; Pages follows `main`.

`main` is the current working, checked source. Keep completed, checked work on `main`. Never include secrets, runtime data or private user assets in Git or releases.

Project data is described in [AGC_PROJECT_FORMAT.md](../AGC_PROJECT_FORMAT.md). Current implementation evidence is recorded in [AGC_PROGRESS.md](../AGC_PROGRESS.md).
