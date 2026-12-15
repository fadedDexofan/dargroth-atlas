# What the map data covers

Use this page to check a marker against the level files. For item names and quantities, see [container contents](LOOT.md). For export commands, see [the tools guide](../tools/README.md).

## Game build

The four Spark in the Dark 0.4.0.2 scene indices were compared with the previous export. The new Mono assembly has SHA-256 `892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159`. All 38,306 navigation polygons matched. Container references also matched. A [full export of the scene lists](LOOT.md#scene-lists) from this build confirmed all 147 item slots. Detailed meshes and textures still need comparison with a fresh export.

## Scene and route coverage

Run `python tests/data_coverage.py` with Node.js 22 to check these counts against the published catalog, model packs and route logic. To compare the map with the four matching private scene indices and typed lists, run `python tests/data_coverage.py --exports /path/to/export`. See [how to export the lists](../tools/README.md#scene-items).

| Record | I | II | III | IV | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pickup positions | 203 | 165 | 218 | 165 | 751 |
| Mapped boxes with model IDs | 139 | 217 | 178 | 211 | 745 |
| Active boxes without a placement flag | 120 | 188 | 175 | 189 | 672 |
| Mounted compartments in that group | 10 | 0 | 4 | 0 | 14 |
| Nonempty scene lists | 30 | 28 | 18 | 0 | 76 |
| Fully identified lists | 30 | 28 | 18 | 0 | 76 |
| Hidden doors | 10 | 8 | 7 | 14 | 39 |
| Doors with a reciprocal link | 6 | 0 | 2 | 2 | 10 |
| Spawn points | 10 | 12 | 12 | 14 | 48 |
| Creature placements | 190 | 249 | 232 | 268 | 939 |
| Call zones | 63 | 68 | 55 | 45 | 231 |
| Route steps | 14 | 9 | 8 | 16 | 47 |
| Steps with a Live signal | 6 | 4 | 3 | 2 | 15 |

Pickup positions count raw scene records. Atlas shows 742 static item markers (202, 162, 216 and 162 by tier). The other nine items are [tap handles](#rest-water-and-hazards) that can move when the game starts.

The four indices contain 3,263 `Container` components and 755 box actions. The ten extra box actions, one extra hidden door and seven extra call zones on tier I belong to the start menu. The 3D packs include game models for all 745 mapped boxes. The default view selects 672 of them before spoiler filters. The fallback geometry supplies bodies or panels for 658 and keeps existing housings for the 14 mounted compartments. A cabinet can contain several points.

The private check compares 4,913 catalog rows with their scene components, active state and coordinates. It also checks 334 light positions and 47 route locations. At eight tier II and III points, one coordinate differs by more than 5.01 mm from the transformed scene origin. The largest difference is 5.061 mm. All differences are at most 5 mm after rounding both positions to millimetres. These checks cover transform origins. A player's interaction target can be elsewhere on the same object.

## Rest, water and hazards

| Record | I | II | III | IV | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Beds with doors to close | 9 | 11 | 8 | 8 | 36 |
| Door links | 9 | 12 | 9 | 8 | 38 |
| Beds where rest always carries a risk | 6 | 12 | 6 | 3 | 27 |
| Beds with room outlines, both types | 14 | 14 | 10 | 7 | 45 |
| Water taps | 1 | 3 | 2 | 3 | 9 |
| Curse locations on the map | 0 | 26 | 37 | 1 | 64 |
| Verified secret floor tiles | 12 | 7 | 2 | 7 | 28 |

**Rest.** In 0.4.0.2, `SleepingPlace.Activate` checks the doors assigned to each bed. Beds **273263** (II) and **275860** (III) each require two closed doors. An empty list means risky rest. Inactive bed **299451** (I) is excluded. Nearby enemies, nightmares or a cooldown can still prevent rest. The separate `SafeLocationDetector` flag affects lamp behaviour. It does not decide whether rest is safe.

Room outlines come from enclosed plan walls or verified wooden floors. They cover 34 of the 36 beds with doors. Beds **208811** and **208816** (I) share a room and door **195999**. The cave beds **404681** (III) and **464221** (IV) have linked doors but lack complete floor outlines, so only their markers appear.

**Water.** Search by reservoir ID or handle ID. Each pair below comes from the reservoir’s `TapItem` reference. When the game initializes the tap, it can move the handle into a nearby container. The map links both IDs to the reservoir. Live can still show a handle observed in the game.

| Tier | Reservoir → handle |
| --- | --- |
| I | 247129 → 246273 |
| II | 285344 → 283760 · 325936 → 324797 · 392432 → 287591 |
| III | 331112 → 329714 · 361135 → 450334 |
| IV | 407670 → 530790 · 469229 → 311336 · 525925 → 523667 |

**Curses and secrets.** Of 68 active `CursedLocation` components, four belong to off-map transitions. Each cross marks a scene position. The files give no affected radius. Nine named hidden rooms contain 28 intact 4 × 4 m tiles at Y = 0. The overlay covers these tiles only. A hidden door can lead to a passage without a known room outline. See [how to rebuild the layers](../tools/README.md#rest-and-secret-room-outlines).

## Bestiary and item guide

[Bestiary checks](../tests/bestiary.test.ts) cover all 18 journal entries, eight shared game sprites and 939 possible placements. The NightVision values 0 to 4 are ordered ratings from low to exceptional. Zero means low. The journal lists base health and three immunity flags. These values say nothing about hostility, damage or the chance of an encounter.

In the 0.4.0.2 assembly, `DamageType` lists None, Low, Normal and Critical. It does not identify weapon categories or weaknesses. The creature class also has flags for stellar dust and trap immunity, but neither the journal nor the scene indexes give their values per variant. Atlas cannot infer vulnerability multipliers from those flags.

The [group index](../src/bestiary.ts) links 17 entries to 896 placements by controller. Three of those placements start disabled. Multiple variants share a group. Skeletons have no confirmed living placement. Rats (15) and prisoners (28) appear only in the location list. A missing link does not mean that a creature cannot appear.

Each of the 939 placements has a `CharacterBase` component. The scene indexes omit its `CharacterName` field. A controller can cover several variants and a container can belong to a dead creature. Use the [guide export](../tools/README.md#check-items-and-creature-variants) to check the journal key before narrowing a group to a variant.

The [item guide](../tests/item-guide.test.ts) covers all 283 keys in the Atlas dictionary. Several armor pieces share a key. The 348 cards cover 110 armor IDs, 55 entries with effects and 183 other items. Of those 348 cards, 280 have a matching game icon. Three blacksmith plans describe existing enhancements.

The [size and weight table](../src/item-guide.ts) covers 13 of the 183 other items. All 942 matching `HandItem` records in the 0.4.0.2 scenes agree within each key. The other 170 keys still need item definitions. Zero is a recorded weight. Atlas leaves unknown values blank and uses no weight unit.

| Items | Scene records | Size | Weight |
| --- | ---: | --- | ---: |
| Five kinds of keys | 17 | XS | 0 |
| Ancient books | 271 | S | 0 |
| Three kinds of notes | 24 | S | 0 |
| Three kinds of lamps | 13 | S | 0.6 |
| Bear traps | 617 | M | 0.5 |

The guide links 30 items to 125 locations. [Starting lists](LOOT.md#scene-lists) account for 92 links, including the conditional list in chest 324458. The other 33 are 18 loose notes, 13 bodies, a backpack and a creature. Eight of the 41 key and note locations already appear in the starting lists. On tier III a Cruel (332410) can carry text #303 away from its starting point. The nearby note marker 354765 would put it in the wrong place. Bear traps remain hazards on the map.

## Passages and geometry

Run `python tests/passages.py` to check the published marker pairs, route points and geometry. With `--exports /path/to/export`, the same script reads the four 0.4.0.2 scene indices. It compares all 38,306 navigation polygons vertex by vertex at centimetre precision, including height. It also checks the positions and active states of 218 scene markers and resolves 63 directed references. This check needs no game saves or item lists.

| Scene feature | Markers | What the files connect |
| --- | ---: | --- |
| Hidden doors | 39 | Five pairs. The other 29 have empty link arrays. |
| Ladders | 14 | Seven pairs, with one hatch reference per pair. |
| Rope anchors | 37 | Nine pairs with fixed destinations. Six pairs have a rope attached at the start. |
| Grates | 72 | Five pairs with fixed destinations. |
| Portals | 26 | Two pairs on tier IV. The other 22 destinations use separate transforms. |
| Tower portals | 21 | No assigned remote portal in these scenes. |
| Tier gates and lift | 4 | One `NextLevelAction` per tier. |
| Beacon and statues | 5 | All five positions match their walkthrough steps. |

In the Great Librarium, rope anchor **548531** at X 177.63, Z 100.28 connects to **303052**. The hotfix sets `AlwaysMountedRope` on the first anchor. The Beacon at X 151.63, Z 156.28 has the same ID (**494269**) in the route, light layer and marker catalog. The scene records cannot tell which areas are free of curses in a particular save.

On tier IV, the lift portals **396239** and **544412** point to each other. So do the museum portals **411214** and **544413**. Atlas links a portal to another marker only when `PortalWay.RemotePoint` names that marker’s transform. It never picks a portal by proximity.

The relief contains 1,537 stair tread outlines from the earlier geometry export. The script checks their count and polygon structure. Navigation polygons alone cannot confirm exact tread or wall positions.

The **2D hatching** follows the union of the navigation triangles in the selected height range. With all heights visible, one floor can cover a gap on another. The height filter uses each source polygon’s mean height. Hatching cannot predict the state of doors or moving platforms.

The **Great Bell** on tier I (**308259**, X 129.50, Z 242.50) hangs over a shaft. Its root sits at Y 0.05 m. The model rotates around the `Bell_Body` pivot at Y 3.29 m, where the cameras aim. Switch **352892** sits at Y 1.33 m. Drawing the supports and axle leaves the shaft open on the navigation mesh.

## Map checks in the game

- Compare the same rooms across runs. Check the 742 static item markers against actual pickups. The [placement filter](../tools/build_interiors.py) cannot predict each run.
- Check cabinet compartments, shelves and chests for heights, clearances and camera angles. A missing list gives no evidence that a box is empty. Tier IV has no authored list in this export.
- Compare overlapping stairways, door links and keys with the game. Five pairs of hidden doors have reciprocal references. The planner cannot determine whether a passage is open.
- Check call zones and possible creature positions across runs, including the effect of a blocked path. A creature placement does not establish a live spawn or hostility.

## Hidden geometry and pickup heights

The [plan filter](../tools/README.md#hidden-navigation-platforms) excludes 592 helper polygons. Of those, 132 also appeared in the relief and navigation masks. A lower floor can be reachable. Check a questionable surface against the game before excluding it.

The static scene omits hidden characters and their 95 attachments. Atlas lowers 207 pickup models that would otherwise float above the scenery. There are 74 on tier I, 37 on tier II and 96 on tier III. These include five pickups in nested groups on tier I. The [contact builder](../tools/build_contacts.py) checks for an omitted character in the same group before adjusting a model. It records 403 vertex ranges in 114 tiles.

On tier I the researcher's note moves down 35 mm, the bell ringer’s note 136 mm and a coin bag 74 mm. On tier II a flask moves down 95 mm and a backpack 31 mm. These changes affect only the 3D drawing. The [decoder check](../tests/verify-world.ts) verifies that the horizontal positions stay fixed across all 714 tiles. Run `uv run --python 3.12 tests/world_contacts.py` to verify that all 207 corrected models are within 2 mm of a surface in the published geometry.

Five other pickups share groups with scenery and hidden characters. Their transform IDs, parents and local transforms match in the original export and the 0.4.0.2 index. The table shows the smallest vertical gap to a surface in the full-detail Atlas tiles, rounded to the nearest millimetre. X and Z locate the original scene pivot in metres.

| Tier | Transform | Gap (mm) | X | Z |
| --- | --- | ---: | ---: | ---: |
| 1 | `216250` | 37 | 167.75 | 165.54 |
| 1 | `214183` | 563 | 152.56 | 220.59 |
| 2 | `265044` | 97 | 138.66 | 167.64 |
| 2 | `454801` | 45 | 144.90 | 78.43 |
| 2 | `271834` | 32 | 46.45 | 59.99 |

Run `uv run --python 3.12 tests/world_contacts.py WorldContacts.test_documented_gaps` to reproduce the measurements using only the repository. The test decodes nine vertex ranges matched to the exported meshes and excludes each pickup's own triangles when checking surfaces below it. It applies the published adjustments to neighbouring models.

Compare these positions with the game before changing any heights. Start with `214183`, which has the largest gap. For `216250`, use the coordinates because the pickup has no entry in the map's item layer. A character or prop omitted from Atlas may support the object in the game.

## Distant 3D scenery

The [overview builder](../tools/build_overview.py) reads each verified ATW1 room tile. It keeps the distant floor and stair triangles on a shared 2 cm grid. Across the four tiers, 296,029 distinct floor triangles remain after rounding and removing duplicates and collapsed faces. Cave surfaces use a 16 cm grid. The renderer blends these models into the detailed rooms over 17–22 m in Orbit. The distant view uses material colours and directional light. Walking and collision queries continue to use the detailed scene.

The full-tier overview omits the detached `TransitionWay` on each tier. The game builds those passages separately from the fixed map. Their centres are more than 46 m from the nearest navigation polygon vertex. [Scene checks](../tests/scenery.test.ts) verify the excluded triangles against the 0.4.0.2 data. The Deep Tower, its shaft and the detached playable rooms remain visible.

The Astral Collider on tier I belongs to `Room_StartMenu` (219839). The game also uses this room during play. Grate 189884 is a secret destination. The generator pairs it with an entrance for each run. Atlas shows only its position. [Nine verified markers](../tools/build_collider_room.py) cover this grate, the warden’s record (328895), three consoles, an inscription, a door, a switch and the gate it opens.

The original mesh export skipped the whole group. Atlas replaces the 83 isolated overview fragments and 493 partial ground triangles with a single reconstruction from the 542 navigation polygons, floor panels and 14 wall contours in the area. The wall height of 3.85 m is illustrative. The reconstruction uses the same surfaces up close and in Orbit.

The [survey builder](../tools/build_survey.py) matches four gaps to the capsule (215185) and consoles (211170, 310302 and 323404). The insets in 2.5D and 3D show their approximate footprints. Their centres are at the exported base height of −0.05 m. All 43 edges follow the survey. These shapes add no walkable ground. The [surface tests](../tests/foundations.test.ts) check the contours, the adjacent paths and the support by jewelry box 306701. The [browser test](../tests/explorer.py) opens step 10, clicks the floor beside the capsule, then checks the height of the box and the floor.

The [terrain builder](../tools/build_terrain.py) fills gaps left by missing Unity Terrain on all four tiers. It clips gently sloping navigation triangles to the main floor, subtracts existing floor panels and preserves the slope of the remaining pieces. These surfaces are recessed to avoid flicker. They use the map’s stone shading. They do not add routes or change the game’s collision data.

At the tier I camp, the main floor needs a separate outline around the lift and two spider nests. Two narrow gaps there use 196 triangles clipped from the navigation surface and the checked backing around it. The lift shaft stays open. The reconstructed patch approximates the ground level. It cannot recover the original texture or exact relief.

For 30 materials without a diffuse texture, the renderer chooses the surface colour from the material ID. This keeps details such as bronze trim and cobwebs distinct from the wall or furniture they belong to. These colour choices do not change wall cuts or collision checks.

## Lighting

The world builder reads the two components of a packed normal map before resizing them. Unity stores the horizontal component in the alpha channel on some surfaces. Resizing those textures as colour images can erase the direction of the surface. Run `uv run --python 3.12 tests/world_textures.py` to check both channel layouts on synthetic textures.

Light markers show the starting state recorded in the level files. A lamp marked **Initially lit** can be out in a save, damaged or too far from the hero for the game to draw it. A **Light to activate** can require a puzzle, a nearby switch or a rest. An **Other light source** has a confirmed lighting controller but no verified starting state. These markers do not track live brightness.

To try a remote switch, find lamp 482873 on tier IV. Its switch is at X 17.97, Z 295.28, Y 1.79. The lamp is roughly 16 metres away. A lamp can have both a switch and a local interaction. Atlas shows the switch when it can verify the link.

### Coverage

These counts come from the original four scene indices. The builder checks for assembly SHA-256 `61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad`. The unit is one controller with a scene transform. Several emitters can belong to one controller.

| Tier | Candidates | Excluded | Mapped | Lit | To activate | Unknown | Linked switches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| I | 67 | 4 | 63 | 14 | 46 | 3 | 3 |
| II | 105 | 2 | 103 | 16 | 80 | 7 | 5 |
| III | 94 | 6 | 88 | 11 | 77 | 0 | 14 |
| IV | 124 | 44 | 80 | 8 | 69 | 3 | 21 |
| All | 390 | 56 | 334 | 49 | 272 | 13 | 43 |

The candidate set contains 296 `StaticLampAction`, 69 `Bonfire`, 24 `StaticLightPoint` and one `HolyBeacon`. Exclusions cover 47 inactive lamp hierarchies, three start menu objects and six fire objects without an active rest interaction. One belongs to an inactive bed and five are part of forge scenery. Equipment, particle effects and meshes with names like Lamp do not establish a stationary light source. The original indices lack native Unity Light records, so the total number of emitters is unknown.

### How the controls were identified

[build_lights.py](../tools/build_lights.py) checks the assembly and scene number, walks the transform hierarchy and converts world coordinates to map metres. Rows in [lights.json](../web/data/v0.4/lights.json) store X, Z, Y, transform ID, type, state, activation method and an optional switch point in the same coordinate order. The stable key combines the tier and transform ID. The marker sits at the control or light point. The emitting bulb may be offset.

- **Lamps.** `StaticLampAction.Init` branches on `IsActive` and disables interaction for a lit lamp. `ActionZone.ShowLabel` checks the same field before presenting the activation prompt. In this build, the flag is at byte 32 of the serialized behaviour. For 155 unlit lamps the enabled `ObjectInteraction.Actions` list includes the lamp and no active switch was found. For 43 lamps, an active interaction links to `SwitchAction`, whose `Lamp` field points to the lamp. `SwitchAction.Activate` starts its activation. The switch field begins at byte 80. All 43 switch IDs and positions agree with the mechanism catalog within 2 cm.
- **Rest fires.** For 63 points, an active `SleepingPlace` references the fire through `BonfireActive`. The reference begins 160 bytes before the end of the serialized record. `SleepingScreen.Show` calls `ActivateBonfire` and `EndingRest` calls `DeactivateBonfire`. These are temporary lights. A bed's other requirements still apply.
- **Puzzle lights.** The tier II lamp below `HeroesSunActivator` follows the linked hero pedestals. The Beacon starts with `HolyBeacon.Start` turning the crystal off. `CheckActivation` requires at least four statues and checks that every linked statue is active. Four tier IV stones sit under `CortStatueLibraryController` objects. Their `Activate` methods trigger the light stone. `EnergyCore.CheckActivation` checks all segments and enables a light. `ForgeAction.Activate` lights the forge. The forge, core, statue and sun associations use the controller hierarchy. They still need runtime verification.
- **Other linked controls.** `SoolObeliskAction`, `PedestalAction` and `TeralixorPortal` reference their light points at offsets 128, 92 and 96 respectively. Their light, pedestal and sphere activation routines enable these points. The controls account for three unlit markers.
- **Uncertain lights.** An active `StaticLightPoint` can still lack a light reference. Its `Awake` method disables the component in that case. The remaining 13 controllers therefore stay in the unknown layer. A missing activation hint does not imply that activation is impossible.

### Verify against a fresh export

Check the game build first. The light builder uses the [assembly digest in build_survey.py](../tools/build_survey.py) and rejects the 0.4.0.2 hotfix. The byte offsets above apply to the original build. A new export from the hotfix alone cannot verify them.

For the original build, export all four indices with `--lite`. This includes native `UnityEngine.Light` components and lighting controllers. You can keep the existing geometry archives. From the repository root on macOS run

```sh
game="$HOME/Library/Application Support/Steam/steamapps/common/Spark in the Dark/sid.app"
python3 tools/sid_export.py --lite --data "$game"
```

The exporter prints a new output directory. Do not resume an earlier export. To inspect a matching scene set locally, substitute that directory below.

```sh
uv run --python 3.12 tools/build_lights.py "$HOME/Desktop/sid-atlas-EXAMPLE"
npm test -- tests/map-layers.test.ts
```

The builder rewrites `web/data/v0.4/lights.json` and lists active native lights without a mapped ancestor for inspection. Check whether each belongs to scenery, a moving object, an effect or an existing puzzle before publishing any additional markers. Keep the index archives private.

For an in-game check, use a new character. Compare each tier before any interactions, then try a linked switch, rest and load a save. Record the tier, controller ID and observed state for any mismatch. A changed lamp in an existing save does not establish its initial state.
