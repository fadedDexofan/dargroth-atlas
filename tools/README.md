# Rebuilding map data on macOS

You can [use the map](../README.md) or [install Live](../companion/INSTALL.md) without exporting the game. This guide is for rebuilding the map or mod. Run the commands from the repository root in the same shell. Keep raw game files, exports and private builds outside Git.

| Task | Inputs |
| --- | --- |
| [Package Live](#package-live) | The game's `Managed` directory and the checked-in map |
| [Verify 59 external item references](#verify-external-item-references) | Spark 0.4.0.2 and uv |
| [Rebuild container contents](#scene-items) | Four scene indices and `prefills.json` |
| [Rebuild survey, rooms and interactions](#rebuild-layers) | Four pairs of scene indices and geometry archives, plus the existing `geometry-*.json` and `places.json` |
| [Rebuild rest areas, secret floors and curse markers](#rest-areas-secret-floors-and-curse-markers) | Four 0.4.0.3 scene indices, `geometry-*.json` and `places.json` |
| [Preview local container models](#local-container-models) | An audited installation and a private copy of the map |
| [Check items and creature variants](#check-items-and-creature-variants) | Spark 0.4.0.3 and uv |
| [Check terrain heights and holes](#check-terrain-heights-and-holes) | An installed copy of Spark 0.4.0.3 |
| [Export models, textures and icons](#selective-map-and-icon-export) | An audited installation |
| [Rebuild the Live environment](#build-a-private-live-environment-pack) | Full map and icon export, four scene indices and `Managed` |

Keep raw `CreatureSpawnPoint` records in private indices for comparison only. The 0.4.0.3 component does not establish creature placement; do not add its transforms to the public place catalog. Group 9 stays reserved. Creature placements and call zones are separate records.

## Check the game build

Replace the first path with your copy of **Spark in the Dark**. Install [uv](https://docs.astral.sh/uv/) for the scripts with Python dependencies.

```sh
game="/path/to/sid.app"
data="$game/Contents/Resources/Data"
managed="$data/Managed"
shasum -a 256 "$managed/Assembly-CSharp.dll"
grep -E '^(ASSEMBLY|VERSION) =' tools/spark_build.py
```

Current map producers use the audited 0.4.0.3 digest in `tools/spark_build.py`. Keep levels, assemblies and private reports from the same build. The 59-slot audit below remains an explicitly historical 0.4.0.2 replay; its IDs are not supported by the current map.

## Package Live

[Set up mise](../CONTRIBUTING.md#website) in the repository root. The Live task builds the web files before packaging them. Run `mise run build` before staging a separate private copy.

Install the .NET SDK. The first build restores NuGet packages. Use either command to build the same `Dargroth.Live.dll` from the same checkout. Both read `Assembly-CSharp.dll` and `UnityEngine.CoreModule.dll` from `Managed` without including them in the ZIP.

```sh
# Launcher for the public site
mise run live:build -- --managed "$managed"

# Launcher plus the local map and scenery
mise run live:build -- --managed "$managed" --world web/data/v0.4/world
```

Find the ZIP in `dist/`. The DLL embeds the launcher and the map manifest digest. The `-offline.zip` package also includes `Map/` and `World/` under `UserData/DargrothAtlas/`. Rebuild the DLL whenever you change the local map. To verify either archive after extracting it, run `shasum -a 256 -c SHA256.txt` at its root.

### Release the mod

For the Live release tag `live-v<version>`, use the standalone `Dargroth-Live-<version>.zip` and its `.zip.sha256` file. Keep `-offline.zip` private. GitHub also provides source archives. The [export rules](../.gitattributes) omit map data and screenshots from those archives. Use a Git clone to build the map.

Build from the commit on `main` with the two matching game assemblies on your own machine. Do not put them in GitHub Actions. Preview the release first. The second command requires GitHub CLI access and creates a private draft. It checks the commit, builds in a temporary directory, uploads only the two named files and compares both downloads byte for byte.

```sh
mise run live:release -- --managed "$managed"
mise run live:release -- --managed "$managed" --draft
```

To have GitHub package the mod, use the following command instead of the direct draft upload. It requires permission to run [the manual packaging job](../.github/workflows/live.yml). It can also resume an empty draft if its version, commit and release notes still match.

```sh
mise run live:release -- --managed "$managed" --draft --github
```

The command sends only the public mod DLL from the verified ZIP as a workflow input. Treat it as public. The runner builds the connection page, checks the DLL without loading it and creates the ZIP and checksum from a checkout without map data. A second job compares the ZIP digest with the draft, attaches both files and downloads them again for comparison. The job cannot replace existing assets. Check its result in Actions before publishing. Use the direct upload if the compressed DLL exceeds the workflow input limit.

Review the draft, game version, test limitations and commit. Wait for [the checks and Pages deployment](../.github/workflows/check.yml) to succeed, then smoke-test the exact packaged DLL in-game on the supported setup before publishing the stable release. If an upload or comparison fails, inspect the existing draft before retrying. Never overwrite a published tag.

Download the two assets into the same folder and verify the public copy from the tagged checkout. The check reads the mod as data and compares its eight embedded files against the freshly built connection page. It rejects extra entries, different checksums, mismatched versions and diagnostic builds. With a `.zip.sha256` alongside the archive it checks the entire ZIP too.

```sh
mise run live:build -- --verify "/path/to/Dargroth-Live-<version>.zip"
```

## Export files

```sh
uv run --python 3.12 tools/sid_export.py --data "$game"
```

Each tier (scenes level2 through level5) produces two files in a new `~/Desktop/sid-atlas-…` directory.

- `tier-N-index.zip` contains navigation polygons, the hierarchy, transforms and components.
- `tier-N-geometry.zip` contains meshes, colliders and triggers. Check `report.json` for omissions. Textures and materials are excluded.

Use `--tier 1` for a trial run. Resume with `--resume "$export_dir"` using the same game build and export mode. Completed ZIP files with valid CRCs are skipped. A `.partial` file is incomplete. Keep all exports outside Git.

The default geometry export selects architecture by name. Use `--all-renderers` for every enabled MeshRenderer with a MeshFilter. Use `--colliders-only` to omit render meshes. A full survey requires render meshes.

For [scene items](#scene-items) alone, skip the geometry export and run `python3 tools/sid_export.py --lite --data "$game"` with Python 3.10 or later. Choose one mode per directory.

Set `export_dir` to the directory printed by the exporter. Replace `EXAMPLE` below.

```sh
export_dir="$HOME/Desktop/sid-atlas-EXAMPLE"
```

## Rebuild layers

The following builders update files in `web/data/v0.4/`. Start with all four index and geometry pairs.

```sh
uv run --python 3.12 tools/build_survey.py "$export_dir"
uv run --python 3.12 tools/build_interiors.py "$export_dir"
```

`survey-N.json` stores heights and outlines in centimetres. Flat faces use the geometry height. New boundaries use interpolated heights. The collider section at 1.1 m is simplified. Notes use `Note.Id` for journal links. Pass `--tier 1` to the survey script to rebuild a single tier. This writes the base survey and authored seams; follow the [terrain and Walk steps](#rebuild-distant-3d-scenery) on the same tiers to regenerate measured-rock Walk profiles before committing.

In `interiors.json`, each `props` row describes the largest suitable collider per Transform. Fields are type, right, down, bottom Y, width, depth, height, angle in degrees and ID. Lengths are in centimetres. Details and shadows are illustrative.

The `items` coordinates use metres. Entries require SaveableObject, ObjectInteraction and a known type. The filter excludes duplicates, inactive nodes, apparent generators, inventories and test branches. Actual availability varies by run.

## Rest areas, secret floors and curse markers

Use the four **0.4.0.3** scene indices with the checked-in plans and markers. The following commands compare a rebuild without replacing the map data.

```sh
uv run --python 3.12 tools/build_zones.py "$export_dir" --output "$export_dir/zones.json"
cmp "$export_dir/zones.json" web/data/v0.4/zones.json
```

Omit `--output` to update the map. Each tier in `zones.json` contains three sets of data.

- `rooms` maps a bed's transform ID to the estimated outline of its room in centimetres. The outline comes from walls and doorways on the plan. An unenclosed bed keeps its marker.
- `secrets` contains 28 intact floor tiles in nine named rooms across all four tiers. Each polygon stores alternating X and Z coordinates in centimetres. The builder projects the four corners of the 4 × 4 m mesh through the full transform chain. Recheck the mesh dimensions and floor height against the renderer export before adding another tile type. Approaches, broken floors and unverified areas behind hidden doors are excluded.
- `curses` stores X, Z and Y in metres for active, enabled `CursedLocation` objects on the tier. The four separate `TransitionWay` objects belong to passages between tiers. These points cannot establish the extent of a curse or which locations a Beacon has cleared during play.

## Lighting

```sh
uv run --python 3.12 tools/build_lights.py "$export_dir"
```

See [light controls and coverage](../docs/DATA.md#lighting) for the four-index rebuild and native emitter audit. Use a fresh export for the native lights and container records.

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
precise="$HOME/Desktop/Atlas-Precise"
uv run --python 3.12 tools/build_precise.py "$export_dir" "$precise"
python3 "$precise/start.py" --port 8130
```

Choose a new directory outside this repository and keep the result private. The builder switches the private copy to the rebuilt rooms and updates the offline checksums. The website keeps its bundled ATW1 world. ATX2 tiles cover 32 m and store float32 coordinates in metres. After resolving transforms and static batches, the builder keeps every face of selected surfaces. The website uses compact ATX1 tiles as a fallback.

The activity and object filters in `build_explorer.py` still apply. Runtime spawns, animations, textures and game materials are excluded. Select **View and controls → Game models only** to hide backing surfaces, reconstructed furniture, container panels and section caps. Choose **Height cutoff → No cutoff** to see the whole room. **Full tier** fits the plan or relief to the screen.

After changing the survey or ATW1 tiles, run `uv run --python 3.12 tools/build_foundations.py`. Keep the matching world index and tiles in `web/data/v0.4/world`. The builder uses near-level floor triangles to restore broken edges missing from the survey. It writes these edges and the existing wall supports to `backing-N.json`, then derives the two open storage shafts in `survey-1.json` from the remaining gaps. Neither layer changes navigation.

On tier IV the builder also removes 24 faces from the player mask in `geometry-4.json`. These faces sit behind the lift and museum stair walls or beneath the upper flights. The scene contains no floor at that height. The two flights at each portal and all source rows stay intact. Regenerate `terrain-4.bin` with `tools/build_terrain.py 4`, then run `tools/build_walk.py 4` against the updated mask and terrain.

## Floor plan and item names

Run the following commands from the repository root with your own Spark 0.4 exports.

```sh
uv run --python 3.12 tools/build_contours.py "$export_dir" --atlas-export "$map_pack"
python3 tools/build_item_names.py "$data/sharedassets0.assets"
```

Set "$map_pack" to the same verified map+icons export used to build the ATW1 world tiles; the barracks section resolves surfaces by source name instead of release-specific IDs.

The floor plan and flight mini-map share two rock sections at 1.1 and 2.25 metres. Their outlines are simplified for drawing. Wall cavities use the same bounds as the 3D backing. None of these overlays affects picking or pathfinding.

After rebuilding a survey, regenerate the backing before the contours.

```sh
uv run --python 3.12 tools/build_foundations.py
uv run --python 3.12 tools/build_contours.py --atlas-export "$map_pack"
```

The second command reads the checked-in contours to restore the 2.5D rock walls. On tier II it also matches the edges of the broken floor to the backing triangles. A mismatch stops the rebuild. Pass the export directory as above if the game geometry changed. The builder simplifies the 1.1 m section, then checks that the new walls leave all navigation faces and stairs clear, including passages on other levels. The 3D view uses its own rock meshes.

The second command reads `sharedassets0.assets`, `sharedassets1.assets` and `globalgamemanagers.assets` from the same directory. Keep the files together and use a single game build. It checks the English names against the equipment catalog and adds short names for pickup prefabs and supplies used in Live search.

All 14 language packs include the 27 item keys used in scene lists. Each pack has 283 entries except Hungarian, which has 275. The builder reads scene keys from the published lists and checks that each has a name in every pack.

Missing translations stay absent in the index. Live falls back to the English label or a readable form of an unknown item key. This index cannot establish whether a specific item spawned in a run. Do not commit scene archives or game assets.

## Interaction graph

Build [lights](#lighting) and [interiors](#rebuild-layers) first. Use all four pairs of scene indices and geometry archives from the same build.

```sh
uv run --python 3.12 tools/build_interactions.py "$export_dir"
```

To refresh rest sites, tap handles, pouches and landing points without rebuilding geometry, point `$export_dir` at the four **0.4.0.3** indices.

```sh
uv run --python 3.12 tools/build_interactions.py --refresh-actions "$export_dir"
uv run --python 3.12 tools/build_collider_room.py "$export_dir"
```

Run the second command after regenerating the survey or interaction graph. It checks the nine playable markers under the tier I menu root against the scene, restores the warden’s record and links the switch to its gate. It stops if a marker has moved or conflicts with the existing data. Grate `189884` has no fixed entrance.

The 0.4.0.3 scenes contain 63 interactive rest sites. At 36, close every listed door before resting. Two sites have two doors each. The other 27 have empty door lists and always carry a risk. The generator skips inactive beds and leaves a site unclassified if a door reference cannot be resolved.

For each active `ReservoirTapAction`, resolve the serialized `TapItem` reference to a `HandItem` in the same tier. The nine pairs are stored in `interactions.json` under `tapHandles`. Keep the original item rows in `interiors.json`. The catalog uses them as search aliases and omits only those static pins. See [the IDs and counts](../docs/DATA.md#rest-water-and-hazards).

The generator checks the assembly hash and local component types. It follows
serialized references for switches, pressure plates, lock keys, artifacts,
paired doors, ladders, ropes, grates, portals and creature calls. A return link in the
UI is for inspection. Only an explicit destination is labelled **Leads to**.

The `arrivals` table in `interactions.json` holds local spawn points for active ropes, ladders and grates. Check each child transform against its owner in the scene export. Only Walk uses these coordinates.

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

Run `npm test -- tests/interactions.test.ts` to validate the graph and
`python tests/interaction_view.py` to exercise picking and navigation.

The table includes the four [portal links](../docs/DATA.md#passages-and-geometry)
on tier IV. Each direction counts once. The interface can also show it on the target card. The ten
paired references describe five pairs. The 0.4.0.3 indices confirm that the
other 29 mapped doors have empty `OpenHiddenDoor` reference arrays (4, 8, 5
and 12 by tier). Run `python3 tests/data_coverage.py --exports "$export_dir"`
with the [scene lists](#scene-items) to verify each array and destination.

| Tier | Hidden doors | Additional interactions | Creature placements | Call zones | References |
| --- | ---: | ---: | ---: | ---: | ---: |
| I | 10 | 41 | 190 | 63 | 158 |
| II | 8 | 55 | 249 | 68 | 240 |
| III | 7 | 30 | 232 | 55 | 214 |
| IV | 14 | 78 | 268 | 45 | 348 |
| Total | 39 | 204 | 939 | 231 | 960 |

Use `npm test -- tests/scene-markers.test.ts` to check counts, references,
group pairs and anchor offsets. These checks establish consistency of the
export. Confirm trigger conditions in the installed game before reporting
a specific run. A scene transform can hold two actions. Preserve both its
group and ID when navigating from the directory.

## Rest and secret room outlines

After refreshing the interaction graph, use the same four 0.4.0.3 indices and the published plans.

```sh
uv run --python 3.12 tools/build_zones.py "$export_dir"
npm run build
npm test -- tests/zones.test.ts tests/catalog.test.ts tests/interactions.test.ts
```

`zones.json` stores one record per tier. Room polygons are keyed by bed ID. Both room and secret polygons use alternating X and Z coordinates in centimetres. Curse points use X, Z and Y in metres. The exporter excludes menu, background and transition scenes.

[build_rest.py](build_rest.py) first checks for a single enclosed cell around a bed on the main floor. In seven rooms with gaps in the plan, it joins 190 wooden floor pieces checked against the mesh export. The pieces must share a room with the bed and a linked door, and form a single floor without holes. Leave a bed as a point when neither method works.

[build_zones.py](build_zones.py) projects active, intact `Floor4m_Atl002` tiles in nine named hidden rooms. It verifies the floor height and preserves tile rotation. Check new tile shapes against their renderer meshes before extending the list.

## Verify external item references

This check repeats the lookup for a fixed set of 59 slots in 20 boxes. To check all 147 slots or update the map for another build, use the [full export](#scene-items).

On macOS with Spark 0.4.0.2 installed in the default Steam library, run this from any directory with [uv](https://docs.astral.sh/uv/). The command downloads the extractor and its Python dependencies. You do not need a checkout, previous exports, a running game or a save.

```sh
uv run --python 3.12 https://raw.githubusercontent.com/fadedDexofan/dargroth-atlas/52b098c6203c53a8bc52fc6cbf1951dba056670b/tools/build_prefills.py --missing
```

For another Steam library, append `--data "/path/to/sid.app"`. To use the local script, substitute `tools/build_prefills.py` for the URL. The script reads 20 containers on tiers I–III and writes one private file, `~/Desktop/Atlas-missing.json`. It sends nothing back. Use `--out` to change the destination. The report contains the assembly digest and, per slot, the transform ID, zero-based slot, file index, path ID, external filename, script class and item key. Unknown keys remain visible here for review.

To check a report against the four 0.4.0.2 index ZIPs and the original `prefills.json`, run the following from a checkout. Only this verification step needs the old files.

```sh
python3 tools/import_prefills.py "$export_dir" --missing "$HOME/Desktop/Atlas-missing.json" --out "$export_dir/preview.json"
python3 tests/data_coverage.py --exports "$export_dir" --missing "$HOME/Desktop/Atlas-missing.json"
```

Check the preview and any unlisted keys before changing the catalog. The importer checks the assembly digest, all 59 slot positions and scene references, and consistency for repeated references. The indices lack external filenames, so the importer cannot independently verify a filename or the reported item name. This mode requires a separate preview path.

## Scene items

Use four fresh version 2 index ZIPs from [the index-only export](#export-files) and the same installation to generate `prefills.json`. Use the audited 0.4.0.3 build for current map input. The importer checks all four reports and rejects mixed builds.

```sh
uv run --python 3.12 tools/build_prefills.py --data "$game" --out "$export_dir/prefills.json"
python3 tools/import_prefills.py "$export_dir" --out "$export_dir/catalog.json"
```

The second command writes a preview outside the checkout. To update the map from an export containing all five files, run the following commands.

```sh
python3 tools/import_prefills.py "$export_dir"
python3 tests/data_coverage.py --exports "$export_dir"
```

The full extractor requires `--out`. Keep its private `prefills.json` beside the ZIPs. It records the assembly digest and the file index, path ID and item key for every slot, even if the key is unknown. The importer checks the digest, level, archive integrity, component ownership, creature components, item keys, slot counts and reference order. It warns when reading the original names-only export, which lacks a digest and slot references.

The public catalog uses scene transform IDs as keys. Only identical references in the same scene can share a name. Unidentified entries retain their positions as `null` in a preview. The importer refuses to overwrite an identified slot with a missing or different key. Review such changes in a separate preview first. See [coverage](../docs/LOOT.md#scene-lists). Refresh the offline cache after publishing catalog changes.

## Stage a private copy

Run this block once per private build. It copies the web app and packaging tools without the bundled models, scenery or old build output. The script disables both flags in the copy so local imports and room tiles can load. It keeps the item icons. The checked-in map keeps both flags enabled.

```sh
release="$(mktemp -d)"
cp LICENSE start.py "$release/"
python3 - "$release" <<'END'
from pathlib import Path
import json, shutil, sys
from tools.private_cache import refresh_worker
out = Path(sys.argv[1])
for folder in ('web', 'docs', 'companion', 'tools'):
    shutil.copytree(folder, out / folder,
                    ignore=shutil.ignore_patterns('art', 'world', 'bin', 'obj', '__pycache__'))
path = out / 'web/data/v0.4/art.json'
art = json.loads(path.read_bytes())
art.update(models=False, world=False)
path.write_text(json.dumps(art), encoding='utf-8')
refresh_worker(out / 'web')
END
```

## Local container models

[Stage a private copy](#stage-a-private-copy) first. Bundled models take precedence over local imports.

```sh
uv run --python 3.12 tools/game_models.py --data "$game"
python3 "$release/start.py" --port 8131
```

The default path is the macOS Steam installation. The same tool accepts a Unity Mono data directory with the matching audited assembly. Use `--tier 1` for a single tier. Keep the four generated gzip files `containers-N.bin` under `~/.dargroth-atlas/v0.4/` and out of Git. The companion and the standalone server serve these four names over loopback only to requests with the local header. The public site has no access to these files.

The importer starts from the 745 box transforms in `places.json`. Pouches already have models in the environment. It checks positions against the scene origins, includes active descendants and reads MeshFilter and MeshRenderer references, static batches, UV0, material scale and offset, and supported base-colour textures. Textures are converted to JPEG at up to 2048 pixels per side. It skips illustrative fill meshes, shares cabinet bodies across sections, and keeps owners for the individual doors. It does not reproduce animation, game lighting, normal maps, equipment state or shader-specific effects. A material without a recognised texture uses Atlas shading. A counted owner has at least one mesh. Check the messages for missing parts and texture failures.

By default the map shows only 672 unflagged active locations. Opening 3D for a conditional point or with a matching Live inventory can add it to that view. Missing entries in an installed pack do not receive generated replacement chests. Remove or move the local pack and reopen 3D to return to the standalone fallback.

## Check items and creature variants

Start in the repository root. With [uv](https://docs.astral.sh/uv/) and the default macOS Steam installation, run

```sh
uv run --python 3.12 tools/atlas_export.py --guides-only
```

For a different Steam library on macOS, append `--data "/path/to/sid.app"`. On Windows, find the folder ending in `_Data` beside the game executable. Use its actual path in PowerShell, for example

```powershell
uv run --python 3.12 tools/atlas_export.py --guides-only --data "D:\SteamLibrary\steamapps\common\Spark in the Dark\sid_Data"
```

Only `Atlas-Guides/Atlas-guides.json` on your desktop is needed for review. You can choose a directory outside the game with `--out`. The script checks the game build and all 939 mapped creature placements. It reads no saves and uploads nothing. The report contains only the build hash, known catalog keys and types, numeric fields, object references and coverage checks. Unknown creature names become `null`.

The check covers 183 item keys. Each reference lists the source asset, transform, GameObject and component IDs. The four creature lists follow tier order. Each row gives the transform, GameObject, controller ID and type, CharacterBase ID and journal key.

For game version 0.4.0.3, expect **171 of 183** item keys, **12 missing**, **15 with multiple definitions** and **939 creature placements** with no unresolved journal links. The command saves the JSON and exits with status 1 when an entry needs review. Keep the file. Repeating the export on the same game files cannot resolve these differences. See the [coverage notes](../docs/DATA.md#bestiary-and-item-guide) for the size and weight variants and the [twelve names](../docs/DATA.md#names-without-an-item-definition) without direct matches. Rats and prisoners have no journal key.

To regenerate the public lookup from that report, run

```sh
mise exec -- node tools/import-guides.ts "$HOME/Desktop/Atlas-Guides/Atlas-guides.json"
mise run check
npm test -- tests/import-guides.test.ts tests/guide-data.test.ts tests/catalog.test.ts
```

The [importer](import-guides.ts) checks the build, scene transforms, reference counts and SHA-256 of the generated lookup. A swap between two creatures or two item locations can leave all counts unchanged. If the fingerprint differs, compare the individual placements before accepting a new value. It keeps only the keys, dimensions and tier-specific links used by Atlas. Keep the raw report outside the repository.

Before replacing [guides.json](../web/data/v0.4/guides.json), the importer compares the SHA-256 of the generated file with the reviewed result for 0.4.0.3. Swapping two items or two creature variants can leave every count unchanged. If the checksum differs, check the affected IDs and their tiers against the scene files. For a new game build, verify the changes and update the checks in the importer, [browser](../src/guide-data.ts) and tests together.

## Check terrain heights and holes

Use this when the 3D floor ends abruptly. The scene index records where each Unity terrain starts. The height grid and any holes in it live in separate assets.

```sh
uv run --python 3.12 tools/atlas_export.py --terrain-only --data "$game"
```

Omit `--data` for the default Steam installation on macOS. On Windows pass the game’s `*_Data` folder. The script writes `Desktop/Atlas-Terrain/Atlas-terrain.zip`. Use `--out` to choose a different folder outside the installation. Keep the archive private.

In `index.json`, look up the transform in the matching scene index and follow its `grid` reference. Each grid stores its resolution, XYZ scale, signed little-endian 16-bit heights and the original hole mask bytes. Terrain components that use the same grid share one copy. The archive excludes textures, save data and game libraries. Compare the measured heights and holes with the [3D ground](../docs/DATA.md#distant-3d-scenery) before extending a path. The site does not load these private files.

## Selective map and icon export

Run this independent script against the audited 0.4.0.3 Mono installation. It defaults to the Steam copy of `sid.app` on macOS. Use `--data "$game"` to select another installation. It reads local files and never sends the output anywhere. Keep it outside the repository. Check redistribution rights before sharing game artwork.

```sh
pack="$HOME/Desktop/Atlas-Map-0402"
uv run --python 3.12 tools/atlas_export.py --data "$game" --out "$pack"
uv run --python 3.12 tools/atlas_export.py --verify "$pack"
uv run --python 3.12 tests/atlas_export_checks.py
```

The default writes to `~/Desktop/Atlas-Map`. Use `--containers-only` for container geometry and all linked icons in `~/Desktop/Atlas-Containers`, or `--icons-only` for icons in `~/Desktop/Atlas-Icons`. Set `--size 512`, `1024` (default) or `2048` for the maximum surface texture edge. Icons are cropped from sprites and capped at 512 pixels. Changing settings, build or script requires a new destination via `--out`.

Repeat the same command to resume. Leave `.state` in place. Successful stages with matching inputs and SHA-256 hashes are reused. Only ZIP files listed in `Atlas-report.json` belong to the current run. A complete report means all requested stages ran. Check each stage's counts, issues and samples for missing content. Issues produce a nonzero exit code. Verification checks file sizes, hashes and ZIP CRCs. Each ZIP is at most 24 MiB. Concatenate any member fragments ending in `.part0001`, `.part0002` and so on in order before decoding.

On tier I, the playable Astral Collider shares a parent with the menu scenery. The exporter follows the verified gameplay branches of `Room_StartMenu`. A new private world pack can supply the original models up close. The builder marks the room as present only if geometry from the altar, both wall groups and a floor survives filtering. The distant view still uses the survey. Earlier exports lack these models and must be regenerated from the game to obtain them.

### Archive contents

- `01-icons` contains PNGs and `icons/index.json.gz`. Links map a group, key and field to a Unity reference. Each reference identifies its source file and path ID. Items use Image when Icon is unset. Only selected fields on serialized items, characters, effects, notes, books and traps are scanned. Runtime-only links can be absent.
- `02-tier-N` contains a scene hierarchy for enabled renderers in levels 2–5. It filters helpers and decorative fill samples and keeps inactive variants under selected interactive objects. Each transform row contains the transform ID, parent ID, GameObject ID, name, active flag, quaternion xyzw, translation xyz and scale xyz. Each renderer row contains the transform ID, mesh key, material keys, batch basis transform (zero for world space), first submesh, count (zero for all), inactive flag, skinned flag and enclosing BoxAction transform ID or zero. The box count can include objects outside the map's curated marker list. Check `unlinked_boxes` before assuming coverage. World coordinates map to x minus origin x, origin z minus z, and height y.
- `03-materials` records selected surface slots, UV scales and offsets, colors and scalar parameters. It excludes shaders and baked lighting.
- `04-box-meshes` and `05-box-textures` contain container dependencies, including shared assets. `04-meshes` and `05-textures` supply the remaining map dependencies. Merge each kind's `box-index.json.gz` and `index.json.gz` by reference. The content hash selects the NPZ or PNG. Mesh arrays contain Unity coordinates, indices and ranges of original submesh ID, first index and index count. Optional streams include normals, tangents, UVs and colors. Skinned meshes retain static geometry only.

This is an intermediate format. No game code, full asset files, saves or animations are packaged.

### Build a private copy with embedded models

[Stage a private copy](#stage-a-private-copy) and use the full selective export. The builder checks ZIP sizes, SHA-256 and CRC, joins split members, verifies selected asset digests and matches every container transform against the map.

```sh
uv run --python 3.12 tools/build_art.py "$pack" "$release/web/data/v0.4"
python3 - "$release/web" <<'END'
from pathlib import Path
import sys
from tools.private_cache import refresh_worker
refresh_worker(Path(sys.argv[1]))
END
python3 "$release/start.py"
```

The output supplements the existing rooms with original containers, shared cabinet parts, albedo maps and selected normal and gloss maps. It uses only the selected submeshes from static batches. The layered Living 021ATL surfaces use the matching baked 021ATL atlas. Materials without an exported base texture use map shading. The unchanged room geometry, dynamic actors and runtime effects are outside this build step. The optional art manifest only maps unambiguous item, buff and creature keys to sprites. The checked-in manifest includes game sprites. Keep exports private unless redistribution is authorized. Use separate release directories for different packs. The worker checks the updated icon index during installation. If you replace only model binaries and keep the same index, clear the site cache or use a different port to avoid reusing old models.

### Build a private Live environment pack

Start with a [fresh private copy](#stage-a-private-copy), the full verified [map and icon export](#selective-map-and-icon-export), [four scene indices](#export-files) and the matching 0.4 `Managed` directory. Keep the archive and staging tree private.

```sh
uv run --python 3.12 tools/build_art.py "$pack" "$release/web/data/v0.4"
uv run --python 3.12 tools/build_world.py "$pack" "$release"
uv run --python 3.12 tools/build_contacts.py "$pack" "$export_dir" "$release/World" --terrain web/data/v0.4
node tests/verify-world.ts "$release"
python3 "$release/tools/package_live.py" --managed "$managed" --world "$release/World"
```

`build_contacts.py` matches loose equipment to vertex ranges in the generated world. It checks for support from neighbouring objects, the world and [the matching terrain](#rebuild-distant-3d-scenery). It writes only `contacts` in `World/index.json`. Run it after each world or terrain rebuild and before packaging. Run `uv run --python 3.12 tests/contact_geometry.py` to check stacked items, ambiguous matches and edge contact without the game. The final ZIP is in `$release/dist/`.

The geometry builder selects active static renderers, omitting skinned meshes, duplicate cabinet parts, helpers and effects. The rig filter also excludes rigid descendants of `GhostStatic_Sith`, `Player` and `InventoryPlayer`. Those attachments can float when their owners are absent. Do not filter by item names or height. Check the 13 affected cells in the checked-in world with `npm test -- tests/world.test.ts` when updating the scene export or its material IDs. The builder bakes positions and UVs into 16 m tiles and generates lower detail indices for distant surfaces. Full indices remain available for picking and section cuts. The texture pack uses base maps up to 1024 px and normal/gloss maps up to 512 px. Unsupported custom tile materials use map shading. The packager verifies each referenced scenery blob and skips unused ones. To verify an unpacked archive run `shasum -a 256 -c SHA256.txt` at its root.

## Rebuild distant 3D scenery

Use the [height export](#check-terrain-heights-and-holes), the four matching scene indices in `$export_dir` and the original world tiles. Rebuild the terrain before placing loose items. The builder reads unadjusted vertices, so repeating the build cannot apply a correction twice. From the repository root, run

```sh
terrain="$HOME/Desktop/Atlas-Terrain/Atlas-terrain.zip"
uv run --python 3.12 tools/build_terrain.py --terrain "$terrain" --exports "$export_dir"
uv run --python 3.12 tools/build_walk.py
uv run --python 3.12 tools/build_contacts.py "$pack" "$export_dir" web/data/v0.4/world --terrain web/data/v0.4
uv run --python 3.12 tools/build_overview.py
mise run build
npm test -- tests/overview.test.ts tests/spectator.test.ts tests/terrain.test.ts
uv run --locked python tests/terrain_views.py
DISTANT_TIERS=1234 uv run --locked python tests/distant.py
```

The terrain, Walk and overview builders accept tier numbers to update a subset. The terrain files contain just the visible patches used by the viewer.

Run `tools/build_walk.py` **after** the matching survey and measured terrain are both built. It fits only the Walk floor inside convex, unclipped navigation faces. It tries alternate diagonals first, then at most one interior rock sample when necessary, keeping original edges, heights, and visible terrain unchanged. Authored deck/rock seams retain precedence. The fit uses measured rock, never projected path backing, and skips ambiguous, sparsely supported, or marginal fits. Staggered screening and dense validation grids enforce at least 5 cm and 30% mean improvement without increasing the largest error, any sample worsening by more than 11 cm, or more than 5% of samples worsening by over 5 cm. The 11 cm is a conservative heuristic borrowed from the visual-path recess, not a runtime Walk invariant. An affine overlap check also rejects any newly more than 11 cm submerged floor in the matching rock layer. These are export admission margins, not guarantees of real-game alignment. If no remesh meets them, keep the stock fan until better terrain or a boundary correction is available. To check the committed output without Unity exports or writing files, run `uv run --python 3.12 --script tools/build_walk.py --check`. Run `uv run --python 3.12 tests/world_contacts.py` after rebuilding contacts. The overview builder needs a C++ compiler if uv has to build meshoptimizer from source. It checks tile hashes and writes one compressed ATX1 file per tier. Keep each overview file under 3.5 MB and 400,000 triangles. See [geometry and lighting](../docs/DATA.md#distant-3d-scenery) for simplification limits.

## Hidden navigation platforms

Run this after rebuilding the survey from the same four indices as the geometry. Start with the original geometry and survey files in a separate directory. The filter checks the build before reading scene transforms.

```sh
original="/path/to/original-geometry-and-surveys"
filtered="$(mktemp -d)"
uv run --python 3.12 tools/filter_platforms.py "$export_dir" --source "$original" --output "$filtered"
```

Review the four `geometry-N.json` files before copying them into `web/data/v0.4/`. Rebuild the drawing surfaces from the new mask before comparing them.

```sh
uv run --python 3.12 tools/build_foundations.py
uv run --python 3.12 tools/build_contours.py --atlas-export "$map_pack"
terrain="$HOME/Desktop/Atlas-Terrain/Atlas-terrain.zip"
uv run --python 3.12 tools/build_relief_ground.py --terrain "$terrain" --exports "$export_dir"
uv run --python 3.12 tools/build_terrain.py --terrain "$terrain" --exports "$export_dir"
uv run --python 3.12 tools/build_walk.py
mise run build
npm test -- tests/platforms.test.ts tests/foundations.test.ts tests/terrain.test.ts
```

Repeating the filter with the same indices is safe. A changed classification requires the original geometry.

The lower-floor filter looks for active downward navigation cubes and creature call helpers entirely below −1.6 m. The entire footprint must fit within 1 cm of the transformed supports and each vertex within 20 cm of their top planes. The filter preserves row IDs for slopes and clipped faces. It removes matches from the player mask, records the IDs in `serviceFaces` for the raw plan, and trims the lower plan and outlines while protecting overlapping rooms. Height alone never selects a polygon.

The upper-floor filter removes three isolated surfaces used by spiders on tiers II–IV. It checks their bounds, polygon counts and the areas of the disconnected rings. A mismatch stops the build. Check the scene for actual entrances, walkable surfaces and arrival points before updating those bounds.
