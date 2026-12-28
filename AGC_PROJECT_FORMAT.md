# AGC project format, versions 5–17

`.agc` files are UTF-8 JSON with `format: "agc-project"` and an integer `version`.
The editor reads versions 1–17. It saves the first matching version in this table.

| Version | Required feature |
| --- | --- |
| 17 | Two or more My items decorations share an identical embedded GLB |
| 16 | At least one embedded My items decoration in `scenery` |
| 15 | A collectible with an `optional` flag or a gate with a `checkpointGate` flag |
| 14 | A trigger with a gate flag or a goal with a required checkpoint flag |
| 13 | A scan and at least one `scanCopy` on a jump pad or collectible |
| 12 | At least one pair of portal pads in `objects` |
| 11 | A scan and at least one library model in `scenery` |
| 10 | At least one jump pad in `gameplay` and no library models |
| 9 | A scan and at least one decoration in `scenery` |
| 8 | At least one checkpoint or a top-level `timeLimit` |
| 7 | A non-default collectible shape or `moonlight` lighting |
| 6 | An enemy or a route |
| 5 | All other projects |

Later versions support earlier features. Files declaring v6 through v17 must use
at least one feature introduced in that version.

Versions 1–4 migrate to v5 in memory. Version 1 receives
the walk defaults below. Versions 1 and 2 receive an empty gameplay array. Versions 1–3
receive Original mode, an empty cleanup recipe, and Studio presentation defaults. Version 4
retains its crop, auto flag, offset, mode and lighting, adding the v5 defaults below.
Unsupported versions are rejected. Unknown scene fields are ignored and omitted on export.
Gameplay and scenery fields are strict. The settings limit is 2 MiB, with at most 500 scene objects
and one model/scan.

## Fields

| Field | Meaning |
| --- | --- |
| `gameplay[]` | Up to 100 declarative gameplay objects, separate from physical scene objects |
| `itemModels[]` | Required in v17. Unique canonical base64 item GLBs in order of first use when saved. |
| `scenery[]` | Required in v9, v11, v16 and v17, optional in v10, v12, v13, v14 and v15, forbidden in v1–v8. Requires a scan and 1–48 decorations. |
| `route[]` | Optional in v6–v17. An ordered list of 2–128 player foot positions in world coordinates |
| `timeLimit` | Optional in v8–v17. Integer seconds from 10 through 600. Omit for Classic. |
| `objects[]` | Ordered scene objects, including the scan and test primitives |
| `objects[].id`, `name`, `kind` | Unique string ID, display name, `model` or `primitive` |
| `objects[].transform` | Edited position, rotation and scale |
| `objects[].initial` | Transform-reset baseline; preserved independently of the current transform |
| `objects[].bodyType` | `static` or `dynamic` |
| `objects[].collider` | `box` or `compound`; derived bounds are rebuilt from geometry |
| `objects[].source` | Models only: `fileName` (basename), `byteLength`, `sha256` (lowercase hex or null) |
| `objects[].color` | Primitives only: sRGB `#rrggbb`; geometry is the MVP's unit box |
| `objects[].portal` | v12–v17 primitives only. A shared UUID v4 links the two pads. |
| `editor.selectedId` | Selected object ID, or null |
| `editor.firstPerson` | Optional boolean. Start and reset in first person. Omitted for the chase camera. |
| `editor.tool` | `select`, `translate`, `rotate`, `scale` |
| `editor.collidersVisible` | Global collider-overlay visibility |
| `walk.slope` | Maximum walkable slope in degrees, finite number 0–50; default 40 |
| `walk.stepHeight` | Maximum initiated step rise in metres, finite number 0–0.4; default 0.2; zero disables |
| `walk.minArea` | Minimum connected region area in m², finite number 0–10; default 0.1 (not per-triangle area) |
| `walk.spawnMode` | `auto` or `manual`; default `auto` |
| `walk.spawn` | World-space player foot position `[x,y,z]`, or null in auto mode; default null |
| `editor.camera` | `position`, orbit `target`, `near` and `far` clipping planes |

