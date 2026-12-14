# When does a chest get its contents?

For an ordinary box in Spark in the Dark 0.4, the game can already have real item instances in a closed box **after the current tier finishes loading**. Live can read those instances without opening the box. A new run does not give Atlas a list of the contents of future tiers. Opening a particular box can also run an event.

This is a static analysis of the macOS Mono assembly and four matching scene indices. It covers the path to the game’s inventory dialog. It does not establish what any individual player will find. A controlled in-game comparison is still needed.

## What the map can know

- **World item** means an observed item instance in the active scene. Interactions may still depend on the character or a quest.
- **Contents** are the entries observed in a container at the time of the sample. Equal names can refer to separate instances. A count of item objects does not measure remaining uses or quality.
- **Empty** requires a readable, empty list after loading. Missing components, unresolved references, missing snapshots and transitions give no reliable count.
- **Open** describes the box's physical state. The game can open an empty box automatically. It is unsafe to infer that the player has visited or looted it.
- **Possible location** comes from an exported scene. It says nothing about the contents of the current run.

## Evidence from the game

The audited SHA-256 of `Managed/Assembly-CSharp.dll` is `61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad`. Check with `shasum -a 256 Managed/Assembly-CSharp.dll` from the game's Data directory. All four `report.json` files identify this assembly. The decimal offsets below are relative to the start of each method body, including the header. Subtract 12 for the standard fat headers here when comparing to instruction offsets in a CIL viewer.

### New run and tier transition

1. `LevelManager.OnLevelFinishedLoading` checks `Game.LoadingType` at 144. Loading an existing save takes the branch at 152. A fresh tier calls `LevelGeneration` at 159. `LoadNextLevel` sets the next-level mode and clears the object registry. The first tier also initializes the hero when required.
2. `LevelManager.LevelGeneration` copies the application version into `GeneratorVersion` at 676–681 and calls `Generator.Generate` at 691. That version identifies the build. `Game..cctor` constructs `Game.Random` with a parameterless constructor. I found no reproducible per-container seed in the examined save and placement paths.
3. `Generator.Generate` normalizes lists, then randomly disables interaction for roughly half the initially empty secret containers and removes them from the candidate pool (338–494). It reparents existing scene items, calls `InstantiateItemsInContainers` at 864 and collects saveable objects at 874. A scene can supply entries even when extra random filling is disabled.
4. The predicate `<Generate>b__36_1` excludes containers with `DontGenerateItemsHere` from ordinary generation. `PutItemsIntoContainers` at 1391 uses `GetCandidateContainers`, including size and category rules. `PlaceItems` samples `Game.Random.Next` at 62 and adds a prefab to the selected list at 124. Notes, coins, special items and other changes have additional paths.
5. `InstantiateItemsInContainers` runs again at 1432. Where an entry has no scene name it calls `SaveGameManager.CreateNewSaveableObject` at 185, replaces the reference and removes failed creations. `Generator.Generate` deactivates the stored objects at 1691. It can deactivate an empty container marked `DestroyIfEmpty` or call `Container.CheckInteraction`. Filtering the children by active status would hide real loot.

### Opening and taking items

`BoxAction.Activate` gets the same object's `Container`, marks the interaction as known and checks its state. A locked box routes to `Lock.Activate`. First opening can invoke `EventTrigger.Activate` at 93, changes the state at 100 and updates the visual filling. The dialog can follow an animation. `ChestFilling.Show` toggles illustrative props. Its visible props are insufficient to identify items.

`Container.ShowContent` routes to quick loot or the dialog. `ContainerDialog.ShowDialog` reads `Container.Prefabs` at 315, projects them to hand items and adds them to the dialog at 400. The ordinary path contains no call to the tier generator. For some bodies the dialog also adds usable `Clothes.Armor` separately, so the prefab list alone may undercount a corpse's inventory.

`Container.QuickLoot` calls `Inventory.AddItem` and removes transferred entries. `ContainerDialog.AddItem` and `RemoveItem` call `RecalculateContainer`, which clears the old list and adds the remaining items back. `Inventory.DropItem` removes the item from inventory. `WasOwnedByHero` records prior ownership and cannot identify what is still being carried.

### Saving and reloading

`Container.GetSaveData` records the known and activated flags, `ContainerSaveData.ItemsId`, active and storage state and applicable lock information. `GetItemsIdList` obtains `SaveableObject.GetUniqueID()` for the referenced objects. The IDs link the container to the saved items.

`SaveGameSystem.LoadGame` restores static objects and registers dynamic instances before setting `IsLoaded` at 849. `Container.ApplyState` restores ordinary box state and starts `WaitBeforeActions`. Its iterator `<WaitBeforeActions>d__39.MoveNext` waits for load completion, clears the list, resolves each saved ID through `SaveGameManager.GetSaveableObject`, reparents found instances and checks interaction. A scan during restoration can be incomplete. Creature and dead-creature components take separate paths.

## Coverage by family

The four scene indices contain **3,263** objects with a `Container` component. Only **755** also have `BoxAction` (149, 217, 178 and 211 by tier). The other 2,508 include bodies, bags, living creatures and traps. Counting every container component as an accessible chest would be misleading.

