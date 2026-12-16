# tevy models in AGC

Use **+ → 3D library → tevy** for the seven bundled models. Try “Add a wooden footbridge and a village house” or “Füge eine Holzbrücke und ein Dorfhaus hinzu”. The catalogue bridge is a visual prop. Use a walkable island request to build a physical connection.

**Include online models** adds 1,661 tevy entries to the picker alongside the 1,408 online Kenney entries. The editor keeps names, search terms, placement bounds and file hashes locally. Online tevy cards show the transfer size and a placeholder. **Load tevy.dev previews** requests pictures for the current page only. Switching pages cancels outstanding requests. Picture requests omit credentials and referrers. Individual transfers are limited to 512 KiB.

Selecting a model pins its exact ID. Preview asks before downloading an online picker selection. In AI chat the separate **Check online for missing models** option permits fetching matching files on submission. The relevant provider sees the file path and network address. No search terms, scan, scene or API credentials are sent for these downloads. Reopening a project may need a fresh download. A playable export includes each used file once and the local texture decoder.

## Sources and scope

The [provider documentation](https://tevy.dev/docs) and [source repository](https://github.com/iruizsalinas/tevy) identify the models as CC0. The source [index](https://tevy.dev/models.json) dated 2026-11-10 contained 1,760 models (SHA-256 `0155e23379bd690e3556eb0c1b57eac0b3984300d85d15e1fa1376b5f256447c`).

- The [bundled importer](../scripts/import-tevy.mjs) pins seven source files. It converts the coarsest LOD to standalone GLBs, produces thumbnails and records hashes for both. [Bundled catalog](../src/tevy-catalog.mjs)
- The [optional index](../src/tevy-rows.mjs) uses the coarsest LOD of static assets up to 400,000 bytes and 25,000 triangles. Models with animations or a zero dimension are excluded. The editor uses scaled provider bounds for placement, caps the display size to that box and does not simulate movable parts.
- The online loader verifies size and SHA-256 before parsing, including in the offline player. Only this path accepts a Meshopt placeholder. User imports keep the standard GLB checks. An invalid model can be skipped while reviewing other results.
- [Three.js r180](https://github.com/mrdoob/three.js/tree/r180/examples/jsm/libs/basis) supplies the [Basis Universal](https://github.com/BinomialLLC/basis_universal) transcoder. The [build adapter](../scripts/basis-bindings.mjs) replaces two generated binding factories with static closures in the pinned wrapper. The WASM binary stays unchanged. Review the binding signature and re-run offline texture tests before changing Three.js. [Licence and changes](../scripts/basis.LICENSE.txt)
- MiniSearch runs only for unresolved browsing suggestions. Exact names and aliases govern placement. A fuzzy match does not apply an object.

## Maintenance

Run the offline checks from the repository root.

```sh
node scripts/import-tevy.mjs --check
npm test -- tests/tevy.spec.js
```

For an intentional catalog update, choose a fresh staging directory and review the model names, addresses, orientation, size, thumbnails and checksums before including files. Preserve all previously published IDs and hashes, including any discontinued entries that saved projects still use.

```sh
stage=$(mktemp -d)
node scripts/import-tevy.mjs --download --out "$stage/bundled"
curl --fail --silent --show-error https://tevy.dev/models.json --output "$stage/models.json"
node scripts/index-tevy.mjs "$stage/models.json" "$stage/tevy-rows.mjs"
diff -u src/tevy-rows.mjs "$stage/tevy-rows.mjs"
```

Build with `npm run build` and start `npm run preview -- --port 4299`. In a second terminal run `node scripts/verify-tevy-offline.mjs http://127.0.0.1:4299/agc/`. The check uses the pinned [Gold Coin](https://tevy.dev/models/gold-coin) LOD2 fixture and the bundled Wooden Footbridge. It checks the actual textures, project, ZIP and offline player without contacting tevy.