Transforms contain `position: [x,y,z]`, `quaternion: [x,y,z,w]` and
`scale: [x,y,z]`. Rotation uses normalized quaternions, independent of inspector
degrees. Numeric values must be finite, vector components at most 1,000,000 in
absolute value, and scale magnitude between 0.01 and 10,000. Transformed geometry
also passes the MVP's 10,000-unit dimension limit before the current scene is
replaced. Runtime physics bodies, velocities and grab state are not serialized.
Export during a test uses the edited start, and load enters editor mode.

A minimal empty project:

```json
{
  "format": "agc-project",
  "version": 5,
  "presentation": { "lighting": "studio", "exposure": 1.05, "background": "light" },
  "gameplay": [],
  "walk": { "slope": 40, "stepHeight": 0.2, "minArea": 0.1, "spawnMode": "auto", "spawn": null },
  "objects": [],
  "editor": {
    "selectedId": null,
    "tool": "select",
    "collidersVisible": false,
    "camera": {
      "position": [5.5, 4.2, 7.5],
      "target": [0, 1, 0],
      "near": 0.02,
      "far": 500
    }
  }
}
```

## Gates, ordered checkpoints and generated worlds

In v14, a trigger with `gate: true` has no custom rules. Its physical barrier opens once all pickups are collected. A goal with `requireCheckpoints: true` checks enabled checkpoints in gameplay array order, independently of `requireAll`. Both conditions can apply. Start a fresh run to reset the barrier, clock, patrols, pickup set and checkpoint sequence.

In v14, an optional `resume` array contains distinct existing enabled pickup IDs for an untimed gate mission without custom rules or mandatory checkpoints. The editor offers a separate resume action. It restores those items at the safe start. An exported game always starts fresh.

From v15, optional collectibles count towards the displayed score and never satisfy a required pickup. A checkpoint gate also needs at least one enabled checkpoint and stays closed until every enabled checkpoint has been reached in order. An untimed gate mission with no custom rules can also resume at a checkpoint when its goal requires checkpoints. In addition to unique pickup IDs, `resume` may include a prefix of the enabled checkpoint IDs in definition order. The editor validates the checkpoint position again before restoring the player. No player coordinates or script state are saved.

For a branching trail, the generated terrain name is `agc-v3-{world}-{left|right}.glb`. The side indicates the bridge. The deck, rails and stepping stones are editable primitives. The editor simulates both approaches against the current collisions and rules before marking the route ready. Reopening regenerates the terrain only if the source metadata matches.

The application can regenerate terrain named `agc-v1-{world}-{length}.glb` or `agc-v2-{world}-{length}.glb` from the built-in recipe. It compares byte length and SHA-256 before use. Any mismatch uses the standard model picker. Imported scans still need their original mesh. No prompt, account or provider credential is required to load these worlds.

## Scan copies in versions 13–17

A project may have up to six `scanCopy` selections. The editor and the offline
player reconstruct each item from the original scan. The source remains intact.
A replacement scan keeps the actions but drops the source-dependent appearance.

| Field | Definition |
| --- | --- |
| `frame` | First three rows of an invertible affine matrix stored as 12 row-major numbers. It maps the original scan's local coordinates into an orthographic selection centred on the chosen point with a unit-wide capture area and +Z towards the viewer. |
| `speed` | Rotation multiplier in the range −4 to 4. Zero stops rotation. |
| `mask` | Optional selection outline, a 96 × 96 bit grid in row-major order, top left first. Each lowercase hexadecimal digit packs four consecutive cells with the first cell in the low bit. The centre must be selected. Omit to sample a circular area. |

No texture, scan image, model URL, depth or triangle data is stored in a copy.
The saved selection is independent of later cleanup changes and object transforms.
Only the visible surface is sampled. The copy uses its gameplay object's own
position, size and trigger rules. Reduced motion disables spinning.

## Portal pairs in versions 12–17

Each blue floor pad is a primitive with its own `id` and transform. Exactly two
primitives share each `portal` value. A project can contain multiple pairs.
Versions 1–11 and model entries reject this field.