The map has **745** group 7 entries (139, 217, 178 and 211). Ten additional tier I box components have no matching map entry. All 745 mapped entries have `BoxAction`, `Container`, `ObjectInteraction` and `SaveableObject` on the same GameObject. Of these, 672 are marked active without a placement flag. Those are scene observations, not guaranteed spawns.

All of these families share the ordinary list and opening path. The counts below give mapped entries followed by entries marked active without a placement flag.

- Chests, including broken variants — 236 / 230.
- Freestanding and wall safes — 31 / 27.
- Cabinet sections, drawers and technical cupboards — 376 / 334.
- Shelves — 21 / 9.
- Jewelry boxes — 54 / 49.
- Mounted compartments — 14 / 14.
- Treasure chests — 13 / 9. Tier II point 324458 also carries an event and a character-dependent selection component. Its selection routine can reduce an existing list. The exported component list alone does not establish when that routine runs. Treat any reading as provisional.

An individual container can have authored contents, generated contents, both, or neither. The original four exports include the component names but **zero serialized Container records** in `links.bin`. They cannot distinguish those cases per object. To inspect authored references, run the [updated exporter](../tools/README.md) in a fresh output directory. No geometry pass is needed.

```sh
uv run --python 3.12 tools/sid_export.py --lite --data "/path/to/sid.app"
```

To reproduce the scene and map counts, run from the repository root with the four private indices. The final column counts serialized records for the container components.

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

The [optional extractor](../tools/README.md#scene-items) reads the original scene files and item references. The new four indices cover 3,263 Container records and all 745 mapped boxes. The [importer](../tools/import_prefills.py) checks component ownership and list length against the typed export. For this assembly the count starts at byte 36, followed at byte 40 by pairs of a 32-bit file index and a 64-bit path ID. Matches are scoped to one scene.

| Tier | Mapped boxes | Nonempty lists | Fully named | Named entries | Unidentified entries |
| --- | ---: | ---: | ---: | ---: | ---: |
| I | 139 | 30 | 24 | 41 | 17 |
| II | 217 | 28 | 20 | 34 | 31 |
| III | 178 | 18 | 12 | 13 | 11 |
| IV | 211 | 0 | 0 | 0 | 0 |
| Total | 745 | 76 | 56 | 88 | 59 |

The 56 complete lists supply 85 names. Identical references within the same tier add two bottles at 185207 and one flask at 245198. Each remaining unresolved slot is stored as `null` and shown as **Unidentified item**. Counts describe references before generation. In particular, tier II point 324458 has nine references before its selection event. Generation and subsequent events can still add or remove entries. A Live inventory takes precedence in a matched card. The join requires a unique scene box within two rounded centimetres on each axis and one observed inventory for that box. Ambiguous observations keep their own markers.

## Safe observation and remaining checks

[Live](../companion/Loot.cs) samples the current scene's registered objects on Unity's main thread only while the local client requests loot. It reads `Container.Prefabs` and `HandItem.ItemName` directly, keeps inactive contained items and removes carried objects from the loose-item list. It checks usable armor separately on dead characters. A valid list can still contain skill-gated entries. Objects absent from the registry are outside this observation method.

A pass can span multiple frames. The client receives a completed snapshot, but a transfer during a pass can take another scan to settle. The short initial delay allows deferred save restoration to run. It cannot prove that an unusually slow load has finished. Runtime instance IDs belong to a loaded scene and differ from exported transform IDs. A unique position match can link a live reading to the static model. Ambiguous readings stay separate.

Avoid calling `Container.IsItemsAvailable` during inspection. It initializes a missing list and removes invalid entries. `CheckInteraction` can change state, hide a prop or destroy an empty dynamic object. `HandItem.GetLocalizedName` writes a cache. Never activate an interaction, run a generator or advance the random stream to populate the map.

### Controlled check in the game

1. Use a test run. Let the tier and Live finish loading. Find an unopened, nonempty ordinary chest by position. Tier I point 181008 is a candidate if present. Record the tier, coordinates, open state and item names with counts. Verify the reading stays stable through a second scan.
2. Save normally if the game permits it. Reopen the same run and check that the item counts agree before interaction. Match by location and scene, since runtime IDs can change.
3. Open the chest without taking anything. Compare the game dialog to the pre-open reading. For automatic pickups compare inventory changes instead. Take one item, wait for a new scan and compare again. Drop the item on the floor and check whether it appears once.
4. Save and reload again. Check that the taken item stays out of the chest. Change heroes and tiers and check for stale entries. Repeat for a locked box, an empty storage compartment and the tier II exception.

If a mismatch needs investigation, start with redacted before/after observations. The exact game path from `SaveGameSystem.GetSaveFolderPath` is `Application.persistentDataPath/saves`. `GetNewFileName` uses the lowercase class and first free numeric suffix, for example `blacksmith_0.save`. On macOS check `~/Library/Application Support/Stellar Fish/Spark in the Dark/saves/` first. The actual root depends on Unity's resolved path on that machine. Copy only the matching slot after a completed save, once before interaction and once after taking an item. Keep copies outside the game and cloud-sync folders. Save files contain private character data and are encrypted by the game. Live reads the loaded state without requiring those files.
