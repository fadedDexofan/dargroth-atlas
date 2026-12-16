# When does a chest get its contents?

**An ordinary chest can already contain items when its tier finishes loading.** Live can read a closed chest on the loaded tier. It cannot predict what you’ll find on later tiers. Opening a chest may also trigger an event that changes its contents.

For instructions, see [Find containers by contents](GUIDE.md#find-containers-by-contents). For the counts behind the map, see [Scene lists](#scene-lists). The findings below come from the macOS Mono assembly and level files. The [in-game check](#controlled-check-in-the-game) is still pending.

## Reading a container card

| Label or state | What it tells you |
| --- | --- |
| Scene items | The level file lists these items before the game generates loot. |
| Possible loot | Chest 324474 has a character-dependent selection. The list shows all candidates. |
| Live contents | The mod saw these entries during its last scan. A count measures item instances, regardless of quality or remaining uses. |
| Empty | The mod read the list and found zero entries. |
| Contents unknown | No reliable list was available. The game may still be loading or a reference may be missing. |
| Open | The lid is open. The game can open an empty box automatically, even if you’ve never visited it. |
| Ground item | The mod saw a loose item on this tier. A quest or character requirement may still prevent pickup. |

## Evidence from the game

The method offsets below refer to the original 0.4 assembly. The current map uses the 0.4.0.3 scene indices. From the game’s Data directory, run `shasum -a 256 Managed/Assembly-CSharp.dll` and compare the result with `report.json` in each tier export.

| Build | SHA-256 of `Managed/Assembly-CSharp.dll` |
| --- | --- |
| Original 0.4 analysis | `61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad` |
| 0.4.0.2 | `892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159` |
| 0.4.0.3 | `bdfac814feac097eeac4f4f9db7c6bf59dffe09c6b571b35ea0bb96a98a90907` |

Offsets are decimal bytes from the start of each method body, including the header. For the standard 12-byte headers used here, subtract 12 to find the instruction in a CIL viewer.

### New run and tier transition

1. `LevelManager.OnLevelFinishedLoading` checks `Game.LoadingType` at 144. Loading an existing save takes the branch at 152. A fresh tier calls `LevelGeneration` at 159. `LoadNextLevel` sets the next-level mode and clears the object registry. The first tier also initializes the hero when required.
2. `LevelManager.LevelGeneration` copies the application version into `GeneratorVersion` at 676–681 and calls `Generator.Generate` at 691. That version identifies the build. `Game..cctor` constructs `Game.Random` with a parameterless constructor. The save and placement code examined here revealed no reproducible seed for an individual chest.
3. `Generator.Generate` normalizes lists, then randomly disables interaction for roughly half the initially empty secret containers and removes them from the candidate pool (338–494). It reparents existing scene items, calls `InstantiateItemsInContainers` at 864 and collects saveable objects at 874. A scene can supply entries even when extra random filling is disabled.
4. The predicate `<Generate>b__36_1` excludes containers with `DontGenerateItemsHere` from ordinary generation. `PutItemsIntoContainers` at 1391 uses `GetCandidateContainers`, including size and category rules. `PlaceItems` samples `Game.Random.Next` at 62 and adds a prefab to the selected list at 124. Notes, coins, special items and other changes have additional paths.
5. `InstantiateItemsInContainers` runs again at 1432. Where an entry has no scene name it calls `SaveGameManager.CreateNewSaveableObject` at 185, replaces the reference and removes failed creations. `Generator.Generate` deactivates the stored objects at 1691. It can deactivate an empty container marked `DestroyIfEmpty` or call `Container.CheckInteraction`. Filtering the children by active status would hide real loot.

### Opening and taking items

`BoxAction.Activate` gets the same object's `Container`, marks the interaction as known and checks its state. A locked box routes to `Lock.Activate`. On first opening, the game may call `EventTrigger.Activate` at 93. It then changes the state at 100 and updates the visual filling. The dialog can follow an animation. `ChestFilling.Show` toggles illustrative props. You cannot identify the actual items by looking at these props.

`Container.ShowContent` routes to quick loot or the dialog. `ContainerDialog.ShowDialog` reads `Container.Prefabs` at 315, projects them to hand items and adds them to the dialog at 400. The ordinary path contains no call to the tier generator. For some bodies the dialog also adds usable `Clothes.Armor` separately, so the prefab list alone may undercount a corpse's inventory.

`Container.QuickLoot` calls `Inventory.AddItem` and removes transferred entries. `ContainerDialog.AddItem` and `RemoveItem` call `RecalculateContainer`, which clears the old list and adds the remaining items back. `Inventory.DropItem` removes the item from inventory. `WasOwnedByHero` records prior ownership and cannot identify what is still being carried.

### Saving and reloading

`Container.GetSaveData` records the known and activated flags, `ContainerSaveData.ItemsId`, active and storage state and applicable lock information. `GetItemsIdList` obtains `SaveableObject.GetUniqueID()` for the referenced objects. The IDs link the container to the saved items.

`SaveGameSystem.LoadGame` restores static objects and registers dynamic instances before setting `IsLoaded` at 849. `Container.ApplyState` restores ordinary box state and starts `WaitBeforeActions`. Its iterator `<WaitBeforeActions>d__39.MoveNext` waits for load completion, clears the list, resolves each saved ID through `SaveGameManager.GetSaveableObject`, reparents found instances and checks interaction. A scan during restoration can be incomplete. Creature and dead-creature components take separate paths.

## Pouches

Search for **Pouch** or `BagOfCoins` in **Guide → Items → All items**. The map marks 17 possible pouches on tier I and one on tier II. An empty pouch can disappear. Select a marker to see its contents if Live has inspected it. To look for loose coins or the starting lists that include coins, search for `item_coin` instead.

The [interaction export](../tools/build_interactions.py) matches the container name, enabled interaction and transform. Tier I uses IDs 256252–256268. Tier II uses 337517. All 18 match models already in the 3D environment. At three bodies on tier I (256252, 256254 and 256257), the scene data cannot confirm the exact supporting surface. Atlas keeps the original coordinates. The list for 256252 contains an unresolved reference and is excluded from the verified starting lists.

## Coverage by family

The four scenes contain **3,263** objects with a `Container` component. Bodies, bags, creatures and traps account for some of these. **755** also have `BoxAction` (149, 217, 178 and 211 by tier). Ten tier I boxes belong to the start menu, leaving **745** boxes on the map.

Group 7 includes 745 boxes and 18 [pouches](#pouches). The table counts boxes only. All 745 boxes have `BoxAction`, `Container`, `ObjectInteraction` and `SaveableObject` on the same GameObject. They share the ordinary list and opening path. Even a box marked active in the scene can disappear when the game generates a run.

| Type | Mapped | Active without a placement flag |
| --- | ---: | ---: |
| Chests, including broken variants | 236 | 230 |
| Freestanding and wall safes | 31 | 27 |
| Cabinet sections, drawers and technical cupboards | 376 | 334 |
| Shelves | 21 | 9 |
| Jewelry boxes | 54 | 49 |
| Mounted compartments | 14 | 14 |
| Treasure chests | 13 | 9 |
| **Total** | **745** | **672** |

Tier II treasure chest `324474` has an event and a character-dependent selection component. Its selection routine can shorten the list. The component data does not tell us when it runs.

### Reproduce the counts

A box can start with items from the level file, receive generated loot, have both or stay empty. Early exports recorded component names but omitted the `Container` records from `links.bin`. If you have those exports, run the [current exporter](../tools/README.md#scene-items) in a fresh directory. You can skip geometry.

```sh
uv run --python 3.12 tools/sid_export.py --lite --data "/path/to/sid.app"
```

Set `export_dir` to the folder with the four tier ZIPs and `prefills.json`. Run `python3 tests/data_coverage.py --exports "$export_dir"` from the repository root to check the map, menu exclusions and starting lists. To inspect the component counts independently, use the script below. It prints the tier, containers, boxes, mapped boxes, active boxes without a placement flag and serialized container records.

```sh
python3 - "$export_dir" <<'PY'
import json
import struct
import sys
from pathlib import Path
from zipfile import ZipFile

tiers = json.loads(Path("web/data/v0.4/places.json").read_text())["poi"]
for tier, rows in enumerate(tiers, 1):
    points = {r[9] for r in rows if r[0] == 7}
    eligible = sum(r[0] == 7 and not r[5] and bool(r[6]) for r in rows)
    boxes, containers = set(), set()
    with ZipFile(Path(sys.argv[1]) / f"tier-{tier}-index.zip") as archive:
        with archive.open(f"scene-{tier + 1}.jsonl") as scene:
            next(scene)
            for tid, *_, components in map(json.loads, scene):
                ids = {name: key for key, name in components}
                if "Container" in ids:
                    containers.add(ids["Container"])
                if "BoxAction" in ids and "Container" in ids:
                    boxes.add(tid)
                if tid in points:
                    assert {"BoxAction", "Container", "ObjectInteraction", "SaveableObject"} <= ids.keys()
        with archive.open("links.bin") as stream:
            records = 0
            while header := stream.read(12):
                key, size = struct.unpack("<qI", header)
                records += key in containers
                stream.read(size)
    assert points <= boxes
    print(tier, len(containers), len(boxes), len(points), eligible, records)
PY
```

## Scene lists

The [optional extractor](../tools/README.md#scene-items) reads the original scene files and item references. The four 0.4.0.2 indices cover all 3,263 `Container` records, including every mapped box. The [importer](../tools/import_prefills.py) checks component ownership and list length against the typed export. For this assembly the count starts at byte 36, followed at byte 40 by pairs of a 32-bit file index and a 64-bit path ID. Matches are scoped to one scene.

| Tier | Mapped boxes | Nonempty lists | Named slots | Slots checked in the targeted export |
| --- | ---: | ---: | ---: | ---: |
| I | 139 | 30 | 58 | 17 |
| II | 217 | 28 | 65 | 31 |
| III | 178 | 18 | 24 | 11 |
| IV | 211 | 0 | 0 | 0 |
| Total | 745 | 76 | 147 | 59 |

All 76 nonempty lists now have a name for each slot. The other 669 boxes may receive items during play. Counts include repeated items and the nine candidates in chest 324474. They describe the level files before the game selects or generates loot.

The [targeted export](../tools/README.md#verify-external-item-references) for 0.4.0.2 identifies 59 slots in 20 boxes, including 44 coins in 16 boxes. Those slots point to 15 distinct external objects. The exporter resolves each file index in its own scene and reads the item key from the referenced component. A file index and path ID alone cannot establish a match across tiers.

The report contains 15 distinct item keys. The game's 14 language packs provide names for all 15. Three already appeared in the search index and matched in every language. You can search for any of the 27 items in the scene lists by its key or by its name in any of those languages.

The [full export](../tools/README.md#scene-items) from 0.4.0.2 confirmed the other 88 slots as well. The importer checked every reference against the four scene indices. The rebuilt catalog matched the published item keys, quantities and slot order in all 76 lists. This includes two bottles at 185207 and a flask at 245198 that previously relied on matching references within a tier.

A Live inventory takes precedence in a matched card. Atlas rounds positions to centimetres. Exactly one scene box must be within 2 cm on each axis, and only one observed inventory may match it. Ambiguous observations keep their own markers.

## How Live reads a scene

[Live](../companion/Loot.cs) samples the current scene's registered objects on Unity's main thread only while the local client requests loot. It reads `Container.Prefabs` and `HandItem.ItemName` directly, keeps inactive contained items and removes carried objects from the loose-item list. It checks usable armor separately on dead characters. A valid list can still contain skill-gated entries. Objects absent from the registry are outside this observation method.

A pass can span multiple frames. The client receives a completed snapshot, but a transfer during a pass can take another scan to settle. The short initial delay allows deferred save restoration to run. It cannot prove that an unusually slow load has finished. Runtime instance IDs belong to a loaded scene and differ from exported transform IDs. A unique position match can link a live reading to the static model. Ambiguous readings stay separate.

Avoid calling `Container.IsItemsAvailable` during inspection. It initializes a missing list and removes invalid entries. `CheckInteraction` can change state, hide a prop or destroy an empty dynamic object. `HandItem.GetLocalizedName` writes a cache. Never activate an interaction, run a generator or advance the random stream to populate the map.

### Controlled check in the game

1. Use a test run. Let the tier and Live finish loading. Find an unopened, nonempty ordinary chest by position. Tier I point 181008 is a candidate if present. Record the tier, coordinates, open state and item names with counts. Verify the reading stays stable through a second scan.
2. Save normally if the game permits it. Reopen the same run and check that the item counts agree before interaction. Match by location and scene, since runtime IDs can change.
3. Open the chest without taking anything. Compare the game dialog to the pre-open reading. For automatic pickups compare inventory changes instead. Take one item, wait for a new scan and compare again. Drop the item on the floor and check whether it appears once.
4. Save and reload again. Check that the taken item stays out of the chest. Change heroes and tiers and check for stale entries. Repeat for a locked box, an empty storage compartment and the tier II exception.

If a mismatch needs investigation, start with redacted before/after observations. The exact game path from `SaveGameSystem.GetSaveFolderPath` is `Application.persistentDataPath/saves`. `GetNewFileName` uses the lowercase class and first free numeric suffix, for example `blacksmith_0.save`. On macOS check `~/Library/Application Support/Stellar Fish/Spark in the Dark/saves/` first. The actual root depends on Unity's resolved path on that machine. Copy only the matching slot after a completed save, once before interaction and once after taking an item. Keep copies outside the game and cloud-sync folders. Save files contain private character data and are encrypted by the game. Live reads the loaded state without requiring those files.