AGC preserves edited pads and checks their placement during play. Both pads
must be static, level and clear. Walk onto one to travel to the other.
Step off the arrival pad to use the pair again. The file stores no activation state.

## Walk state, validation and migration

Versions 2–17 require the complete `walk` object. Invalid numeric types, missing
fields, out-of-range values or malformed spawn vectors are rejected before the
current scene is replaced. Coordinates must be finite and each component within
±1,000,000. Manual mode requires a non-null position. Extra walk fields are ignored
and removed on export. Saving during Walk Test or Game Test keeps the pre-test editor camera. Follow view, first person (**V**), look direction and view reset (**C**) are runtime controls. Movement is camera-relative. Looking around, moving and respawning leave the saved spawn unchanged.

**Advanced → Walk → Scan size** updates the model transform and recalculates Auto Spawn before other objects are placed. The project stores the resulting transform, without a separate unit field. Metric rooms use 1:1 scale by default. The automatic 40 m trial for new sub-metre miniatures without a start never runs on project restore.

Auto mode saves the latest computed spawn, but recomputes it deterministically
from geometry/settings on opening or recalculation. Manual mode preserves its
world coordinates exactly and revalidates them against the current scan. A
geometrically invalid manual spawn does not reject the whole project: the editor
opens, shows the reason and prevents Walk Test until the position is corrected
or **Auto Spawn / Reset** is used. Transforming the scan does not move a manual
world-space spawn with it. Replacing a scan resets the spawn to auto.
**Keep objects and rules** retains walk thresholds. A fresh scene uses the defaults.

Version 1 had no persistent walk settings. Migration adds slope 40°, step height
0.2 m, minimum region area 0.1 m², auto spawn and null coordinates before analysis.
Existing transforms, object IDs, scan references, camera and reset baselines are
unchanged. Older editors cannot read v5 files; keep old project copies to return to the
v1.3.0-cleanup (project v4) or earlier source releases.

Region membership, region IDs, active region, triangle copies, spatial buckets,
performance measurements and debug visibility are derived/session data and are
not stored. Opening a project recalculates these, so no large mesh payloads or
private scan data are introduced into `.agc`.

## Gameplay definitions (v3–v17)

`gameplay` is required in v3–v17 and is an array of at most 100 objects. Versions 1 and 2
receive `gameplay: []`. The editor checks feature versions before that migration.
IDs must be non-empty strings of at most 100 characters and unique across both
scene `objects` and `gameplay`. All gameplay object, rule and action field sets
are strict: unknown fields such as `code`, `script`, `collected`, `elapsed` or
`won` are rejected. No fields are interpreted as executable code.

| Field | Definition |
| --- | --- |
| `id`, `name` | ID as above; non-blank display name, at most 100 characters |
| `type` | `trigger`, `goal`, `collectible`, `enemy` (v6–v17), `checkpoint` (v8–v17) or `launchpad` (v10–v17) |
| `position` | Center in world coordinates `[x,y,z]`, finite numbers within ±1,000,000 |
| `size` | Full axis-aligned extents `[x,y,z]`, each finite and within 0.1–100 |
| `enabled` | Boolean authored initial activation, restored on every restart |
| `rules` | Required array of at most eight ordered rules. Empty for goals, enemies, checkpoints and jump pads |
| `scanCopy` | Optional in v13–v17 for a collectible without `shape` or a jump pad with `surface: true`. Requires the original model. |
| `surface` | Optional boolean on jump pads only. Use `true` for a ring on the scan. Omit or set to `false` for the standalone pad. |
| `shape` | Optional on collectibles in v7–v17. Allowed values are `coin`, `star` and `chest`. Omit for a gem. Appearance never changes the contact bounds or rules. |
| `optional` | Optional boolean from v15 for collectibles. A bonus is excluded from the required count. |
| `checkpointGate` | Optional boolean from v15 on a trigger with `gate: true`. Also require the enabled checkpoint sequence. |
| `gate` | Optional boolean in v14–v17 for triggers only. An enabled gate blocks the player while required items remain. A gate has no custom rules. |
| `requireCheckpoints` | Optional boolean in v14–v17 for goals only. Require enabled checkpoints in definition order. |
| `requireAll` | Required boolean for goals only; other object types must omit it |

