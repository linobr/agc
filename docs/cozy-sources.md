# Grab3D Cozy library

The 14 December 2026 snapshot adds **53 models** occupying 39,749,848 bytes (37.91 MiB). The [generated catalog](../src/cozy-catalog.mjs) records the model page, download URL, license, SHA-256 digest, dimensions and search terms for each GLB in [public/cozy](../public/cozy). AGC searches the shipped snapshot locally. Refreshing the index is a separate maintainer action.

| Grab3D kit | Models in this snapshot |
| --- | ---: |
| [Cozy Buildings](https://grab3d.com/kits/cozy-buildings/) | 12 |
| [Cozy Nature](https://grab3d.com/kits/cozy-nature/) | 22 |
| [Cozy Terrain](https://grab3d.com/kits/cozy-terrain/) | 19 |

## Selection and provenance

The importer reads the full [Grab3D v1 index](https://grab3d.com/api/v1/models.json) following the [developer documentation](https://grab3d.com/developers/). The original 3,045-model index had SHA-256 `3b5faa6b6ecb82544407f6d3aa6b518c5cbaa10423a464fe60502c0d03a179bc`. Grab3D publishes these models under [CC0 1.0](https://grab3d.com/license/). The provider records procedural Blender generation, AI-assisted scripting and no directly generated AI geometry or textures for the included models.

For each unrigged procedural model in those kits with `aiContent: false` and a `CC0-1.0` license, the importer chooses the smallest available GLB. It keeps every result up to 1,150,000 bytes and 15,000 triangles, skipping pages already in [the original library](../scripts/library-sources.json). Only the provider's exact GLB paths are allowed. Downloads are bounded and redirects are disabled.

English and German names, slugs and descriptive tags supply the search vocabulary. Topic tags remain available for browsing. The importer derives aliases and plural forms using language rules. Broad names can match multiple models, with shorter titles first in this catalog.

Models keep their original bytes and transforms. AGC scales down uniformly to a maximum of 1.35 m across either horizontal axis and 2.3 m tall. A centered, floor-aligned box covers each model for placement checks. These are decorative objects. Their appearance alone does not create walkable terrain or gameplay rules.

## Verify a checkout offline

Use Node.js 22 or newer with the locked dependencies and Playwright Chromium installed. From the repository root run

```sh
node scripts/import-cozy.mjs --check
```

This verifies the manifest, filenames, checksums and byte counts. An offline Chromium page uses AGC's local GLB checks and Three.js loader to decode the textures and geometry and remeasure the triangle count, scale and placement bounds.

## Stage a refresh

Use a temporary directory and compare the generated files before copying changes into the project.

```sh
work=$(mktemp -d)
curl --fail --silent --show-error https://grab3d.com/api/v1/models.json -o "$work/models.json"
node scripts/import-cozy.mjs --index "$work/models.json" --download --out "$work/stage"
diff -u src/cozy-catalog.mjs "$work/stage/src/cozy-catalog.mjs"
diff -qr public/cozy "$work/stage/public/cozy"
```

For an offline import, replace `--download` with `--input DIR` pointing to files named `cozy-<slug>-v1.glb`. The importer rejects missing published IDs and changes to their bytes. Keep published models stable for existing projects. Review licensing, aliases, dimensions and new files before promoting a snapshot, then repeat the offline check.
