# Import and verify library models

The [catalog](../src/asset-catalog.mjs) separates **833 bundled CC0 models** (`LIBRARY`) from **3,069 optional online CC0 models**. The manual picker defaults to bundled files. **Include online models** expands it to the full list of versioned IDs (`ALL_MODELS`) used by project validation.

| Collection | Models | Source and import instructions |
| --- | ---: | --- |
| Original Grab3D selection | 24 | [Source manifest](../scripts/library-sources.json) and the steps below |
| Grab3D Cozy | 53 | [Three Cozy kits](cozy-sources.md) |
| Kenney, bundled | 749 | [Twelve packs and pinned GLB distribution](kenney-sources.md) |
| tevy, bundled | 7 | [Converted and verified GLBs](tevy.md) |
| tevy, online | 1,661 | [Pinned static model index](tevy.md) |
| Kenney, online | 1,408 | [23 additional packs and their approval checks](kenney-sources.md#optional-online-models) |

The editor ships 24 original provider thumbnails, 802 local renders of the Grab3D Cozy and Kenney GLBs, 7 tevy previews and 1,408 WebP thumbnails from the pinned online distribution. Browsing uses local indexes and thumbnails. The tevy online index shows a local cube and file size. Previewing an online selection asks for confirmation before contacting GitHub or tevy.dev. Run `node scripts/render-library.mjs` to rebuild the 802 renders and follow the [Kenney instructions](kenney-sources.md#reproduce-the-import) to reproduce the online index and thumbnails.

For a library request in **+ → AI chat**, **Search 3D libraries first** starts enabled. **Check online for missing models** is optional and off by default. A submitted request with missing items can then use the GitHub availability catalog. The browser matches names locally, downloads approved files from a pinned revision as needed and checks their length and SHA-256 digest. Each provider sees the IP address and its own file requests. Search text, scans and keys stay out of those requests.

## Check all shipped models

Use Node.js 22 or newer with the project's locked dependencies and Playwright Chromium installed. From the repository root run the offline checks.

```sh
node scripts/import-library.mjs --check
node scripts/import-cozy.mjs --check
node scripts/import-kenney.mjs --check
node scripts/render-library.mjs --check
```

These commands verify the bundled model files, geometry, catalogs and thumbnails. To verify the additional online index, [rebuild it from the pinned archive](kenney-sources.md#reproduce-the-import) and compare the generated rows and previews. This does not require downloading individual models from the live catalog.

## Original Grab3D selection

The original selection has 24 static models. Their GLBs total 14.62 MiB. Each model was selected from the [Grab3D catalog](https://grab3d.com/developers/) with a procedural origin and a [CC0 license](https://grab3d.com/license/). The [source manifest](../scripts/library-sources.json) records each model page, exact GLB URL, license and digest. The chosen variants have at most 15,000 triangles per model and textures up to 1024 pixels per side.

Running `node scripts/import-library.mjs` without flags also checks this selection. It reads `scripts/library-sources.json` and `public/library/*.glb`, verifies each SHA-256 digest, and loads each GLB with the editor's local resource restrictions. It compares the generated catalog and 480 × 390 PNG previews byte for byte with the checkout. If previews differ after a Chromium upgrade, stage a fresh render and review the images before replacing anything.

### Stage a change to the original selection

1. Review the model page and license. Record the exact Grab3D page, download URL, `CC0-1.0` license and SHA-256 digest in `scripts/library-sources.json`. The importer checks the local file against this record. License review happens at selection time.
2. Give each distinct model file a versioned ID such as `palm-tree-v1`. Keep published IDs, file contents and default dimensions stable so saved projects can reopen. For changes to bytes or scale, use a new version.
3. Set `name` and `plural` for English labels. Put all lowercase English and German names in `aliases`, including every form listed in `plurals`. Optional `tags` is a space-separated string of search hints. A search hint alone never selects a model in a prompt.
4. Place the matching `<id>.glb` files together in an input directory. The default input is `public/library`. To try new models without modifying the checkout, copy the current files to a temporary directory and add your reviewed files there.

```sh
work=$(mktemp -d)
mkdir "$work/input"
cp public/library/*.glb "$work/input/"
# Add any new reviewed <id>.glb files to "$work/input" before importing.
node scripts/import-library.mjs --input "$work/input" --out "$work/stage"
diff -u src/asset-catalog.mjs "$work/stage/src/asset-catalog.mjs"
diff -qr public/library "$work/stage/public/library"
```

The staging directory mirrors the project layout. Files with matching names there are overwritten. Review the proposed catalog, thumbnails and GLBs, then copy the approved changes into `src/asset-catalog.mjs` and `public/library`. Run `--check` again and test placement, save, reopen and playable export in AGC.

### Measuring the original models

AGC preserves the authored transforms and scales the model uniformly to fit within 2 m across each horizontal axis and 3 m vertically. Smaller models keep their original size. An optional `maxSpan` in the source manifest lowers the horizontal limit for wide models. It must be a positive number of metres up to 2. The cottage and shipwreck use 1.75 m, the dome tent uses 1.55 m and the flying saucer uses 1.85 m. Each fits individually on Pine Island with its original player start, collectible and goal. The editor still applies the requested relative scale after normalization.

The importer centers the bounds in X and Z and aligns the bottom with the floor. It builds conservative boxes for four height bands bounded at 0%, 8%, 33%, 62% and 100%. Each box covers the horizontal extent of every triangle touching its band. These boxes support placement checks. The GLB supplies the visible model.