Each rule contains exactly `event` and `action`. Trigger events are `enter` and
`leave`; collectible events are `collected`. Goals use their built-in contact win
condition and cannot carry custom rules that might contradict `requireAll`.

| Action fields | Meaning |
| --- | --- |
| `{ "type": "showMessage", "text": "…" }` | Non-blank literal text, 1–500 characters |
| `{ "type": "activate", "targetId": "…" }` | Activate a referenced gameplay object |
| `{ "type": "deactivate", "targetId": "…" }` | Deactivate a referenced gameplay object |
| `{ "type": "completeObjective", "objective": "…" }` | Complete a non-blank label of 1–100 characters, once per run |
| `{ "type": "finishGame" }` | Finish immediately; independent of built-in goal prerequisites |

Every target ID must exist in `gameplay`, not merely in the scan/primitive list.
Deleting a target in the editor also removes rules referencing it. Target
references are validated before any current scene replacement. Structural errors
leave the current scene intact, just like invalid scan metadata or walk settings.

Example entry:

```json
{
  "id": "welcome-trigger",
  "name": "Welcome",
  "type": "trigger",
  "position": [0, 1, 0],
  "size": [2, 2, 2],
  "enabled": true,
  "rules": [
    { "event": "enter", "action": { "type": "showMessage", "text": "Find the token, then reach the green goal." } }
  ]
}
```

Runtime contact state, collected IDs, enabled overrides, completed objectives,
elapsed time and win state never enter the file. Saving during a test serializes
the original definitions. Opening always enters the editor with authored initial
visibility. Restart and manual respawn reset the entire run.
Initially disabled items still count toward an all-collectibles goal.

Contact events are gathered once per fixed step before actions are applied.
Actions never dispatch another event. Thus even cyclic ID references cannot
create an action recursion/loop; activating an occupied trigger requires a later
physical exit/re-entry to fire enter. Goals are checked after all pickups/actions,
so the last collectible may unlock an already occupied goal. A finish action
stops further actions and freezes the run. Strings are rendered with text APIs,
never HTML interpretation.

## Jump pads in versions 10–17

A jump pad counts toward the 100 gameplay objects. Even a disabled pad requires
v10 or later. Versions 1–9 reject `launchpad`. After removing the last jump pad, AGC saves the earliest compatible version.

```json
{
  "id": "pad-1",
  "name": "Jump pad",
  "type": "launchpad",
  "position": [3, 0.12, -2],
  "size": [1.6, 0.24, 1.6],
  "enabled": true,
  "rules": [],
  "surface": true
}
```

Both appearances use the same launch behavior. A grounded player inside the
horizontal ellipse defined by the pad's width and depth launches once if their
feet are within 0.25 m of the base (`position[1] - size[1] / 2`). Leaving the
ellipse horizontally rearms the pad. The file stores no runtime launch state.

<a id="scenery-in-version-9"></a>
<a id="scenery-in-versions-911"></a>

## Scenery in versions 9–17

Each entry holds one applied decoration on a scan. Decorations have no collision
or gameplay rules and cannot be rule targets. The editor expands repeated designs
into separate entries and computes their positions locally. Removing the last
decoration omits `scenery` on save.

Built-in and custom designs require exactly the following seven fields. A library model uses one additional field, `assetId`.

```json
{
  "id": "tree-1",
  "kind": "tree",
  "color": null,
  "scale": 1,
  "position": [2, 0, -1],
  "yaw": 0,
  "parts": []
}
```

