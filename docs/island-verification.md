# Play and verify the shrinking islands

The kit contains two editable version 15 projects, two self-contained HTML games and a static copy of the editor. The [playing guide](../scripts/islands/Start.md) ships beside the launcher. Each project recreates its own island. Keep the entire kit together for editing. A single HTML file is enough to play.

## Rebuild locally

Use a current Node 22 release with the repository's locked dependencies already present. The tests require the matching Playwright Chromium binary. No planner, account or local AI process is required. Leave planner environment variables unset. From the source root run

~~~sh
node scripts/islands/build.mjs
zsh "dist/islands/AGC starten.command" --check
~~~

The build refuses to overwrite an existing directory. To keep the previous kit, choose a new output and point tests at it.

~~~sh
node scripts/islands/build.mjs ../Islands-next
export AGC_ISLAND_KIT=../Islands-next
~~~

The two projects in [examples/islands](../examples/islands) are synthetic. The [builder](../scripts/islands/build.mjs) checks each terrain's byte length and SHA-256, then uses the editor’s playable template and exporter. Keep generated files and test output outside Git. Use a fresh path outside dist for a kit you plan to keep. A regular Vite build may replace dist.

On macOS with /usr/bin/python3, open **AGC starten.command** in the finished kit to serve just the static editor on 127.0.0.1 port 41993. Stop with Ctrl+C. The --check option exercises the handler in memory. For a new game use **Built-in rules**. For either fixture choose **Open Project** and pick the .agc under **Spiele**. Use **Game Test** and then **Back to Editor** before saving or exporting. **Sprint jump** appears on touch when the route check found a sprint jump. Keep holding it during the turn. Land with one crystal, collect the other, then jump three more times near the centre. In North take C first. B is deliberately too far away.

## Verify changes by risk

Use a fresh output directory for each run to preserve earlier results. The [test configuration](../playwright.islands.config.js) requires a built kit, runs one worker offline and supplies AGC_TEST_BUILD itself. Playwright fulfils local editor files from disk. The touch cases use the same origin and connection policy as the launcher. No web server starts. Choose the affected tests, for example

~~~sh
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js -g 'island kit ·' --output=test-results/kit
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js -g 'mixed crystals · (independent|distinguish|a flight proof)' --output=test-results/rules
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js -g 'mixed crystals · (manual moves|narrow clarification|turn jump)' --output=test-results/edit
~~~

Where npm is available, the shortcuts are **npm run build:islands** and **npm run test:islands**. Without a name filter the latter also runs the other mixed-crystal cases. A successful build or a skipped test is not proof of a route. Record the build, fixture, test names, checks executed and any gaps. Reuse prior evidence for identical inputs and unchanged paths. Before an export change, compare the actual ZIP entry and a standalone run. Use synthetic fixtures, simulated planners and isolated profiles for tests. Keep private files, credentials, screenshots and run logs out of Git.

| Change | Required check | Boundary |
| --- | --- | --- |
| Rules, identity, saved data | [Rule tests](../tests/surface-rules.spec.js) compare 112 states with a table of permitted sets. Check all four duplicate-ID cases and a deliberately wrong required role. | Direct contacts can verify a counter. They cannot prove a physical route. |
| Route or collision | [Route search](../src/surface-game.js) must win with the live controller, the intended IDs, correct goal and safe landing. Check moved finish, wall, suppressed jump and restoration. | A previous win never authorises a changed export. |
| Manual edits and clock | [Browser tests](../tests/brief-delivery.spec.js) change the required role, undo once, save and reopen. Ruby must keep its ID, name and x = 2.2. Compare pause, repeated contact and a single 640 ms gap in the editor and HTML. | Elapsed time and movement can differ. A long frame caps movement. Controlled clocks do not measure device speed. |
| Touch and export | [Kit tests](../tests/island-kit.pw.js) open both projects, save, reload, use visible touch buttons to turn in flight, cancel and win, reset, and compare the ZIP entry with the supplied HTML. | Browser-emulated touches and a simulated clock. No real iPhone or Safari claim. |

## Rules for accepting a route

- Bind each role to a stable ID. Required A plus a choice of B or C accepts AB or AC in either order. BC, a repeat pickup or a star cannot replace A. Four safe landings and the pair are both required. Verify the mandatory pickup last as well as the last landing. Preserve fixed and free-choice rules.
- Distinguish **missing**, **impossible**, **unverified** and **verified**. Missing A or a missing finish needs repair. The flat island's physical envelope can rule out a mandatory item or both choices. One unavailable alternative still leaves a possible win. Only apply the envelope when its assumptions hold.
- Try pickups before shrinking as well as afterwards. If the ordinary routes fail on the flat island, try two launch radii and either first pickup. At most four extra attempts per pair, each with at most 150 airborne steps at 120 Hz. Reverse after contact. A failed bounded search stays **unverified**. Allow inspection and saving, withhold export until a complete route succeeds. Preserve hand edits and recompute at export.
- On touch, cancel during the approach and in flight. Check that the pad releases, the character stops moving and restart clears progress. Compare counters at each step in both players. A prompt that creates a normal walking route should keep the normal Jump control without adding Sprint jump.

## Rotating during a role clarification

Use the local guide's A request followed by **Kristall B ist Pflicht.** In the first question type B and cancel. The original request must remain focused and intact with no preview. Send the same request intentionally, type A, shrink the visible height, rotate to landscape and return to portrait. Then choose **Prüfen** and **Spiel übernehmen** once.

