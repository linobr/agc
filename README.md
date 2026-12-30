# AGC · Automatic Game Creator

[Deutsch](README.de.md)

<p align="center">
  <img src="docs/assets/agc-hero.svg" width="100%" alt="Turn a 3D scan into a playable game. Import a GLB, describe the game and test it in your browser." />
</p>

<p align="center">
  <a href="https://linobr.github.io/agc/"><strong>Open the editor ↗</strong></a>
  &nbsp;·&nbsp; <a href="https://linobr.github.io/agc/windows.html">Windows quick start (Deutsch)</a>
  &nbsp;·&nbsp; <a href="https://linobr.github.io/agc/play/example/"><strong>Play Pine Island ↗</strong></a>
  &nbsp;·&nbsp; <a href="#your-first-game">Build a game</a>
  &nbsp;·&nbsp; <a href="#run-locally">Run locally</a>
  &nbsp;·&nbsp; <a href="docs/TECHNICAL_GUIDE.md">Technical guide</a>
</p>

Turn a 3D scan into a playable collection game in your browser. Import a GLB, embedded glTF, OBJ, STL, PLY or OFF mesh, check the starting point and describe what to add in English or German. AGC places objects on walkable ground and lets you preview changes before you apply them.

**Try it without an account.** Open the [editor](https://linobr.github.io/agc/), choose **Try example** and enter “Create a game with a star, a coin, a treasure chest and a guard.” Press **Enter**, review the route, choose **Replace gameplay** and start **Game Test**.

- **Build locally** with [833 bundled models](#add-scenery), 16 built-in designs, [jump pads](#try-a-jump-pad-for-free) and editable rules. Browse 3,069 additional models for optional download. No API key is needed for library searches.
- **Ask for advice or combine edits** in [AI chat](#ask-a-question-or-combine-edits) with your own OpenAI API key. [Download AGC Local](https://linobr.github.io/agc/agc-local.zip) and follow the [one-request test](#connect-your-own-openai-key).
- **Share a game** as a [playable ZIP](#share-a-playable-zip). Keep the source model or its GLB copy with the project if you want to edit it later.

<p align="center">
  <a href="https://github.com/linobr/agc/actions/workflows/pages.yml"><img src="https://github.com/linobr/agc/actions/workflows/pages.yml/badge.svg" alt="GitHub Pages workflow status" /></a>
  <img src="https://img.shields.io/badge/Status-MVP-8b9dff?labelColor=101827" alt="Project status · MVP" />
  <img src="https://img.shields.io/badge/Formats-GLB%20%2B%20AGC%20v17-56e4cf?labelColor=101827" alt="GLB and AGC projects through version 17" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-56e4cf?labelColor=101827" alt="Node.js 22 or later for local development" />
</p>

[Play](#play-pine-island) · [Prompts](#describe-your-game) · [Optional AI](#optional-ai) · [Controls](#controls) · [Save and share](#save-and-share) · [Geometry](#geometry-in-numbers) · [Development](#development) · [Limits](#limits)

<a id="beispielszene-spielen"></a>

## Play Pine Island

[Play the example](https://linobr.github.io/agc/play/example/) or open the [editor](https://linobr.github.io/agc/), choose **Try example** and select **Game Test**. Save your current scene first if you want to keep it.

1. Hold **W** or **↑** to cross the bridge and collect the gold gem.
2. Once the counter reaches **1 / 1**, hold **S** or **↓** to return to the green goal.
3. At **Game complete!**, restart or return to the editor to change the rules.

![Game Test on Pine Island with a player facing the bridge and gold gem](artifacts/agc-pine-island.png)

Pine Island is an [original scene generated in this repository](scripts/build-island.js) under the [ISC license](LICENSE). Use **Save Project** and **Download original GLB** to keep your own editable copy. The [example files](public/examples/) are also available in the repository.

<details>
<summary>Open the smaller test room</summary>

Download [production-game.agc](https://linobr.github.io/agc/examples/production-game.agc) and [generated-scan.glb](https://linobr.github.io/agc/examples/generated-scan.glb). Keep both filenames unchanged. Use **Open Project** for the settings file, then **Choose original GLB** for the scan.

</details>

<a id="dein-erstes-minispiel"></a>

## Your first game

### Start with an idea

In a new scene, type “Cross a stone bridge at dusk and collect two stars on the way to the finish.” Choose **Create game**, then **Play now**. Walk with **W**, jump with **Space**, change camera with **V** and return with **Esc**. Try “A mountain race with checkpoints 2 then 1, one hurdle and a 35 second timer” for a different game.

Two more starting ideas exercise changing floors. Try “Every jump makes the island 20 percent smaller. Survive four jumps.” or “Cross a bridge to a lighthouse. Each plank collapses when I step off it.” The island starts at 100 m². Press **Space** once per jump and land on the remaining ground. On the bridge, hold **W** to cross or try jumping back after six planks. Press **R** to reset the round.

For these mechanics AGC compares the proposal with the requested rules before replacing the scene. The player tests the collisions, a win, a fall and a restart. Review any local corrections, choose **Apply game** or return to the prompt. **Undo game** restores the previous scene before further edits. The rule is tied to the generated terrain in the saved project. Reopen it in this build or share the exported offline game. Walk Test alone previews static geometry.

Try “Each jump shrinks the island by 20%. Land four times, collect two crystals and add an optional star.” Collect the crystals before or after jumping. A cyan ring marks a bonus. Only distinct required items count toward victory. **Restart** clears all progress. AGC checks up to eight crystals, stars, coins or chests on the remaining ground. If there is too little room, reduce the item count or the area lost per jump. Timed collapse triggers remain unsupported.

For a choice of crystals, try “Each jump shrinks the island by 20%. Land four times. Collect any two of three crystals and add a bonus star.” All three crystals are available. Any two different ones count, in either order. You can collect them before or after the jumps. The bonus star never counts as a crystal. Open the project with this build or share the offline game.

For a mixed goal, try “Collect crystal A and either B or C. Land four times. The island shrinks by 20% each jump. Add a bonus star.” Arrows point from the island centre. B and C together cannot replace A. After you move a crystal, AGC also tests routes that collect it before jumping. Try **Game Test** if the route is unverified. Export needs a verified win.

For a crystal beyond the rim, hold **Sprint jump** with one thumb and slide from the outward arrow to the opposite arrow after pickup. Normal **Jump** stays available. [Build the local editor, play Randflug and North, and check the export](docs/island-verification.md).

On a shrinking island, try “two or three crystals” and answer “three” in the smaller field. If “60% per jump” leaves too little space, check the remaining area and enter a lower percentage, such as “25%”. AGC checks the change locally before you accept it. Cancel the preview to revise your answer. The original request stays in the editor.

Answer one question at a time. Try “Two or three crystals and an optional star. Four safe landings. Each jump leaves 60% less ground.” Answer “three”, then “20%”. Use **3 crystals · edit** to revisit your first choice. Review the combined playtest and accept the changes together. Later, “Only two crystals” changes the required count on the current island.

If you give two values for the same island rule, AGC asks which one to use before showing the preview. An explicit correction like “three instead of two required crystals” resolves it directly. Required and bonus items count separately. Losing 20% per jump leaves 40.96% of the original area after four jumps.

Try “A forest fork with a safe bridge and a shortcut over stepping stones. One bonus crystal. Reach the checkpoint to unlock the exit.” Follow the gold lane to walk across or jump from each of the first two turquoise stones. Return to the centre trail for the flag. AGC checks both ways to the finish. If a change blocks either path, **Review gameplay** takes you to the affected object. If you fall before the first flag, the bonus crystal stays collected. Picking it up again cannot unlock the exit. **Restart** clears it.

The built-in planner reads up to 8,000 characters in English or German. It checks a route with the player controller before opening the game. Review adaptations and unsupported details in the result. **Keep editing** lets you change the same world. Try “Widen the stone bridge and add fog”, preview the change and apply it. **Save Project** keeps a generated world editable without a separate model. **Export playable ZIP** creates a standalone game.

The [optional web planner](docs/web-planner.md) is configured separately. The standard build uses built-in rules by default. AGC Local and existing short chat commands remain available. On a private build with Web AI selected, use **AI preview** to interpret a scene edit. AGC verifies it locally, offers supported changes if part of a request fails and keeps the draft if the service is unavailable. **Local · Free** skips the AI request.

The label by the input shows the current mode and message limit. Built-in game creation and the web planner accept 8,000 characters. AGC Local chat accepts 400. If you exceed the limit, your draft stays in the field and nothing is sent.

#### Living coast

Try “A windy island at sunset. Each jump shrinks the area by 12 percent. Survive five safe landings.” Or “Run to the lighthouse over nine planks that break behind me at night.” Check the rule preview, accept and play. Release Space between jumps. On the pier, keep moving forward. Restart restores the whole floor.

In generated floor games, the drawing follows the same boundaries and released boards as the controller. The sea, grass, lamps and falling fragments are visual. The local renderer builds its materials from seeded patterns. Preview “warmer light”, “less decoration” or “without glow” to change the look. Use **Undo** to revert. Older floor projects keep their original style until you request “coastal details”. Hand-edited boards and towers keep their custom geometry. Ordinary maps and imported scans do not get a new shore.

<a id="automatisch-starten"></a>

### Start with your own scan

Choose a single mesh with faces. AGC accepts **GLB up to 250 MiB** and converts **embedded glTF 2.0, OBJ, STL, PLY and OFF up to 32 MiB** locally. External textures, companion files and point clouds are unsupported. Use a self-contained GLB or glTF to keep textures.

1. Select **Import 3D model** or drop the file into the viewport. AGC checks the surfaces and looks for a safe start. **Cancel analysis** keeps the current scene.
2. Check **Advanced → Walk → Scan size** before placing objects. Room scans in metres keep their 1:1 scale. If the units are unclear, compare a known measurement and enter the longer horizontal side in metres under **Longest side (m)**. Choose **Set size** and try **Walk Test**. **Undo size** restores the previous scale.
3. Open **Advanced → Scan** to compare the original, cleaned and optimized meshes. Use **Walk Test** to check the starting point and floor. If the start is invalid, adjust the scan or place a new start under **Advanced → Walk**.
4. Once you have a valid start, select 1–5 **Gems on route** and choose **Create starter game**. The gameplay list can be empty or contain only jump pads. AGC keeps the pads, routes around active ones and simulates the round trip.
5. Follow the directions to each gem and back to the goal. Press **Esc** to edit. **Undo starter game** removes the generated objects before your first gameplay edit or reload.

For a new standalone scan under 1 m in all three dimensions with no valid start, AGC tries a 40 m map. It keeps this size only if it finds a start. The source stays unchanged.

If AGC cannot verify a route, move the start or [place objects manually](#build-without-prompts). When replacing a scan with test boxes or gameplay, **Start fresh** resets the scene. **Keep objects and rules** retains their positions, lighting and walk settings. **Cancel** keeps your current scene.

<a id="ein-spiel-beschreiben"></a>

### Describe your game

On a phone, enter your idea and tap **Create game**. For an existing model, tap **Import 3D model**. Your idea follows the first model into the editor. **Try example** opens Pine Island and **My items** opens your saved objects. **Skip** dismisses optional AI setup without clearing your idea. With a scene open, the chat sits below it in portrait and beside it on wide landscape screens. **AI Prompt** brings the input back into view. The menu in the upper right contains **Save Project**, **Drafts** and **Advanced tools**.

For a short editor command, type a request of up to 400 characters in **AI Prompt**. You can start before importing a model or choosing **Use Pine Island**. Your idea carries over to the first scene. If the map has no player start, follow the steps in the chat to enable previews.

Choose **+** for **Edit game**, **AI chat**, **Objects** or **Mission**. Picking a preset fills the input so you can edit it first. **Enter** can start a local preview and **Shift+Enter** adds a new line. Only **Preview with OpenAI** can use API credits.

Check the objects and dashed route in the scene. Collapse the chat for more space and reopen it with **AI Prompt**. **Advanced** opens Object, Scan, Gameplay, Walk and View settings.

- **Apply changes** commits an edit to the current game. **Replace gameplay** replaces all existing gameplay objects and their rules.
- **Discard** closes the preview without changing your game.
- **Undo** and **Redo** let you revisit up to 20 applied prompts. Editing the map, gameplay or lighting manually, or switching projects, clears that history.

### Build a walkable connection

1. Choose **Try example**. In **AI Prompt**, type “Add a new island connected by a bridge” and press **Enter**. The local preview works without an API key.
2. Check the new island and both bridge ends in the 3D view. AGC tests the path in both directions with the player controller. Choose **Apply changes**, then **Walk Test**. Follow the movement hint in the chat. On a fresh Pine Island, hold **S** to cross and **W** to return.
3. Press **Esc**. **Undo** removes the entire addition in one step. **Save Project** and **Export playable ZIP** keep the solid parts.

“Build a walkable platform on the left” adds a connected platform. “Build a pier” extends the shore. “Connect the two islands with a bridge” requires two existing, reachable banks at about the same height. For routes around corners, choose **Walk Test → Follow path** and **Walk back**. Movement keys or **Stop walking** return control to you. **Save Project** keeps the guide. Moving the start or rebuilding the walk surfaces can clear it.

Try “Add an island connected with a bridge and plant a tree on it” or “Make it night, add a connected island with a bridge and a tree”. The chat combines one physical connection with decorations and other supported changes. Library models go on the new island or platform. Gameplay additions use the current map. Missing models are listed before you choose whether to apply the available changes.

You can also use several sentences, for example “Build a large island with a bridge. On it, add a small lighthouse and a palm tree. Set the scene to night.” If you leave the island size open and the models would block the path, AGC retries on a 12 × 12 m island.

In a closed room, AGC can offer an alternative when it finds clear space. Choose **Use portal and bridge** to link two blue pads. Walk onto the indoor pad to reach the outside landing, then cross the bridge. Step off the pad before returning to it. AGC checks both directions and keeps the original walls intact.

For portal access from the start, try “Add a second island to my room scan with a portal, a wooden bridge, a lighthouse and a palm tree.” In a room with no mission or time limit, the preview includes the gold gem and return goal. Choose **Use portal and bridge**, then **Game Test**. Collect the gem on the island and return through the portal to finish. Existing missions stay in place.

**Coastal view.** In **Walk Test**, **Game Test** and newly exported games, a supported island with its original guided bridge has a sandy trail, rocky coves, wildflowers, surf and a timber deck. Distant islands are scenery. The walking route and collision surfaces stay the same.

Under **Advanced → View**, choose **Studio** for daylight or **Moonlight** for bridge lanterns and a rotating beam on the small lighthouse. **Neutral** and **Original** keep the simple view. **Island atmosphere** offers sunset, a two-minute day and night cycle, sea mist and rain. Try “Set the island to sunset” or “Make it rain” in chat. Choose **Follow lighting** to restore the lighting preset. Reduced motion freezes the cycle and environmental animations.

**Quality → Auto** uses lighter detail on touch devices. **Low** and **Medium** skip the extra water reflection pass. **High** and **Ultra** reflect the surroundings. Software rendering always uses the lighter setting. Save your project and export the game again to carry these changes over.

**If the automatic start is blocked**, AGC first tries to keep it, then checks nearby positions within 6 m on the same walkable surface. The preview shows the distance and a blue marker if it finds a working round trip. Applying the preview saves the new position as a fixed start. **Discard** keeps your original start. **Undo** restores it along with the previous scene. Manual starts and existing guided routes are protected. If no candidate works, choose a clear spot under **Advanced → Walk**.

For new portal connections, **Save Project** keeps the waypoints. Select **Walk Test → Follow path** to cross, then **Walk back** to return. The arrows follow your view. Move or jump to take control at any point.

Before adding game rules, choose **Play portal quest** to try a verified round trip with a gem across the bridge. From the starting view, hold **W** to reach the gem and **S** to return to the green goal. Press **C** to reset the camera. **Undo starter game** removes the mission and keeps the build. **Export playable ZIP** includes your scan for offline play.

#### Choose a second world or a decoration

Type “Add an island” and press **Enter**. Both previews run locally.

- **Walkable second world** adds a 12 × 12 m island beside the map. AGC checks a bridge in both directions and can offer portal access in a closed room. To include a tree, try “Add a large island with a bridge and a tree”.
- **Decoration** places a small library model on the existing map. “Add an island and a bridge” requests two decorative models.

To turn a placed decoration into a second world, type “Make the island bigger next to my scan”. If several islands match, choose one. Check the preview before replacing it. **Discard** keeps the original and **Undo** restores it after replacement. If the island has a gameplay action, set **In game** to **Decoration** first or build a separate island.

### Turn a real object into a game action

In **AI Prompt → Scan items**, tap a surface and choose a jump pad, collectible, checkpoint or finish goal. Review **Preview action** and **Apply changes**. A marker gives the location a role. The original surface remains in the scan. On an empty game **Jump challenge** tests a jump to a star and a return route before offering a new start. **Undo** restores the previous start.

**Use a rotating 3D copy** under **Scan items** adds a playable copy of the visible surface beside the original. Use **Original** with scan enhancement off when creating a copy. Mark a point and choose **Jump pad**, **Jump challenge** or **Collectible**. Use the circular selection without AI or refine the outline with **Extract 3D item**. Check the preview and adjust **Advanced → Gameplay → Spin speed** after applying. You can keep up to six copies per project. The original stays in the scan.

Try “Make the fidget spinner on the table spin and launch me up. Put a star above it.” in an empty game. Tap the magnified view or use the arrow keys to correct the mark. Adjust **Surface size** before extracting. A change to the mark clears the previous cutout. Check the proposed start and return goal, then apply. Try “Make it spin faster” or “Stop the spinner spinning” to preview a speed change locally. Choose the copy if several match.

You can combine a scan action with models, lighting or a gameplay change in one preview. For example, try “Add a lighthouse and make the fidget spinner on the table spin and launch me up. Put a star above it.” After applying, try “Make it spin faster and add a guard”. AGC checks the jump and return again with the guard in place. **Undo** restores the whole previous step.

### Reuse a scanned object

1. Tap the object in **Scan items**, then choose **Refine 3D item**. **Suggest raised item** can also propose a connected part above a level surface. Both paths work without an AI model.
2. Orbit the preview and inspect the orange edges. Trim the six planes in millimetres. The blue pivot stays fixed when you trim. Correct it under **Pivot and alignment** if needed.
3. **As scanned** leaves missing surfaces open. **Add flat underside** labels its generated fill. **Align a second scan** uses a flipped GLB at the same scale with a matching side rim. Inspect the seam from below and adjust it before saving.
4. **Export GLB** saves the object alone. **Save to My items** keeps a copy in this browser profile at this site address. In another project with a walkable surface, choose **My items → Place in scene**. Placed copies travel with the project, drafts and offline game even after removal from the shelf.

Back up items as GLBs before clearing site data. The 2 MiB project limit includes your placed items. AGC [stores identical models once](AGC_PROJECT_FORMAT.md#shared-items-in-version-17). Move, rotate, resize or remove each copy separately. Each placement still counts towards the 16 item textures allowed per project. Standalone exports support up to 8 MiB, 40,000 triangles, 16 materials and single-tile base colour textures on UV0. Check the crop and textures. **Prepare a library copy** requires a source, licence and separate approval per item. It produces a local ZIP with the GLB, thumbnail and credit record. Nothing is uploaded.

### Optional recognition

**In a browser**, open **Scan items**. Choose **Search by name** to find a specific item (about 360.5 MB) or **Discover items** to suggest objects (about 433.6 MB). Both are optional and reuse the shared CLIP model. Installing both uses about 638 MB of verified models from Hugging Face in total, plus about 28 MB of tools from AGC. Use Wi-Fi and a recent browser with available storage and memory. The first search can take several minutes. **Cancel** stops it. Choose **Current view** for a faster single view. **Remove saved browser models** clears the search and cutout models for this site. Browser storage can also be cleared automatically. You can always mark a point by hand.

**In AGC Local**, you can also run recognition through a local process. Install Node.js 22+ with npm. In the extracted AGC Local folder run **Set up scan AI.command** on Mac, **Set up scan AI.cmd** on Windows or `node scripts/vision/setup.mjs`. Allow 3 GB of free space for the models and tools. Setup contacts the model and package hosts once. For later use, reopen **Scan items** in AGC Local. No OpenAI key is required.

- **Suggest items after each import in this tab** optionally looks for objects after you import a new model. Click **Scan items** to review the results. Reloading clears the preference. There are no automatic edits.
- Try “Turn all items in my scan into collectibles” or select **Collectible → Use all … matches**. The preview lists skipped placements. You can undo the batch in one step.
- Leave **Find an object** blank to discover items with Florence-2, or enter an English object name for Grounding DINO. If a named search finds nothing in the full views, AGC checks up to four close-ups. CLIP checks candidate crops. AGC maps the marked point back onto the scan. Review each suggestion, especially when only one view matches.
- Choose **Around player start** to look inside rooms or **Current view** after zooming in. Search uses up to four rendered views on the same computer. A small, hidden or blurry item may be missed. Tap to correct the point.
- Scan analysis needs no API key. Model hosts receive download requests only. Scan views and object names stay on your device during recognition. OpenAI chat is a separate feature.
- Try “Find objects in my scan” or “Turn the fidget spinner in my scan into a jump challenge”. For a separate model choose **Extract 3D item** and check the MediaPipe cutout before saving. This also works from a hand-marked point without setting up search. First use in the browser downloads about 18 MB including the Magic Touch model from Google and tools from AGC. This captures a visible surface. It cannot reconstruct a hidden underside.
- **Enhance scan** adjusts shading and texture contrast, reducing fine grain while protecting colour boundaries. In **Advanced → Scan → Options** try smoothing small bumps or closing tiny triangular gaps. Compare with **Show before**. These edits preserve collision geometry. Save the project to keep the settings.
- **Save AI texture copy** processes colour images in the browser (about 28 MB on first use) or with AGC Local and saves a separate GLB. It keeps the original images too. Keep both files private. See [texture limits and the offline command](docs/texture.md).

### Try a jump pad for free

1. With a scan open, choose **+ → Edit game**. If your scan contains a spinner, type “Add a lighthouse and make the spinner launch me up” and press **Enter**.
2. If automatic recognition is set up, review the position and choose **Preview action**. You can also click a clear, walkable spot on the spinner or the ground beside it. AGC marks the launch point with a ring.
3. Choose **Apply changes**, start **Walk Test** and walk onto the ring. Step off and back on to jump again.

Press **Esc** and try “Make it bigger” in **Edit game**. This local edit targets the selected decoration or, if none is selected, the latest one. To place a new pad automatically, try “Add a jump pad”.

### Ask a question or combine edits

In **+ → AI chat**, you can [add library models](#add-scenery) and combine simple edits without a key. Try “Make it night, add a guard and build a lighthouse”. With **Search 3D libraries first** enabled, AGC checks the entire request locally. Review all three changes in one preview. If a model is missing or has no room, check the list of skipped items. **Apply available changes** accepts the remaining edits. **Discard** leaves the scene unchanged. **Undo** removes them together.

For advice and more complex requests, connect OpenAI using the [current AGC Local package](#connect-your-own-openai-key). Quit and replace older copies before connecting. Ask “How could I make my game more challenging?” for advice without changing the scene. Or try “Make it night, add a guard and build a small observatory with a gold dome”. Select **Preview with OpenAI** to send a request. Even a question can use API credits.

AGC checks up to four supported actions plus scenery together before **Apply changes**. AI chat cannot run arbitrary code or replace an existing game. Use **Edit game** to review a replacement.

Answer a clarification with “u decide”, “you choose”, “the first one” or a short design detail. **Include previous exchange** shows the original request and the question. Uncheck it to send just your reply. Follow-up details are included as space allows. Each message allows 400 characters. The combined text can contain up to 2,400 characters. AGC flags omitted replies. A fresh instruction such as “Add a small house” starts a new request. **Clear chat** removes the history held in memory for this scene.

![Pine Island with a treasure hunt applied and the next prompt in the sidebar](docs/assets/agc-prompt-en.png)

### Add scenery

In **+ → AI chat**, **Search 3D libraries first** is on by default. Ask for objects in one list, such as “Could you add a house, two trees and a bridge?” Choose **Preview library models**. AGC searches 833 bundled models without an OpenAI key or API credits. This works offline in AGC Local.

Try “Add a bathtub, a dog, an ambulance and a moon puppy”. In AI chat, enable **Check online for missing models** before previewing. This option is off by default. The bathtub is bundled. AGC can look up the dog and ambulance among 1,408 additional CC0 models from 23 [Kenney packs](docs/kenney-sources.md#optional-online-models) and report the missing moon puppy.

The chat lookup runs only when you submit a library request with unmatched items. For Kenney matches AGC checks the GitHub catalog. Another [1,661 tevy models](docs/tevy.md) have pinned links and need no catalog request. GitHub or tevy.dev sees your IP address and the files requested from that provider. Search terms, scans and keys stay out of those requests.

Try “Add a wooden footbridge and a village house” offline. In the model picker, “small house” prioritizes House and “wooden footbrige” suggests Wooden Footbridge. Check a suggestion before applying it. A decorative bridge is scenery. To generate a traversable crossing, ask for an island connected by a walkable bridge.

Review the preview before choosing **Apply changes**. AGC reports missing models, failed downloads and objects that have no room. If only some copies fit, you can apply those together. If none fit, the scene stays unchanged. For a custom design from OpenAI, uncheck **Search 3D libraries first** before sending.

To pick a specific model, open **+ → 3D library**. Search in English or German and filter by provider or collection. **Include online models** adds the optional downloads to the results. Choose **Online only** to see just those models. Bundled assets and online Kenney entries have local thumbnails. Online tevy entries show a cube and the download size. **Load tevy.dev previews** requests only the pictures on the current page. AGC asks before downloading a selected online model.

You can select up to eight models across pages and searches. Click an item in the selection tray to remove it, or choose **Clear**. **Use in prompt** fills an empty prompt. **Add to prompt** keeps your draft and **Replace draft** starts over. Preview the generated list unchanged to keep your exact choices when names repeat.

![AGC’s 3D library with a lighthouse, a palm tree and a fire pit selected](docs/assets/agc-library.png)

For a free example, start with a fresh **Pine Island**. In **Edit game** or **Objects**, press **Enter** and choose **Apply changes** after each line.

| Prompt | Result |
| --- | --- |
| “Add a lighthouse” | AGC places a new model on clear ground. |
| “Make the lighthouse a checkpoint” | Walking up to the new lighthouse saves a return point in **Game Test**. |
| “Place a small boat next to the lighthouse” | AGC looks for free space near the model you placed. |
| “Add a palm tree and a campfire” | AGC previews both objects together. |

Use one reference object per placement request. When several objects match, choose one or use its number from **Scene objects**. If the area is crowded, try a smaller model or move another object first. The boat stays where it was placed if you later move the lighthouse.

The **833 bundled CC0 models** include the [original 24 from Grab3D](scripts/library-sources.json), [53 from Grab3D’s Cozy kits](docs/cozy-sources.md), [749 from 12 Kenney packs](docs/kenney-sources.md) and [7 from tevy](docs/tevy.md). See the [import guide](docs/asset-import.md) for sources and verification.

Choose **Try example** and type “Add two trees and a bench” in the chat. Browse 16 free presets under **+ → Objects → All object presets**. If OpenAI is connected, choose **Preview locally** for a free preview. Check the placement and select **Apply changes**.

You can also preview supported scenery commands for free in **Edit game**. If OpenAI proposes the wrong objects or size for such a request, AGC can discard that proposal and show a labelled local draft without a second request. Review the object list and sizes before applying.

The river and bridge are separate decorations on supported ground. Placement does not guarantee that the bridge spans the water. They add no walking surface, current, swimming or terrain changes. Select either model in the scene to move it. “Make the bridge red” edits a placed bridge. “Near the bridge” refers to a detected landmark. Use a numbered reference such as “near Bridge 6” for a particular placed object.

For a custom design, choose **+ → Objects → Windmill · AI** or type “Build a small lighthouse with a red roof”. Choose **Preview with OpenAI** to request a design made from simple 3D shapes. This can use API credits even if you discard the result. If prompted to update, quit AGC Local, download the current package and start that copy.

Select a decoration in the scene or under **Placed objects**. Choose **Focus** to see it up close. With either **Move** button active, drag to look around, then click or tap walkable ground to place the object. Press **Esc** or choose **Cancel move** to stop. To move the whole scan, select the scan first.

**Rotate** turns the object 45° at a time. You can also change **Size**, choose **Remove** or use **Undo** to restore the object and its selection. If **Review objects** appears, check the named objects. Choose **Reposition** to move a decoration away from another object, the player start or the route.

You can walk through scenery. Under **Objects → In game**, give the selected model a jump pad, checkpoint or finish goal. You can also type “Add a lighthouse as a checkpoint”. Review and apply the action. Moving or resizing the model updates its action. Choose **Decoration** to remove just the action.

To edit an object, try “Make the lighthouse smaller” or “Turn it”. For a separate game edit, type “Add a guard”. On a phone, **View scene** shows the preview in 3D and **Preview · Review changes** takes you back to the decision.

### Design a mission

Open **Try example → AI Prompt → + → Mission**. The three examples work offline. Choose one, preview the changes and select **Replace gameplay**. A single **Undo** restores the previous objects, rules, lighting and timer.

| Mission | What happens |
| --- | --- |
| **Treasure relay** | Pick up a coin, star and chest. Cross the checkpoint and return in 45 seconds. |
| **Moonlight escape** | The star wakes a slow chaser. Grab the chest and return before the minute runs out. |
| **Guard switch** | The star disables a guard. Collect the gem and avoid a patrol on your way back. |

You can change the number of seconds in a timed example. For a custom brief, connect OpenAI and try “Build a 50-second night mission with a coin that wakes a chaser and a star that disables a guard.” AGC can combine 1–5 pickups, up to four enemies, a checkpoint, a timer and lighting. Check the proposed interpretation before applying it. AGC fits the design to your map locally. A request can use credits even if the proposed objects do not fit.

### Place objects at landmarks

When AGC detects a landmark, open **+ → Edit game → Place at a landmark**. Choose a place and object, then **Use in prompt**. Try “Place a guard by the door” or “Add a checkpoint at the bridge”. AGC looks for named objects in the GLB and tests the approach on foot. Geometry-based suggestions have a **Possible** label. Check them in **Game Test**. If no suitable place appears, position the object in **Gameplay**. Placing a pickup off the guided route clears directions that would lead to the wrong place.

<a id="ein-spiel-schritt-für-schritt-ändern"></a>

### Edit a game one step at a time

Start with **Try example → AI Prompt**. Review and apply each change before entering the next one.

| English prompt | What to check |
| --- | --- |
| “Turn this scan into a treasure hunt with two stars and a guard.” | Two stars, a return goal and a stationary guard replace the example game. |
| “Add a chaser.” | The original guard and both stars stay in place. |
| “Make only the second enemy faster.” | Only the chaser speeds up. “Faster” and “slower” adjust its current speed within 0.1–4 m/s. |
| “Add a treasure chest.” | AGC extends the route if it can place another pickup safely. |
| “Once I pick up the first star, turn off the guard.” | The star gains a rule. Collecting it disables the guard for that run. |
| “Add a checkpoint at Star 2.” | Look for a blue flag at the named star. Try “Add a checkpoint” for automatic placement. |
| “Turn this into a timed race.” | The default is 60 seconds. “Make it a 45-second race” changes the limit. “Remove the timer” restores Classic. |
| “Make it nighttime.” | Preview moonlight, then try “Switch to daylight” to change it back. |

**Names and order matter.** “Star 2” uses the visible name. “The second star” uses the current list order. These can differ after a deletion. The same applies to “Enemy 2” and “the second enemy”. Use **Gameplay** to resolve ambiguous names.

For groups, give each a count or article, as in “Add a guard and two chasers.” Use **Gameplay** for precise positions such as the middle of a bridge. Separate unrelated requests like adding a coin and changing a patrol’s speed. If any part of a group fails, the current scene stays intact.

**Chasers** look for short detours around obstacles and can cross built bridges and the blue portals on the active island route. Set the chase radius in **Gameplay** to cover the destination. When you leave that radius, the chaser tries to return home. A narrow passage or a long detour can still stop it.

<a id="schatzsuche-ohne-api-schlüssel"></a>

### Build a treasure hunt without an API key

1. Choose **+ → Edit game → Treasure run** and press **Enter** to preview a star, coin, treasure chest and guard. Select **Replace gameplay** to use the new game on Pine Island.
2. Choose **+ → Edit game → Star switch** or type “When I collect the star, disable the guard.” Apply the change. You can inspect the rule by selecting the star in **Gameplay**.
3. Optionally select **+ → Edit game → More → Night** and apply the lighting change. Start **Game Test**. Cross the bridge, collect all three items and return to the start. The guard disappears when you pick up the star.

Walk onto a blue checkpoint flag to save a safe return point. If you fall or get caught, you return there with your progress and the clock keeps running. Before the first checkpoint, a catch sends you back to the start with your items. If you land inside the goal, step outside and back in to finish. Restarting clears all progress.

<a id="selbst-gestalten"></a>

### Build without prompts

1. Under **Gameplay**, choose **Add Trigger**, **Add Collectible** and **Add Goal**. Move each object to a reachable location. Position is the center and size is the full extent on each axis.
2. Select the collectible and choose a gem, coin, star or treasure chest under **Appearance**.
3. Select the trigger, choose **Add rule** and set **Player enters zone → Show message**. Enter a hint for the player.
4. Select the goal and enable **Require all collectibles**. Give any initially inactive pickups a rule that activates them.
5. Use **Game Test** to check the hint, pickup and goal. The display shows time, progress, messages and completed objectives.

Triggers also support **Player leaves zone**. Collectibles use **Collectible collected**. Each event can show a message, activate or deactivate an object, mark an objective complete or finish the game. A **Finish game** action creates an independent path to victory, even when a goal still needs more collectibles. See [gameplay rules and contacts](docs/TECHNICAL_GUIDE.md#make-a-small-game-without-code) for the exact order of events.

<a id="steuerung"></a>

## Controls

| Mode | Input | Action |
| --- | --- | --- |
| Editor | Move, Rotate, Scale | Transform the selected object |
| Editor | Focus, Ground, Reset | Center the camera, place an object on the floor or restore its import transform |
| Walk or Game Test | WASD or arrow keys | Move relative to the camera. W moves forward. |
| Walk or Game Test | Hold Shift while moving | Sprint |
| Walk or Game Test | Drag with the mouse, scroll on a trackpad or swipe on touch | Look around |
| Walk or Game Test | V / First person | Switch between follow view and first person |
| Walk or Game Test | C / Reset view | Restore the starting camera |
| Walk or Game Test | Space | Jump from the ground |
| Touch | Arrows, swipe and Jump | Slide between arrows to steer diagonally. Swipe the scene with another finger to look around. Tap Jump to jump. |
| Game Test or exported game | P or Pause | Pause or resume the game and clock |
| Walk or Game Test | R or Respawn | Return to the start and reset the run |
| Walk or Game Test | Esc or Back to Editor | Return to editing |
| Physics Test | Click and drag a dynamic object | Move the body and release it to let it fall |

**Play mode** sets the default for the project and exported game. Choose **Classic** or a 30, 60 or 120 second time trial. Local prompts also accept whole seconds from 10 to 600. In an exported game, **Change mode** on the pause or results screen affects only the current session. The timer pauses when you switch tabs or open a dialog. Select **Sound off** to enable surf, portal chimes and footsteps that change with the surface for this session.

During play, the direction arrow points toward the next waypoint even when the camera cannot see it. The distance is horizontal. On a phone, the eye button switches views and the crosshair resets the camera. Use **Pause** to read full mission messages, see completed objectives and check your last checkpoint. The exit icon returns to the editor in Game Test. In Walk Test, tap **Back to Editor**.

<a id="projekte-speichern"></a>

## Save and share

| What you want | What to save |
| --- | --- |
| Edit your game later | **Save Project** downloads `scene.agc`. Keep the unchanged source model or use **Download GLB copy** after conversion. |
| Share a playable game | **Export playable ZIP** bundles the player, game settings and full original scan. |
| Recover recent edits in this browser | **Drafts** stores settings for this browser profile and site address. |

### Reopen a project

Choose **Open Project** and select the `.agc` file. For a GLB, use **Choose original GLB**. For a converted scan, use **Choose model or GLB copy** and select the unchanged source (such as `room.obj`) or its saved copy (`room.obj.glb`). Keep the filenames unchanged. AGC checks the resulting GLB name, byte size and any saved SHA-256 digest. Projects with a digest require HTTPS or localhost. A failed validation leaves your current scene intact.

Projects store model IDs. When reopening a project that needs online files, confirm the download from GitHub or tevy.dev to continue. **Export playable ZIP** embeds each used model once, including online models, so the game can run offline.

AGC opens [project versions 1–17](AGC_PROJECT_FORMAT.md) and saves the earliest compatible format. Repeated identical **My items** models use **v17**. Unique items use **v16**. Older editors cannot open v17 files. Bonus pickups and gates that wait for checkpoints use **v15**. Other gates and required checkpoints use **v14**. Rotating scan copies require **v13**, portal pairs **v12**, library models **v11**, jump pads **v10** and other decorations **v9**. Checkpoints or a time limit require **v8**, moonlight or special collectible shapes **v7**, and routes or enemies **v6**. Other projects use **v5**. Only applied edits are saved. The editor can resume collected items in simple untimed gate missions. Restarts and offline games start fresh.

<details>
<summary>Recover an edit or a download</summary>

- Use **Recover draft → Restore** and select the original model or its GLB copy again. Drafts can contain file names, object names and rule text. For scan copies, drafts and projects also store a selection frame and optionally a 96 × 96 binary outline. Drafts exclude the original geometry, textures, prompt text and credentials.
- If browser storage fails, keep the tab open and choose **Download project**. Check the new .agc file before closing. If you cancel, you can keep editing and download the latest version again. **Show warning** restores the minimized notice. Keep the source model for imported scenes.
- When switching scenes with unsaved changes, you can download a copy, discard changes or cancel. Check your Downloads folder after saving. Browsers cannot reliably confirm that a file reached disk.
- With drafts enabled, **Drafts → Last download → Recover copy** restores a scene’s last downloaded settings. AGC keeps up to eight such copies per browser profile and address, subject to free space. Delete an older copy to make room.
- When two tabs save at once, each starts its own file download. Wait for **Local backup saved** before closing the editor. If the slots are full, you can still update the same project's copy. If the browser cannot lock the list across tabs, AGC skips the download backup. Check the downloaded file before discarding edits. Ordinary drafts still work where storage is available.
- Opening the same file twice gives each working scene its own backup. If two tabs resume the same backup, only a tab with the current version can replace it. If AGC reports **changed in another tab**, check your downloaded file and keep your draft. Open **Drafts → Recover copy** to work from the newer version, or open your downloaded file separately to keep both versions.
- If a backup disappears, AGC warns before discarding unconfirmed edits. A second tab can restore its own working copy. If the source changes during file selection, reopen **Drafts** and review that version.
- Turning off drafts removes download copies and active drafts in open tabs. Delete older drafts individually. Keep your own backups of both project and scan.

</details>

### Share a playable ZIP

**The ZIP includes the entire original scan, including hidden and cropped areas.** Remove private geometry and textures permanently from the source model before importing it for a game you plan to share.

1. Review **Game readiness**, play the route and resolve any pending prompt or crop previews.
2. In the production editor, select **Export playable ZIP**. **Cancel export** stops preparation. Switching scenes or editing the game prevents an outdated ZIP from downloading.
3. For scans up to 16 MiB, unzip and open `index.html` in a WebGL 2 browser. You can also host that file on a static website.
4. For larger scans up to 250 MiB, extract both files. Open `index.html` and select the included `scan.glb`. The player verifies the checksum before starting.

The 16 MiB threshold applies to the GLB after any conversion. Included models and player code increase the download size. The exported game runs offline. For more detail, see [playable ZIP exports](docs/TECHNICAL_GUIDE.md#share-a-playable-zip).

<a id="openai-mit-eigenem-schlüssel-optional"></a>

## Optional AI

AGC’s built-in **Commands** mode understands short English and German requests. Give quantities and supported object types for predictable local results. With a connected model you can also try an open idea like “A fun treasure hunt for my friends.” AGC checks specific counts, enemy roles and speeds against the proposal, then computes positions and routes locally.

| Mode | Where it runs | How to use it |
| --- | --- | --- |
| Commands | In your browser | Choose **Skip** during setup. Try the example prompts or type your own. |
| On-device AI | On a compatible Mac with Apple’s system model and Swift developer tools | Run the development or preview server from source. AGC detects the available model. |
| OpenAI | Through the AGC server on your computer | Connect your own project key, then explicitly choose **Preview with OpenAI**. |

### Connect your own OpenAI key

**Start AGC Local.** Save your work and keep the original model or its GLB copy. Download the [current portable ZIP](https://linobr.github.io/agc/agc-local.zip), install [Node.js 22 or later](https://nodejs.org/) and extract the entire ZIP. Keep the server window open while editing.

- **Windows** — Double-click **Start AGC.cmd**.
- **macOS or Linux** — From the extracted folder, run `node agc.mjs --open`. macOS can block the unsigned **Start AGC.command** launcher. The [Mac app](docs/MAC.md) includes Node.js when a verified release is available.
- **From source** — Use [the development server](#run-locally) or `npm run preview`.

**Try one request.** Use the local address shown at startup. Enter your key only in AGC Local.

1. Choose **AI setup → How do I test my key? → Try one request on Pine Island**. A fresh tab opens with **Limit this session to one OpenAI request** checked.
2. Paste your [OpenAI project key](https://platform.openai.com/api-keys) or choose **Import .txt** and select a small file containing only the key. Keep that file outside your project folder. Choose **Use OpenAI**. Loading a key sends no test request to OpenAI.
3. Review “Add a lighthouse and a palm tree” in **AI chat**. Click **Preview with OpenAI** to send it. This can use API credits. A successful reply confirms the connection.
4. Look for both models in the preview. Choose **Apply changes** or **Discard**. Use **OpenAI → Disconnect** to end the session.

In **Edit game** or **Objects**, the same two library models can be previewed locally for free. The guided test opens **AI chat** with **Search 3D libraries first** unchecked so you can test the API.

#### Keep a scene open in the hosted editor

1. Start the latest [AGC Local](https://linobr.github.io/agc/agc-local.zip). If it shows `http://127.0.0.1:41683/agc/`, choose **AI setup → Use AGC Local for this tab** in the [web editor](https://linobr.github.io/agc/). If the port differs or your browser blocks pop-ups, use AGC Local directly.
2. Choose **+ → AI chat** and type your request. For a custom design, uncheck **Search 3D libraries first**. Click **Preview with OpenAI**. In the local window, check the address and prompt. Enter or import your key there. **Show AGC Local** brings the review window forward. The countdown shows how long you have to confirm. If it expires, the editor keeps your text and waits for you to try again.
3. With a compatible web editor, AGC Local reuses your key for this tab by default after you confirm the first request. Leave the local window open. To use the key only once, open **Advanced options** in that window and uncheck **Keep key for this tab** before confirming.
4. You still confirm each request locally unless you enable **Send the next 5 chats from the editor**. This option starts off and appears under **Advanced options** in **AI chat** when you keep the key for this tab. Enable it only for a tab you trust. After confirming locally, click **Preview with OpenAI** for each of up to five more chats. Each click can spend API credits without another local prompt. Failed attempts count too. After five attempts, confirm locally again. Other modes always require local confirmation.
5. Choose **Disconnect** to end the session. Closing the local window, reloading the editor or 8 hours without a request also ends reuse. The hosted editor receives the validated reply and proposal. The key and session token stay off the website.

#### Costs and limits

In **Edit game**, AGC checks concrete commands locally before sending a request, including placement and object limits. If this check fails, it uses no API credits or request allowance. Timer, landmark and checkpoint commands run locally. An obviously impossible time limit blocks playable export. The check estimates a minimum travel time. Obstacles and detours can add time.

OpenAI previews can consume [API credits](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) even if you discard the result. API usage is billed separately from ChatGPT subscriptions. The counter shows how many requests you started in this tab. A failed or canceled attempt uses the one-request allowance, and AGC does not retry automatically. Local commands stay available. After a single request, choose **OpenAI → Reconnect** and enter your key again to start a new session. Reconnecting never resends the last prompt.

#### What leaves your device

The local server holds your key in memory and uses it to authenticate requests to OpenAI. Only the local editor or confirmation window receives a random session token. The hosted website never receives your key. Sessions expire after 8 hours of inactivity. The server sends the prompt, instructions and response format to the OpenAI Responses API using [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and `store: false`. **Include previous exchange** adds the displayed prior text. For advice about your level, type a question in **AI chat** and select **Include game summary once**. Check the exact text before sending. It includes gameplay counts and settings such as a timer or bridge. The option starts off and resets on edit or submission. The summary omits names, positions and files. The scan and project file stay on your device. AGC validates each proposal against the schema for that mode and saves only applied changes. Read the [OpenAI API data guide](https://developers.openai.com/api/docs/guides/your-data) for details.

When you return to an older web editor tab, AGC can show an update notice. Save your project and copy any unsent text before refreshing. AGC leaves the tab open.

AGC remembers setup preferences and drafts by browser address. If AGC Local starts on another port because the usual one is busy, that address has its own settings.

<a id="vorschau"></a>

## Editor preview

![Editor with a scan importer, Pine Island and a collapsible prompt panel](artifacts/agc-start.png)

<details>
<summary>Earlier prototype views</summary>

| Scan and collider overlay | Physics test |
| --- | --- |
| ![A scan with simplified collision bounds](artifacts/agc-scan-collider.png) | ![Physics test with dynamic objects](artifacts/agc-physics.png) |

These screenshots show an earlier prototype. The original scan is private. A [German prompt preview](artifacts/agc-prompt.png) also shows the previous on-device AI interface.

</details>

<a id="funktionsumfang"></a>

## Features

| Area | What you can do |
| --- | --- |
| Import | Move, rotate, scale and align a model to the ground |
| Scan cleanup | Compare shading, smooth small bumps, patch tiny gaps, remove isolated fragments and preview crops |
| Scan items | Mark a surface or use optional local recognition, preview game actions and extract a visible surface |
| Optimization | Compare Original, Cleaned and Optimized views and tune a separate collision proxy |
| Walk Test | Check connected regions, slopes, step heights, ground contact and spawn |
| Starter game | Generate a round trip with 1–5 gems and a return goal |
| AI Prompt | Preview game edits, ask questions in optional AI chat and undo or redo changes |
| 3D library | Browse 833 bundled models and 3,069 optional downloads and give placed objects a gameplay role |
| Jump pads | Mark a point on the scan or use a placed model to launch the player upward |
| Enemies | Add up to eight guards, patrolling enemies or chasers and adjust each one |
| Game Test | Check win conditions for up to 100 gameplay objects and up to eight rules per object |
| Physics Test | Test dynamic bodies against static surfaces using simplified Cannon colliders |

## Workflow

![AGC builds separate visual meshes and a collision proxy from the original GLB](docs/assets/agc-workflow.svg)

Reducing the visible triangle count alone cannot guarantee a walkable surface. **Walk Test** and **Game Test** check the collision mesh for connected regions, a valid start and local triangle density. **Physics Test** uses simplified bodies separately.

<a id="geometrie-in-zahlen"></a>

## Geometry in numbers

![Separate charts compare original and optimized visual geometry and the default and tuned collision proxies](docs/assets/agc-geometry.svg)

These counts come from one recorded scan on September 28, 2026. Each chart has its own scale.

| Mesh | Triangles | Observed result |
| --- | ---: | --- |
| Original | 448,567 | Source geometry |
| Optimized | 199,999 | 55.4% fewer visual triangles |
| Default proxy | 19,939 | Local density exceeded the Walk Test limit |
| Tuned proxy | 7,195 | Valid spawn and ground contact, with 7,101 triangles after duplicate filtering |

The [test log](AGC_PROGRESS.md) and [sample data](docs/assets/geometry-sample.json) include the settings used. Actual frame rate depends on the device, browser and scene.

<a id="schnellstart"></a>

## Run locally

Use Node.js 22 or later, npm and a browser with WebGL 2. To run AGC from source, open a terminal and run the following commands.

```sh
git clone https://github.com/linobr/agc.git
cd agc
npm ci
npm run dev
```

Open [the local editor](http://127.0.0.1:5173/agc/) or use the URL Vite prints, including the `/agc/` path. For the packaged editor, follow [Start AGC Local](#connect-your-own-openai-key). You can skip the key setup.

<a id="checks"></a>
<a id="entwicklung"></a>

## Development

| Dependency | Role | Pinned version |
| --- | --- | --- |
| Three.js | Rendering, model import and editing | `0.180.0` |
| cannon-es | Rigid body tests | `0.20.0` |
| meshoptimizer | Mesh simplification with an error limit | `1.3.0` |
| Vite | Development server and production build | `8.4.0` |
| Playwright | Browser regression tests | `1.63.0` |

See [package.json](package.json) for dependencies and scripts. From the repository root, run the tests and preview a production build.

```sh
npx playwright install chromium
node scripts/import-library.mjs --check
node scripts/import-cozy.mjs --check
node scripts/import-kenney.mjs --check
npm test -- --workers=1
npm run build
node scripts/verify-portable.js
npm run preview
```

The preview normally runs at [127.0.0.1:4173/agc/](http://127.0.0.1:4173/agc/). The library checks verify model hashes, catalog entries and the original thumbnails offline. The portable check uses a simulated provider and unpacks the editor from `dist/agc-local.zip`. The [Pages workflow](.github/workflows/pages.yml) builds and tests pull requests to `main` and pushes to `main`, including merges. These runs never publish the site.

To publish `dist/`, open **Actions → Verify AGC and optionally publish Pages → Run workflow**. Select `main` and tick **Publish the tested site to GitHub Pages (main only)**. The box is off by default. Only a manual run on `main` with this option enabled can publish, and the build and all eight browser test groups must pass first.

<details>
<summary>Source map and additional verification</summary>

| Path | Responsibility |
| --- | --- |
| `src/main.js` | Scene, imports and editor state |
| `src/scan-cleanup.js`, `src/scan-editor.js` | Analysis, cleanup, crops and mesh variants |
| `src/scan-optimize.js`, `src/scan-intelligence.js` | Optimization, proxy tuning and performance display |
| `src/walk.js`, `src/walk-regions.js` | Movement, collision queries and walkable regions |
| `src/gameplay.js`, `src/gameplay-editor.js`, `src/game-readiness.js` | Authoring, game rules and win conditions |
| `src/starter-game.js`, `src/player-model.js` | Route checks, starter games and player model |
| `src/prompt-language.js`, `src/prompt-intent.js`, `src/english-edits.js` | Command parsing and English phrasing |
| `src/game-prompt.js`, `src/prompt-editor.js`, `src/pickup-rule.js` | Proposals, pickup rules, preview and history |
| `src/missions.js`, `src/landmarks.js`, `src/landmark-edits.js` | Mission design, scan landmarks and local placement |
| `src/scenery-intent.js`, `src/scenery.js`, `src/scenery-controls.js` | Object requests, local placement and editing |
| `src/asset-catalog.mjs`, `src/online-catalog.mjs`, `src/asset-loader.js`, `src/library-ui.js` | Versioned models, integrity checks and searchable library |
| `src/conversation.js`, `src/prompt-objects.js`, `src/scenery-reference.js` | Chat proposals, object references and placement |
| `src/launchpad.js`, `src/prop-actions.js` | Scanned jump spots and gameplay attached to models |
| `src/inspector.js` | AI Prompt, advanced tools and keyboard focus |
| `scripts/mac/`, `scripts/build-mac.mjs` | Universal Mac launcher, embedded Node.js and release verification |
| `src/local-preview.js` | Local confirmation and optional limited chat access for the hosted tab |
| `scripts/local-prompt.js`, `scripts/game-prompt.swift` | Optional on-device model on macOS |
| `src/openai-settings.js`, `scripts/openai-prompt.mjs` | Optional OpenAI sessions on localhost |
| `scripts/portable-editor.js`, `scripts/portable-server.mjs` | Packaged local editor |
| `src/enemies.js`, `src/enemy-navigation.js`, `src/enemy-model.js` | Enemy placement, movement, detours and visuals |
| `src/project.js`, `src/drafts.js`, `src/playable-export.js` | Project validation, recovery and game exports |
| `tests/`, `scripts/` | Regression tests, production checks and benchmarks |

Run the synthetic walk benchmark locally or check the published app with generated geometry.

```sh
node scripts/benchmark-walk.js
node scripts/verify-production.js https://linobr.github.io/agc/
node scripts/verify-gameplay.js https://linobr.github.io/agc/
```

Check your own scan and devices separately. Generated fixtures cover a limited set of surfaces and situations.

</details>

<a id="status-und-grenzen"></a>

## Limits

AGC is a prototype for collection games and interactive scans. Prompts edit supported objects and rules. Custom scenery uses a limited set of 3D shapes. Library searches are limited to bundled and approved online models. AGC does not fetch arbitrary model URLs or run generated scripts.

| Resource | Limit |
| --- | --- |
| Source scan | One file per project. GLB up to 250 MiB. Embedded glTF, OBJ, STL, PLY or OFF up to 32 MiB. OBJ, STL, PLY and OFF allow up to 600,000 triangles. |
| Scan cleanup | Up to 600,000 triangles for supported static meshes |
| Walk input | Up to 100,000 triangles, with additional density, region and spawn checks |
| Generated route | 1–5 pickups and a return goal |
| Enemies | Up to four additions per prompt and eight total |
| New game | 8,000 characters for built-in rules and the optional web planner |
| Short chat | 400 characters per message, up to 2,400 with the visible chat context |
| AI chat proposal | Up to 4 supported commands plus scenery |
| Scenery | Up to 8 additions per prompt and 48 objects per scene |
| Custom designs | 1–16 shapes per design, up to 32 across groups before repetition |
| Project settings | Up to 2 MiB in the `.agc` file |
| Standalone game | Scans up to 16 MiB fit in one HTML file. Larger scans ship alongside it. |

Animated or instanced meshes, thin floors, incorrect scale and dense vegetation can affect walkability. Optimization targets are approximate. Check holes, damaged textures and missing surfaces in the source model.

**Game readiness** checks the spawn and possible ways to win. A mandatory pickup that permanently disables the only goal blocks export. Warnings about walls and support use samples and can miss alternate paths. Select a warning to inspect the object, then verify the route and rule order in **Game Test**.

<a id="dokumentation"></a>

## Documentation

- [Technical guide](docs/TECHNICAL_GUIDE.md) covers behavior, algorithms and limits.
- [Project format](AGC_PROJECT_FORMAT.md) explains JSON fields, validation and migration.
- [Library imports](docs/asset-import.md) covers sources, licenses and verification for shipped models.
- [Development log](AGC_PROGRESS.md) records earlier work and checks.
- [Geometry sample](docs/assets/geometry-sample.json) contains the measurements used in the diagrams.

Keep private source scans, credentials and local verification files outside the repository. AGC code uses the [ISC license](LICENSE). The bundled models from [Grab3D](https://grab3d.com/license/) and [Kenney](docs/kenney-sources.md) are CC0. Dependencies retain their respective licenses.