- `id` is unique across scene, gameplay and scenery objects and matches `^[A-Za-z0-9_-]{1,100}$`.
- `position` is a world-space base point with three finite components of magnitude at most 1,000,000. `yaw` is a rotation about Y in radians from −2π to 2π. Uniform `scale` is 0.5–2. `color` is a six-digit hex string such as `#c94030` or `null`.
- Built-in kinds use `parts: []`. They are `tree`, `rock`, `bush`, `flower`, `bench`, `table`, `chair`, `lamp`, `crate`, `barrel`, `fence`, `sign`, `tent`, `house`, `car` and `mushroom`.
- A `custom` design requires 1–16 parts. Each part has exactly `shape` (`box`, `sphere`, `cylinder` or `cone`), a six-digit hex `color`, centre coordinates `x`, `y`, `z` and positive full dimensions `width`, `height`, `depth`. All numbers must be finite. Before scaling, the design fits within ±2 m on X and Z and 0–4 m on Y. The lowest edge must be within 1 cm of ground level.

### Gameplay at a model’s base

**In game** adds a standard gameplay object to the separate `gameplay` array.
The editor recognizes a `launchpad`, `checkpoint` or `goal` whose ID is
`agc-prop:` followed by the scenery ID. The X and Z coordinates must match
and the bottom of the gameplay volume must be within 0.00001 m of the base.
The combined ID must fit the 100-character limit. Rules may target that
gameplay ID. The editor moves and resizes the linked volume with the model
and checks incoming rules before removing it. A volume with a different
base remains independent. No extra field or new file version is required.

<a id="library-models-in-version-11"></a>

### Embedded items in version 16

An item has exactly seven fields. It uses the same `id`, `position`, `yaw` and
`scale` as other decorations, plus `kind: "item"`, a nonblank `label` of at
most 65 characters and `glb` containing canonical base64. This is a bounded
AGC Item GLB, in metres relative to the chosen pivot. Placement lifts its
lowest vertex to the ground without moving the horizontal pivot.

The decoder checks a single mesh with local, non-indexed triangles, finite
attributes, material factors and optional masked PNGs on UV0. It rejects
external references and additional data. A generated or aligned underside
is identified in the node name. Each item can have up to 40,000 triangles
and 16 materials. The 2 MiB project limit includes each encoded copy and the
project allows at most 16 embedded item textures. The editor checks these
limits before placement. A larger standalone item can still be exported.

The project and offline game can reopen after the local item is deleted.
The rest of the shelf, credit form, approval and unselected source atlas
are never included in this record. The original scene's own model still
follows the source rules below.

### Shared items in version 17

When two placements use byte-identical item files, AGC writes one root
`itemModels` array for all My items models in that file. Each item replaces
`glb` with a zero-based integer `modelIndex`. The other six fields stay
independent, including `id`, `label` and the placement transform. Different
models with the same name stay separate.

Every entry must be referenced and at least one must be reused. Duplicate
table entries, invalid indices and mixed inline and indexed items are rejected.
Reading resolves each reference into the editable v16 representation before
applying the usual checks. The 2 MiB file limit covers the whole encoded
project. Each placement counts towards the 48 decorations and 16 item textures,
even when several placements share the same data.

Drafts and offline games carry the same self-contained table. Saving rebuilds
it from the remaining placements. Once every item is unique again AGC writes
v16, or an earlier version if there are no items. Editors through v16 cannot
open a v17 project. The exported HTML includes its own compatible player.

### Library models in versions 11–17

```json
{
  "id": "tower-1",
  "kind": "asset",
  "assetId": "lighthouse-small-v1",
  "color": null,
  "scale": 1,
  "position": [2, 0, -1],
  "yaw": 0,
  "parts": []
}
```