Run only this case against a fresh kit. From the repository set AGC_ISLAND_KIT to its directory, for example ../Rollenwahl when installed next to the source.

~~~sh
export AGC_ISLAND_KIT=../Rollenwahl
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js --browser=chromium -g 'island kit · role rotation' --output=test-results/role-chromium
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js --browser=webkit -g 'island kit · role rotation' --output=test-results/role-webkit
~~~

- Inspect **role.json** and the cropped views. Before the driver can auto-scroll, check the full question, input, caret, focus and both actions. Cover 375 × 667 → 667 × 375 → 375 × 667. At a constant visible height of 132 CSS pixels, pan from offset 18 to 72 and back to 0 using only the visual viewport scroll event. A resize-only listener misses this case.
- Count form submission, preview opening, acceptance and created view separately. Reassigning a hidden state does not indicate another creation. The first attempt must yield four zeros, the second four ones.
- Verify one fixed A and one choice from B and C by ID after saving and reopening. The star is optional. In both the reopened editor and extracted HTML, four safe landings with B and C must leave the counter at 1/2. Collecting A must win. Restart at 0/4 and 0/2.
- WebKit's offline emulation blocks navigation even to a local file in some builds. The test installs file interception, a restrictive connection policy and a dead proxy before letting WebKit load the kit. It denies all HTTP(S) for the exported file and turns on offline emulation before Play. Chromium keeps offline emulation throughout. Touch taps, inserted text, directional keys, visual viewport events and a controlled clock simulate specific inputs. No device keyboard or model is used.

## Confirming a crystal role exactly once

Use the A request above and its mirror, “Sammle Kristall B und einen von A oder C. Die Insel schrumpft bei jedem Sprung um 20 Prozent. Vier sichere Landungen und ein freiwilliger Stern. Kristall A ist Pflicht.” Choose B in the second case. Build into a new directory or point AGC_ISLAND_KIT at an existing kit. For the local Antwortwahl package run these two commands separately.

~~~sh
export AGC_ISLAND_KIT=../Antwortwahl
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js --browser=chromium -g 'role inputs ·' --output=test-results/confirm-chromium
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js --browser=webkit -g 'role inputs ·' --output=test-results/confirm-webkit
~~~

- A visible candidate can still be provisional. While the keyboard is composing, leave Enter and Escape to it and disable the default submit action. A touch on the check button must not move focus and commit the candidate before its click. After composition ends, ignore a trailing Enter marked by isComposing or key code 229. Normal Enter and Escape must work immediately. Avoid time-based suppression.
- Inspect **inputs.json** for question, focus, original text, candidate, event trace and final role IDs. A native form event can be rejected by validation. Count actual gameplay checks at the verification stage, opened previews and created scenes separately. An abandoned preview counts as a preview. It must never create a scene. The cancellation test holds only the existing local pre-build yield. No provider is involved.
- Check Enter followed by a tap, two taps at the same coordinates, incomplete text, cancellation of the answer, cancellation during creation and a discarded preview followed by a different prompt. Only explicit approval may create one scene. Save the version with B required, reopen it and play the extracted HTML. Four landings plus A and C give 1/2. B wins. Check the restart.
- Chromium uses CDP IME composition for Enter and tap. WebKit and the Escape cases receive synthetic composition boundaries. The marked-key probe checks event cancellation only. Neither runner can distinguish an unmarked Enter after composition from a deliberate new Enter on a real keyboard. Verify that sequence on the device.

## Editing an existing two-of-three island

Use the current project's quota and stable IDs for a role or surface edit. In a B project, try “Die Insel schrumpft pro Sprung um 15 %. Kristall B ist Pflicht.” The preview must still name B and either A or C. A alone remains at 1/2. Try “Kristall C ist Pflicht.” and check that changing the role leaves all positions and names intact.

A ban or two named requirements need clarification. To check isolation, save a second island with different IDs and C required. In the first island request B and forbid B, cancel the question, then open the second file without reloading. Change its rate to 12% with C required. Save and reopen. Only the second set of IDs should appear. The test also returns to the first project, changes its role via the question, undoes that change, assigns C directly and plays the extracted ZIP.

~~~sh
export AGC_ISLAND_KIT=../Kristallwechsel
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js -g 'mixed crystals · role (wording|revisions)' --output=test-results/crystal-edits
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js --browser=chromium -g 'island kit · revise a named' --output=test-results/switch-chromium
node node_modules/@playwright/test/cli.js test -c playwright.islands.config.js --browser=webkit -g 'island kit · revise a named' --output=test-results/switch-webkit
~~~

Inspect **revision.json**, **changed.agc**, **switched-reopen.agc** and **changed.html**. With C required, land four times with A and then add B. Expect 1/2 and no win. Restart, collect A and C, then land four times. Only the final landing should win. Compare the 13 recorded states for the reopened first project and its offline HTML. The second project has a different area curve.

## Separate device check

When the build is available on a real iPhone, add a conflicting required B to the guide’s A request. Type B and cancel once. Reopen the question and type A. With the keyboard still open, rotate to landscape and back, checking the whole question, caret and both buttons after each movement. Tap **Prüfen** once and expect exactly one preview. Verify A plus B or C and the empty restart counters. With a keyboard that offers candidate selection, accept a provisional letter and check that only the next deliberate confirmation opens the review. In Randflug hold right, add **Sprint jump**, slide left on A✓ and check for 1/4 landings and 1/2 crystals. Record Safari's response separately. Any real hosted planner check requires separate approval.
