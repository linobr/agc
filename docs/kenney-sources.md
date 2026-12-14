# Kenney models in AGC

AGC ships a searchable snapshot of 749 static models by [Kenney](https://kenney.nl/), totalling 17,034,828 bytes. The source packs and their self-contained GLB conversions are available under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See the pinned [Tiny Game Engine distribution and license](https://github.com/Hidencod/tge-assets/blob/910146fb1a9e598f9eafd3bf0fa6ef8294d5f693/LICENSE). [Support Kenney](https://kenney.nl/donate).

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

Search runs against the bundled index. Selecting a model loads a GLB from the same AGC installation. Text, scans and API keys stay out of the library search. Each [catalog record](../src/kenney-catalog.mjs) provides the original pack page, pinned distribution URL, license, AGC file path, byte count, SHA-256, triangle count, uniform scale and conservative grounded clearance box. A river segment or a bridge is a decorative model. It does not change the scan or create a walkable surface.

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
unzip -q "$work/packs.zip" '*/catalog.json' '*/packs/*/*.glb' -d "$work"
node scripts/import-kenney.mjs --input "$work/tge-assets-$revision" --out "$work/staged"
diff -r public/kenney "$work/staged/public/kenney"
diff src/kenney-catalog.mjs "$work/staged/src/kenney-catalog.mjs"
```

The [importer](../scripts/import-kenney.mjs) enumerates the pinned pack manifests. It limits each model to 140,000 bytes and filters duplicate lettered variants, many kit fragments, weapons, skinned or animated assets and flat or empty geometry. Pack names, filenames and scene-node labels supply the searchable names. Optional synonyms and German translations help discover existing entries. No runtime URL comes from a prompt.

Two packs, Nature and Space, point their scene at the child of an identity transform. The importer checks the exact parent and scene structure before changing a single JSON digit in the GLB to select its true root. This preserves all geometry, materials, textures and transforms. Hashes refer to the files served by AGC. The upstream size hints can differ by a few padding bytes. The importer verifies exact content via the pinned manifest digest. Each model fits a 1.7 m horizontal span and 2.5 m height, with clearance dimensions rounded up to the next micrometre.

For future updates, review the source and license before changing the archive, catalog or model-set pins. Keep existing IDs bound to their original bytes so saved projects continue to load. New bytes under the same source name require a new versioned ID.
