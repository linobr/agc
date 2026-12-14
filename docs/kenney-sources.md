# Kenney models in AGC

AGC ships a searchable snapshot of 749 static models by [Kenney](https://kenney.nl/), totalling 17,034,828 bytes. The source packs and their self-contained GLB conversions are available under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See the pinned [Tiny Game Engine distribution and license](https://github.com/Hidencod/tge-assets/blob/910146fb1a9e598f9eafd3bf0fa6ef8294d5f693/LICENSE). [Support Kenney](https://kenney.nl/donate).

## Bundled models

| Original pack | Imported models |
| --- | ---: |
| [City Kit Commercial](https://kenney.nl/assets/city-kit-commercial) | 2 |
| [City Kit Roads](https://kenney.nl/assets/city-kit-roads) | 41 |
| [City Kit Suburban](https://kenney.nl/assets/city-kit-suburban) | 20 |
| [Food Kit](https://kenney.nl/assets/food-kit) | 196 |
| [Furniture Kit](https://kenney.nl/assets/furniture-kit) | 128 |
| [Hexagon Kit](https://kenney.nl/assets/hexagon-kit) | 51 |
| [Mini Arcade](https://kenney.nl/assets/mini-arcade) | 9 |
| [Nature Kit](https://kenney.nl/assets/nature-kit) | 170 |
| [Space Kit](https://kenney.nl/assets/space-kit) | 52 |
| [Survival Kit](https://kenney.nl/assets/survival-kit) | 47 |
| [Toy Car Kit](https://kenney.nl/assets/toy-car-kit) | 13 |
| [Watercraft Kit](https://kenney.nl/assets/watercraft-kit) | 20 |

For these 749 models the editor searches the bundled index and loads GLBs from the same AGC installation when previewing. Text, scans and API keys stay out of the library search. Each [catalog record](../src/kenney-catalog.mjs) provides the original pack page, pinned distribution URL, license, AGC file path, byte count, SHA-256, triangle count, uniform scale and conservative grounded clearance box. A river segment or a bridge is a decorative model. It does not change the scan or create a walkable surface.

## Optional online models

AGC ships an [index of 1,408 more CC0 models](../src/online-rows.mjs) from 23 additional Kenney packs. The model files stay on [Hidencod/tge-assets](https://github.com/Hidencod/tge-assets) until requested. The following counts describe the approved set. Live availability may vary.

| Pack ID | Approved files |
| --- | ---: |
| [building-kit](https://kenney.nl/assets/building-kit) | 36 |
| [car-kit](https://kenney.nl/assets/car-kit) | 39 |
| [castle-kit](https://kenney.nl/assets/castle-kit) | 58 |
| [city-kit-industrial](https://kenney.nl/assets/city-kit-industrial) | 14 |
| [coaster-kit](https://kenney.nl/assets/coaster-kit) | 155 |
| [cube-pets](https://kenney.nl/assets/cube-pets) | 24 |
| [factory-kit](https://kenney.nl/assets/factory-kit) | 69 |
| [fantasy-town-kit](https://kenney.nl/assets/fantasy-town-kit) | 72 |
| [graveyard-kit](https://kenney.nl/assets/graveyard-kit) | 82 |
| [holiday-kit](https://kenney.nl/assets/holiday-kit) | 90 |
| [mini-arena](https://kenney.nl/assets/mini-arena) | 14 |
| [mini-dungeon](https://kenney.nl/assets/mini-dungeon) | 19 |
| [mini-forest](https://kenney.nl/assets/mini-forest) | 19 |
| [mini-shop](https://kenney.nl/assets/mini-shop) | 24 |
| [mini-skate](https://kenney.nl/assets/mini-skate) | 29 |
| [minigolf-kit](https://kenney.nl/assets/minigolf-kit) | 106 |
| [pirate-kit](https://kenney.nl/assets/pirate-kit) | 64 |
| [platformer-kit](https://kenney.nl/assets/platformer-kit) | 142 |
| [prototype-kit](https://kenney.nl/assets/prototype-kit) | 90 |
| [racing-kit](https://kenney.nl/assets/racing-kit) | 106 |
| [retro-fantasy-kit](https://kenney.nl/assets/retro-fantasy-kit) | 46 |
| [retro-urban-kit](https://kenney.nl/assets/retro-urban-kit) | 29 |
| [train-kit](https://kenney.nl/assets/train-kit) | 81 |

In **+ → AI chat**, keep **Search 3D libraries first** checked and enable **Check online for missing models** (off by default). The chat lookup runs only for submitted library requests with unmatched objects.

To choose a particular variant, open **+ → 3D library** and check **Include online models**. Browsing and filtering use bundled metadata and thumbnails. The **↓ Online** label identifies models that need a download. At preview time, AGC asks for permission if the selected files need downloading. It uses the selected IDs directly, so browsing and previewing a manual selection do not need the live search catalog.

1. The [chat lookup](../src/online-library.js) reads [main/catalog.json](https://raw.githubusercontent.com/Hidencod/tge-assets/main/catalog.json) on demand and caches the available entries in the tab for up to five minutes. It accepts only Kenney packs marked CC0-1.0 with the expected pack URL and matching model IDs, file paths and sizes. The live index can narrow the list of approved files. It cannot add new models or specify download URLs.
2. AGC matches names in the browser. For matching models with space in the scene, the [loader](../src/asset-loader.js) uses [fixed file paths](../src/online-catalog.mjs) at the same distribution revision as the bundled import. It checks the exact byte count and SHA-256 digest before decoding. GitHub sees the IP address and requested files, which can reveal model choices. The lookup sends no prompt, scan, project or API key.
3. If the catalog is unavailable, AGC can still preview bundled matches. A saved [v11 project](../AGC_PROJECT_FORMAT.md) uses stable IDs. Reopening it requires confirmation for any necessary GitHub downloads and uses the pinned files directly. The exported game uses embedded files offline.

## Verify the installed files

After `npm ci` and `npx playwright install chromium`, run `node scripts/import-kenney.mjs --check` with Node 22 or newer. The check runs offline. It verifies the versioned model set and byte digests, decodes every GLB with AGC's validator and Three.js loader in Chromium, measures its bounds and triangles and compares the regenerated catalog with the shipped one.

## Reproduce the import

From the repository root with the same dependencies, stage a fresh import on macOS or Linux.

```sh
set -eu
revision=910146fb1a9e598f9eafd3bf0fa6ef8294d5f693
work=$(mktemp -d)
curl --fail --location "https://codeload.github.com/Hidencod/tge-assets/zip/$revision" -o "$work/packs.zip"
echo "67699ff444f48df6a2fdeccc1c42150d85c4cc101d01e36088f05c638da14287  $work/packs.zip" | shasum -a 256 -c -
unzip -q "$work/packs.zip" '*/catalog.json' '*/packs/*/*.glb' '*/packs/*/thumbs/*.webp' -d "$work"
node scripts/import-kenney.mjs --input "$work/tge-assets-$revision" --out "$work/staged"
diff -r public/kenney "$work/staged/public/kenney"
diff src/kenney-catalog.mjs "$work/staged/src/kenney-catalog.mjs"
node scripts/index-online.mjs --input "$work/tge-assets-$revision" --out "$work/staged"
diff src/online-rows.mjs "$work/staged/src/online-rows.mjs"
diff -r public/online-previews "$work/staged/public/online-previews"
```

The [importer](../scripts/import-kenney.mjs) enumerates the pinned pack manifests. It limits each model to 140,000 bytes and filters duplicate lettered variants, many kit fragments, weapons, skinned or animated assets and flat or empty geometry. Pack names, filenames and scene-node labels supply the searchable names. Optional synonyms and German translations help discover existing entries. No runtime URL comes from a prompt.

Two packs, Nature and Space, point their scene at the child of an identity transform. The importer checks the exact parent and scene structure before changing a single JSON digit in the GLB to select its true root. This preserves all geometry, materials, textures and transforms. Hashes refer to the files served by AGC. The upstream size hints can differ by a few padding bytes. The importer verifies exact content via the pinned manifest digest. Each model fits a 1.7 m horizontal span and 2.5 m height, with clearance dimensions rounded up to the next micrometre.

The [online indexer](../scripts/index-online.mjs) uses the same verified archive. It checks the catalog digest, excludes packs already bundled and skips duplicate files. It accepts self-contained GLBs up to 400,000 bytes and 25,000 triangles that pass the source and geometry filters without repair. The generated rows contain file identifiers, hashes, sizes, triangle counts, scales and bounds. The indexer also stages a WebP thumbnail from the archive for each approved model. The online GLBs stay out of the editor package.

For future updates, review the source and license before changing the archive, catalog or model-set pins. Keep existing IDs bound to their original bytes so saved projects continue to load. New bytes under the same source name require a new versioned ID.