`assetId` must match a versioned entry in the [combined catalog](src/asset-catalog.mjs).
The same record works for all 826 bundled [Grab3D and Kenney models](docs/asset-import.md)
and 1,408 [approved online Kenney models](docs/kenney-sources.md#optional-online-models).
For example, `online-car-kit-ambulance-v1` identifies the pinned ambulance GLB.
Only applied placements are saved. Search terms and missing models are excluded.
Every placement has its own unique `id`. Multiple placements can share an
`assetId`. The color is an optional tint and scale is relative to the normalized
model. The `parts` array must be empty. Paths, URLs, scripts and model bytes
are forbidden in these records. The editor verifies each model against the
catalog byte length and SHA-256 digest before replacing the scene.

When opening a project, the editor asks for confirmation before downloading
any uncached online models from GitHub. Their IDs resolve directly to the
[approved files at a fixed revision](src/online-catalog.mjs). Reopening
does not need the live search catalog. If you decline or a file fails
verification, the current scene stays intact.

The playable export stores one [ID, base64 GLB] pair per referenced model
inside the embedded game data. This is separate from the 2 MiB project limit
and the 16 MiB embedded scan limit. The offline player rejects missing,
duplicate, unknown or additional files and never fetches a replacement.

## Checkpoints and time limits in versions 8–17

A checkpoint has the same fields as a trigger, with `type: "checkpoint"` and
`rules: []`. Triggers and collectibles can activate or deactivate it by ID.

```json
{
  "id": "checkpoint-1",
  "name": "Bridge",
  "type": "checkpoint",
  "position": [2, 1, 0],
  "size": [1, 2, 1],
  "enabled": true,
  "rules": []
}
```

On grounded contact with an enabled blue flag, AGC validates and remembers
the player's foot position for this run. A fall or catch returns the player to
the last safe checkpoint. Progress is preserved and the clock keeps running.
Before the first checkpoint, a fall resets the run and a catch returns the
player to the start with progress intact. Restart clears the saved position.
The project stores the flag definition only.

The editor's **Play mode** sets the default for the project and exported game.
For a 45-second race, set `"timeLimit": 45` at the project root. Classic omits
the field. Zero, `null`, fractions and numeric strings are invalid.
**Change mode** in the exported player affects only that session.

## Enemies and routes in versions 6–17

A v6 file must contain at least one enemy or a route. Versions 1–5 reject both
features to prevent loading a different game by dropping data during migration.
The scan reference, cleanup, camera, player settings and existing gameplay objects
follow the v5 schema.

### Enemies

Each enemy counts towards the 100 gameplay objects. A scene permits at most eight
enemies. The authored `position` is the centre of the enemy at its home location.
Its size is fixed at `[0.7, 1.2, 0.7]`. Enemies have an empty `rules` array.
Triggers and collectibles can activate or deactivate enemies by ID.

| Required enemy field | Allowed values |
| --- | --- |
| `behavior` | `guard` stays in place. `patrol` moves along the selected axis in both directions from home. `chase` follows the player within the home radius and returns home otherwise. |
| `axis` | `x` or `z`, included for all behaviours |
| `speed` | Finite number from 0.1 to 4 metres per second |
| `radius` | Finite number from 0.25 to 20 metres |

The following `gameplay` entry creates a sentry that patrols the X axis.

```json
{
  "id": "sentry",
  "name": "Sentry",
  "type": "enemy",
  "position": [1, 0.6, 0],
  "size": [0.7, 1.2, 0.7],
  "enabled": true,
  "behavior": "patrol",
  "speed": 1.2,
  "radius": 1.5,
  "axis": "x",
  "rules": []
}
```

### Route

The optional top-level `route` is an array of 2–128 ordered `[x, y, z]` foot
positions. Each coordinate must be a finite number in the range ±1,000,000.
The scene must include at least one collectible and a goal with `requireAll: true`.
Omit the field when there is no route. Both `null` and `[]` are invalid in a file.
The parser checks the format and objectives. Walkability depends on the loaded scan.
The editor keeps guidance for a matching round trip with the spawn and locked goal
at the start, active gems in order and a mirrored return. It discards stale or
unsupported routes while preserving the gameplay objects.

This route runs 2.25 metres along the negative Z axis and returns.

```json
[[-3, 0.04, 0], [-3, 0.04, -2.25], [-3, 0.04, 0]]
```

## Local scan reference

A model stores a GLB reference in `source`. This reference contains no filesystem paths, object URLs, mesh data or textures. The basename ends in `.glb` and allows up to 255 characters without colons.

| Imported file | Saved `source.fileName` | Accepted when reopening |
| --- | --- | --- |
| `room.glb` | `room.glb` | Original GLB |
| `room.obj` | `room.obj.glb` | Unchanged `room.obj` or **Download GLB copy** output `room.obj.glb` |

The second rule applies to embedded glTF 2.0, OBJ, STL, PLY and OFF. AGC converts one source file up to 32 MiB locally and appends `.glb`, leaving up to 251 characters for the original filename. The stored `byteLength` and `sha256` describe the resulting GLB. **Choose model or GLB copy** reconverts a matching source or reads the saved GLB directly. Both paths require an identical GLB name, size and any stored SHA-256 digest. The project version stays unchanged. See [import formats and scale](docs/TECHNICAL_GUIDE.md#import-formats-and-scale).

The GLB must contain its resources. External
buffer and image URLs are blocked both during preflight and in the loader.
Preflight rejects malformed or duplicate container chunks, out-of-range buffer
views and cyclic scene trees before decoding. The importer accepts up to 32 MiB
of JSON metadata, 8,192 nodes and 128 levels of nesting. Declared buffers,
buffer views and decoded accessor data each have a 256 MiB aggregate budget.

The editor accepts GLBs up to 250 MiB. Keep the source model or GLB copy with the `.agc` file. The playable HTML embeds a GLB up to 16 MiB after conversion. Larger GLBs ship as `scan.glb` beside `index.html` in the ZIP. The player asks for `scan.glb` and checks its size and SHA-256.
The editable project retains its original filename. The exported player starts
with the project’s default play mode. Sound preference stays local to the session.

SHA-256 uses browser Web Crypto when available (HTTPS/localhost). Without it,
`sha256` is null and only filename/size can be checked; the opening UI discloses
that weaker verification. A file with the same name and size is not proof of
identical content. Reopening such a project with Web Crypto calculates a checksum
for the next save. Projects that already have a checksum require Web Crypto to
open. A checksum mismatch blocks loading. Renamed scans must be restored
to their original filename before opening.

## Autosave decision

The editor stores unsaved settings per scene in browser localStorage.
Drafts contain validated project data, including filenames, object names and rule text.
Drafts include placed v16 and v17 items. They omit the source GLB, prompt history and API session. Storage failure preserves
the unsaved-change warning and the option to download the current project.
Restore checks the project, the original scan and the current revision of the
draft before applying a scene. A second tab restores its own working copy.
Only the tab that owns a draft can release it when saving or discarding a scene.
AGC retains the last download per working scene, up to eight recovery copies per
origin, subject to browser storage limits. The original shared download copy
remains readable. When no backup can be made the editor keeps its unsaved-change
warning. Keep manual backups of both files.

## Version 4: reversible scan cleanup

The v4 baseline recipe (migrated to the expanded v5 schema below):

```json
{
  "algorithm": 1,
  "mode": "original",
  "auto": false,
  "crop": null,
  "offset": [0, 0, 0]
}
```

- `algorithm` must equal 1, fixing the recipe semantics. `mode` is `original` or `cleaned`.
- `auto` is a boolean enabling conservative island/outlier filtering and repair of missing/invalid/opposing normals.
- `crop` is null or `{ "operation": "keep", "min": [-1,-1,-1], "max": [1,1,1] }`.
  Operation is `keep` or `remove`. These bounds are in original scan-root coordinates,
  before derived grounding. All coordinates must be finite numbers within ±1,000,000,
  and every maximum must be strictly greater than its minimum. This is the initial crop; v5 adds further crop steps.
- `offset` is a finite three-number translation in scan-root coordinates, applied after filtering.
  Auto Clean derives it from the active root pose to center world X/Z and place the lower bound on world Y=0.
  The root's editable transform and transform-reset baseline remain independent.
- Root `presentation` requires `lighting` (`studio`, `neutral`, `original` or `moonlight` in v7–v17), `exposure`
  (finite number 0.2–3), and `background` (`light`, `dark`). Original lighting means the previous editor rig.

The cleanup recipe saves no triangle lists, textures, geometry buffers or local paths. Opening verifies the
imported GLB and deterministically rebuilds derived geometry before replacing the current scene.
Original mode still retains the recipe for comparison; Reset Cleanup clears it. Unsupported
recipes, numeric strings, invalid bounds and unknown modes are rejected. The previous scene
is retained if rebuilding fails. Walkability, spawn validation and collider bounds are rebuilt
from the selected geometry; gameplay definitions remain intact. The 600,000-triangle cleanup
budget is separate from the unchanged 100,000-triangle walk budget.


## Version 5: optimization, sequential crops and collision proxies

Every v5–v17 model requires the following complete `cleanup` object (algorithm 1 continues to
identify the existing Auto Clean/filter semantics; new fields extend that recipe):

```json
{
  "algorithm": 1,
  "mode": "original",
  "auto": false,
  "crop": null,
  "crops": [],
  "offset": [0, 0, 0],
  "optimization": { "target": 200000, "error": 0.001 },
  "proxy": { "enabled": true, "target": 20000, "error": 0.01 }
}
```

- `mode`: `original`, `cleaned` or `optimized`. Optimized always derives from Cleaned.
- `crop`: initial crop, retained for v4 compatibility. `crops`: up to 31 additional
  `{operation,min,max}` boxes, validated exactly like the first. Each step filters the
  preceding result. Keep retains entire triangles inside; Remove excludes intersections.
- `optimization.target`: integer 100–600000 triangles; `error`: finite relative error
  0.0001–0.005. Desired target is not guaranteed; seams, borders and error budget take priority.
- `proxy.enabled`: boolean; `target`: integer 100–50000; `error`: finite absolute error
  0.001–0.02 in scan-root units. The proxy is derived from Original for Original mode and
  from Cleaned for both other modes. It is optional, position-only, with preserved borders.
- Only proxy geometry within the existing Walk triangle budget and an estimated world-space
  error ≤0.025 is selected. Otherwise the visual geometry is used, with unchanged Walk guards.

Legacy v1–v4 migration fills `crops`, `optimization` and `proxy` defaults. For v4, the initial
crop and all previous cleanup/lighting settings remain intact. Unknown modes, invalid numeric
types/ranges and excessive crop steps are rejected before replacing the current scene.
`presentation`, objects, transforms, gameplay and walk settings retain their existing schema.
No optimized buffers or proxy triangles are serialized. Reopening uses the pinned simplifier
and verified GLB to rebuild them. Original remains byte-for-byte separate on disk. Source
metadata/checksum requirements are unchanged. Preview, proxy debug visibility and the bounded
20-step undo stack are session-only; all applied crop operations are persisted.

### Optional visual enhancement

The optional `cleanup.enhance` object has exactly four fields, for example
`{"version":1,"smooth":false,"patch":false,"detail":true}`. All three flags
are booleans. Presence enables crease-aware normal smoothing on the selected
render mesh. Absence preserves the previous appearance. Surface changes are
visual only. Walking and physics keep using the underlying mesh or proxy.
The project and playable export reconstruct this layer from the source.
Comparisons, detection candidates, rendered views and masks are temporary.
Accepted item actions use the existing gameplay and spawn fields.
A standalone item export or an AI-textured GLB is a separate source file. Placed v16 and v17 decorations are embedded.

### Optional v5 preset / automatic tuning extension

No format bump. Each model's `cleanup` accepts `preset` (`null`, `Object`, `Room`,
`Outdoor`, `Vegetation`) and `autoTune` (boolean). Absent fields in existing v5 recipes
normalize to `null` and `false`; their saved proxy settings stay authoritative. New imports
start with `preset:null, autoTune:true`. Existing v1–v4 migrations still load normally.
The preset is a label for the last explicitly applied defaults, not a constraint on edited
values. Its concrete optimization/proxy values and global `walk` parameters are serialized
in their existing fields. Tuning saves only its winning `proxy.target/error/enabled`, not
trial geometry, reports, timings or buffers. Reopening never reruns tuning automatically.
Invalid preset names/types or non-boolean autoTune values are rejected. HUD visibility and
frame samples remain session-only, as do the trial report and undo history.
