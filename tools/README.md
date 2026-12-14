# Rebuilding map data on macOS

The atlas runs without a game export. These tools rebuild Spark in the Dark 0.4 layers using the existing `geometry-*.json` and `places.json`. Run commands from the repository root with [uv](https://docs.astral.sh/uv/).

Check the SHA-256 of your assembly against `ASSEMBLY` in `build_survey.py`. Builds labelled 0.4 can differ.

```sh
game="/path/to/sid.app"
shasum -a 256 "$game/Contents/Resources/Data/Managed/Assembly-CSharp.dll"
grep "^ASSEMBLY =" tools/build_survey.py
uv run --python 3.12 tools/sid_export.py --data "$game"
```

## Export files

Each tier (scenes level2 through level5) produces two files in a new `~/Desktop/sid-atlas-…` directory.

- `tier-N-index.zip` contains navigation polygons, the hierarchy, transforms and components.
- `tier-N-geometry.zip` contains meshes, colliders and triggers. Check `report.json` for omissions. Textures and materials are excluded.

Use `--tier 1` for a trial run. Resume with `--resume "$export_dir"` using the same game build and export mode. Completed ZIP files with valid CRCs are skipped. A `.partial` file is incomplete. Keep all exports outside Git.

Use `--colliders-only` to omit render meshes. For indices alone, Python 3.10+ can run `python3 tools/sid_export.py --lite --data "$game"`. The default geometry export selects architecture by name. Use `--all-renderers` for every enabled MeshRenderer with a MeshFilter.

## Rebuild layers

Set the directory to the one containing all four matching index and geometry pairs.

```sh
export_dir="$HOME/Desktop/sid-atlas-EXAMPLE"
uv run --python 3.12 tools/build_survey.py "$export_dir"
uv run --python 3.12 tools/build_interiors.py "$export_dir"
```

`survey-N.json` stores heights and outlines in centimetres. Flat faces use the geometry height. New boundaries use interpolated heights. The collider section at 1.1 m is simplified. Notes use `Note.Id` for journal links. Pass `--tier 1` to the survey script to rebuild a single tier.

In `interiors.json`, each `props` row describes the largest suitable collider per Transform. Fields are type, right, down, bottom Y, width, depth, height, angle in degrees and ID. Lengths are in centimetres. Details and shadows are illustrative.

The `items` coordinates use metres. Entries require SaveableObject, ObjectInteraction and a known type. The filter excludes duplicates, inactive nodes, apparent generators, inventories and test branches. Actual availability varies by run.

## Lighting

See [light controls and coverage](../docs/LIGHTS.md) for the four-index rebuild and native emitter audit. Use a fresh export for the native lights and container records.

## Rooms and furniture

```sh
uv run --python 3.12 tools/build_explorer.py "$export_dir"
uv run --python 3.12 tools/audit_models.py "$export_dir"
uv run --python 3.12 tools/build_furniture.py "$export_dir"
uv run --python 3.12 tools/build_containers.py "$export_dir"
```

Append a tier number to the first command for a single tier. The room builder resolves Transform hierarchies and static batches, welds vertices on a grid and removes small or duplicate faces. Each `rooms-N.json` record gives the filename, X and Z origin in metres and byte length of a 64 m tile. Gzipped ATX1 tiles use local indices and 2 cm coordinate increments. They exclude source archives, textures, materials and model identifiers.

Two website records use `relief` in place of a filename. These areas and unavailable tiles use walls, stairs and furnishings from the relief layers.

The audit checks finite coordinates, vertex indices, submesh ranges and static batch references. It reports missing export data separately. Inspect the resulting scene visually as well.

`furniture-N.json` stores primitive sizes and centres in centimetres and 3×4 placement matrices scaled by 1,000. Collider reconstructions inherit orientation from the Transform chain. Legs, tabletops, hoops and materials are estimates. The builder excludes random spawn variants, utility volumes and character parts.

Build ATX1 surfaces and room manifests before furniture. `model_support.py` samples points on and inside volumes. A group survives if one sample lies within 15.5 cm of a room or plan surface. Adjacent objects use a 9 cm tolerance in local coordinates. This can exclude hanging objects or treat a wall as support. Beyond 323 m on either horizontal axis the check uses relief outlines.

`containers-N.json` uses the map point ID, style, 3×4 matrix scaled by 1,000 and local boxes in millimetres. Each box stores centre XYZ followed by size XYZ. Cabinet doors and drawers use child bounds in the interaction frame. The shelf panel is an estimate. Mounted interactions have no extra body. Active points with a random flag stay out of the model layer. Mesh picking uses the owning point ID per triangle.

## High-detail local build

```sh
uv run --python 3.12 tools/build_precise.py "$export_dir" "$HOME/Desktop/Atlas-Precise"
python3 "$HOME/Desktop/Atlas-Precise/start.py" --port 8130
```

Use a new directory outside this repository and keep the result private. ATX2 tiles cover 32 m and store float32 coordinates in metres. After resolving transforms and static batches, the builder keeps every face of selected surfaces. The website uses compact ATX1 tiles.

The activity and object filters in `build_explorer.py` still apply. Runtime spawns, animations, textures and game materials are excluded. Select **View and controls → Game meshes only** to hide backing surfaces, reconstructed furniture, container panels and section caps. Raise the manual cutoff above the room to inspect it without clipping. **Full tier** fits the plan or relief to the screen.

After changing contours or stairs, run `uv run --python 3.12 tools/build_foundations.py`. The `backing-N.json` layer fills wall gaps and bounded cavities. It has no effect on navigation.

## Floor plan and item names

Run the following commands from the repository root with your own Spark 0.4 exports.

```sh
uv run --python 3.12 tools/build_contours.py /path/to/exports
python3 tools/build_item_names.py /path/to/Data/sharedassets0.assets
```

The floor plan and flight mini-map share two rock sections at 1.1 and 2.25 metres. Their outlines are simplified for drawing. Wall cavities use the same bounds as the 3D backing. None of these overlays affects picking or pathfinding.

The second command reads `sharedassets0.assets`, `sharedassets1.assets` and `globalgamemanagers.assets` from the same directory. Keep the files together and use a single game build. It checks the English names against the equipment catalog and adds short names for pickup prefabs and supplies used in Live search.

The 0.4 index has 271 English keys across 14 language packs. Eight Hungarian entries are missing. Missing translations stay absent in the index. Live falls back to the English label or a readable form of an unknown item key. This index cannot establish whether a specific item spawned in a run. Do not commit scene archives or game assets.

## Interaction graph

After building lights and interiors, run `uv run tools/build_interactions.py EXPORT_DIR`.
Supply the four paired scene indices and geometry archives from the same build.
The generator checks the assembly hash and local component types. It follows
serialized references for switches, pressure plates, lock keys, artifacts,
paired doors, ladders, ropes, grates and creature calls. A return link in the
UI is for inspection. Only an explicit destination is labelled **Leads to**.

The visibility anchor uses ObjectInteraction.CheckPoint. Highlight shapes are
derived from enabled box colliders on the same transform, excluding oversized
boxes. Call volumes use the trigger box or a horizontal ring for a sphere.
These are projected outlines. They can differ from the model silhouette.
A missing reference, an animation, or a small distance alone never creates an edge.

The hidden-door hint follows OpenHiddenDoor.Update and its facing, range,
visibility, danger and movement checks. Lamp mode changes the highlight intensity.
CreatureCallTrigger.OnTriggerEnter iterates the linked creatures and tests
whether they are alive. CallCreature checks paths. A trigger is neither a
guaranteed encounter nor a new spawn. The roster includes Creature subclasses
with placed transforms, excluding menu and background scenes.

Run `node --test tests/interactions.test.mjs` to validate the graph and
`python tests/interaction_view.py` to exercise picking and navigation.

The 0.17.0 snapshot has the following inventory. A link counts a directed
reference once. The interface can also show it on the target card. The ten
paired references describe five pairs. There is no pairing evidence in this
data for the other 29 doors.

| Tier | Hidden doors | Additional interactions | Creature placements | Call zones | References |
| --- | ---: | ---: | ---: | ---: | ---: |
| I | 10 | 41 | 190 | 63 | 149 |
| II | 8 | 55 | 249 | 68 | 228 |
| III | 7 | 30 | 232 | 55 | 205 |
| IV | 14 | 78 | 268 | 45 | 336 |
| Total | 39 | 204 | 939 | 231 | 918 |

Use `node --test tests/scene-markers.test.mjs` to check counts, references,
group pairs and anchor offsets. These checks establish consistency of the
export. Confirm trigger conditions in the installed game before reporting
a specific run. A scene transform can hold two actions. Preserve both its
group and ID when navigating from the directory.

## Scene items

The container tools accept the original audited build and hotfix 0.4.0.2. The importer checks the assembly hash in all four reports and rejects mixed builds. Generate the item lists from the same installation. Geometry and texture exporters retain their own build checks.

Keep raw exports outside the repository. Start with four fresh version 2 index ZIPs in `$export_dir` from the same audited Spark 0.4 Mono installation. No geometry pass is required. Generate the complete lists beside the indices, then validate the references and rebuild the public data.

```sh
uv run --python 3.12 tools/build_prefills.py --data "$game" --out "$export_dir/prefills.json"
python3 tools/import_prefills.py "$export_dir"
```

For an existing export containing all five files, run just the second command. Use `--out /tmp/catalog.json` on the importer for a dry run outside the map. The importer verifies assembly digest, level, archive integrity, component ownership, creature components, item keys and slot counts. It reuses exact references only within the same scene. Unknown entries retain their positions as null. The four output maps use scene transform IDs as keys. See [coverage](../docs/LOOT.md#scene-lists). Refresh the offline cache after publishing catalog changes.

## Local container models

Use `uv run --python 3.12 tools/game_models.py --data "/path/to/sid.app"`. The default path is the macOS Steam installation. The same tool accepts a Unity Mono data directory with the matching audited assembly. Use `--tier 1` for a single tier. Keep the four generated gzip files under `~/.dargroth-atlas/v0.4/` and out of Git. The companion and the standalone server only serve these four names over loopback to requests with the local header. The public site has no access to these files.

The importer starts from all 745 group 7 transforms. It checks positions against the scene origins, includes active descendants and reads MeshFilter and MeshRenderer references, static batches, UV0, material scale and offset, and supported base-colour textures. Textures are converted to JPEG at up to 2048 pixels per side. It skips illustrative fill meshes, shares cabinet bodies across sections, and keeps owners for the individual doors. It does not reproduce animation, game lighting, normal maps, equipment state or shader-specific effects. A material without a recognised texture uses Atlas shading. A counted owner has at least one mesh. Check the messages for missing parts and texture failures.

By default the map shows only 672 unflagged active locations. Opening 3D for a conditional point or with a matching Live inventory can add it to that view. Missing entries in an installed pack do not receive generated replacement chests. Remove or move the local pack and reopen 3D to return to the standalone fallback.

## Selective map and icon export

Run this independent script against the audited 0.4 Mono installation. It defaults to the Steam copy of `sid.app` on macOS. Use `--data "$game"` to select another installation. It reads local files and never sends the output anywhere. Keep it outside the repository. Check redistribution rights before sharing game artwork.

```sh
uv run --python 3.12 tools/atlas_export.py
uv run --python 3.12 tools/atlas_export.py --verify "$HOME/Desktop/Atlas-Map"
uv run --python 3.12 tests/atlas_export_checks.py
```

The default writes to `~/Desktop/Atlas-Map`. Use `--containers-only` for container geometry and all linked icons in `~/Desktop/Atlas-Containers`, or `--icons-only` for icons in `~/Desktop/Atlas-Icons`. Set `--size 512`, `1024` (default) or `2048` for the maximum surface texture edge. Icons are cropped from sprites and capped at 512 pixels. Changing settings, build or script requires a new destination via `--out`.

Repeat the same command to resume. Leave `.state` in place. Successful stages with matching inputs and SHA-256 hashes are reused. Only ZIP files listed in `Atlas-report.json` belong to the current run. A complete report means all requested stages ran. Check each stage's counts, issues and samples for missing content. Issues produce a nonzero exit code. Verification checks file sizes, hashes and ZIP CRCs. Each ZIP is at most 24 MiB. Concatenate any member fragments ending in `.part0001`, `.part0002` and so on in order before decoding.

- `01-icons` contains PNGs and `icons/index.json.gz`. Links map a group, key and field to a Unity reference. Each reference identifies its source file and path ID. Items use Image when Icon is unset. Only selected fields on serialized items, characters, effects, notes, books and traps are scanned. Runtime-only links can be absent.
- `02-tier-N` contains a scene hierarchy for enabled renderers in levels 2–5. It filters helpers and decorative fill samples and keeps inactive variants under selected interactive objects. Each transform row contains the transform ID, parent ID, GameObject ID, name, active flag, quaternion xyzw, translation xyz and scale xyz. Each renderer row contains the transform ID, mesh key, material keys, batch basis transform (zero for world space), first submesh, count (zero for all), inactive flag, skinned flag and enclosing BoxAction transform ID or zero. The box count can include objects outside the map's curated marker list. Check `unlinked_boxes` before assuming coverage. World coordinates map to x minus origin x, origin z minus z, and height y.
- `03-materials` records selected surface slots, UV scales and offsets, colors and scalar parameters. It excludes shaders and baked lighting.
- `04-box-meshes` and `05-box-textures` contain container dependencies, including shared assets. `04-meshes` and `05-textures` supply the remaining map dependencies. Merge each kind's `box-index.json.gz` and `index.json.gz` by reference. The content hash selects the NPZ or PNG. Mesh arrays contain Unity coordinates, indices and ranges of original submesh ID, first index and index count. Optional streams include normals, tangents, UVs and colors. Skinned meshes retain static geometry only.

This is an intermediate format. No game code, full asset files, saves or animations are packaged.

### Build a private copy with embedded models

Use the full selective export. The builder checks ZIP sizes, SHA-256 and CRC, joins split members, verifies selected asset digests and matches every container transform against the map. Work in a fresh copy outside the repository to avoid committing art. From the repository root run

```sh
release="$(mktemp -d)"
cp -R web start.py "$release/"
uv run --python 3.12 tools/build_art.py "$HOME/Desktop/Atlas-Map" "$release/web/data/v0.4"
python3 "$release/start.py"
```

The output supplements the existing rooms with original containers, shared cabinet parts, albedo maps and selected normal and gloss maps. It uses only the selected submeshes from static batches. The layered Living 021ATL surfaces use the matching baked 021ATL atlas. Materials without an exported base texture use map shading. The unchanged room geometry, dynamic actors and runtime effects are outside this build step. The optional art manifest only maps unambiguous item, buff and creature keys to sprites. The checked-in manifest includes game sprites. Keep exports private unless redistribution is authorized. Use separate release directories for different packs. When replacing an existing deployment, change the service worker cache version so different model packs cannot share an old cache.

### Build a private Live environment pack

Use the same verified export for both builders. Use a fresh staging directory outside the checkout and a matching 0.4 Managed directory. The output is for the local companion. Keep the archive and staging tree private.

```sh
release="$(mktemp -d)"
pack="$HOME/Desktop/Atlas-Map"
cp -R LICENSE web docs companion tools "$release/"
uv run --python 3.12 tools/build_art.py "$pack" "$release/web/data/v0.4"
uv run --python 3.12 tools/build_world.py "$pack" "$release"
node tests/verify-world.mjs "$release"
python3 "$release/tools/package_live.py" --managed "$MANAGED" --world "$release/World"
```

The geometry builder selects active static renderers, omitting skinned meshes, duplicate cabinet parts, helpers and effects. The rig filter also excludes rigid descendants of `GhostStatic_Sith`, `Player` and `InventoryPlayer`. Those attachments can float when their owners are absent. Do not filter by item names or height. Check the 13 affected cells with `node --test tests/world.test.mjs` when updating the scene export or its material IDs. The builder bakes positions and UVs into 16 m tiles and generates lower detail indices for distant surfaces. Full indices remain available for picking and section cuts. The texture pack uses base maps up to 1024 px and normal/gloss maps up to 512 px. Unsupported custom tile materials use map shading. The packager verifies each referenced blob and excludes stale files. To verify an unpacked archive run `shasum -a 256 -c SHA256.txt` at its root.

## Hidden navigation platforms

Run this after rebuilding the survey from the same four indices as the geometry. Start with the original geometry and survey files in a separate directory. The filter checks the build before reading scene transforms.

```sh
uv run --python 3.12 tools/filter_platforms.py "$export_dir" --source "$original" --output "$filtered"
```

Review the four `geometry-N.json` files before copying them into `web/data/v0.4/`. Run `node --test tests/platforms.test.mjs tests/foundations.test.mjs` against the result. Repeating the filter with the same indices is safe. A changed classification requires the original geometry.

Only active downward navigation cubes and creature call helpers entirely below −1.6 m qualify. The entire footprint must fit within 1 cm of the transformed supports and each vertex within 20 cm of their top planes. The filter preserves row IDs for slopes and clipped faces. It removes matches from the player mask, records the IDs in `serviceFaces` for the raw plan, and trims the lower plan and outlines while protecting overlapping rooms. Height alone never selects a polygon.
