# What the map data covers

Use this page to check a marker against the level files. For item names and quantities, see [container contents](LOOT.md). For export commands, see [the tools guide](../tools/README.md).

## Game build

The current map uses four Spark in the Dark 0.4.0.3 scene indices. The Mono assembly SHA-256 is `bdfac814feac097eeac4f4f9db7c6bf59dffe09c6b571b35ea0bb96a98a90907`. The 38,306 navigation polygons have the same centimetre coordinates as the previous export. Passage IDs and connections, container contents and models, creature placements, lights, terrain, and the detailed and distant geometry come from the current build. The map does not redirect previous-build object IDs.

The current detailed pack has 721 streamed tiles. The four-tier selective export omitted one tier II decal; the world builder excludes decal renderers. Eight sampled camera views near two playable Tier IV routes matched the prior render. That comparison does not establish that the rest of the geometry or performance is unchanged.

## Scene and route coverage

Run `python tests/data_coverage.py` with Node.js 22 to check these counts against the published catalog, model packs and route logic. Run `python tests/data_coverage.py --exports /path/to/export` with the matching private scene indices and typed lists to compare the public map against the current game source. See [how to export the lists](../tools/README.md#scene-items).

| Record | I | II | III | IV | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pickup positions | 203 | 165 | 218 | 165 | 751 |
| Mapped boxes with model IDs | 139 | 217 | 178 | 211 | 745 |
| Active boxes without a placement flag | 120 | 188 | 175 | 189 | 672 |
| Mounted compartments in that group | 10 | 0 | 4 | 0 | 14 |
| Pouches with a separate interaction | 17 | 1 | 0 | 0 | 18 |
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

**Rest.** Analysis of the 0.4.0.2 assembly found that `SleepingPlace.Activate` checks the doors assigned to each bed. The 0.4.0.3 scene files give beds **273279** (II) and **275868** (III) two linked doors each. An empty list means risky rest. Inactive bed **299451** (I) is excluded. Nearby enemies, nightmares or a cooldown can still prevent rest. The separate `SafeLocationDetector` flag affects lamp behaviour. It does not decide whether rest is safe.

Room outlines come from enclosed plan walls or verified wooden floors. They cover 34 of the 36 beds with doors. Beds **208811** and **208816** (I) share a room and door **195999**. The cave beds **404692** (III) and **463824** (IV) have linked doors but lack complete floor outlines, so only their markers appear.

**Water.** Search by reservoir ID or handle ID. Each pair below comes from the reservoir’s `TapItem` reference. When the game initializes the tap, it can move the handle into a nearby container. The map links both IDs to the reservoir. Live can still show a handle observed in the game.

| Tier | Reservoir → handle |
| --- | --- |
| I | 247129 → 246273 |
| II | 285360 → 283776 · 325952 → 324813 · 392448 → 287607 |
| III | 331123 → 329725 · 361146 → 450348 |
| IV | 407337 → 530338 · 468824 → 311085 · 525477 → 523221 |

**Curses and secrets.** Of 68 active `CursedLocation` components, four belong to off-map transitions. Each cross marks a scene position. The files give no affected radius. Nine named hidden rooms contain 28 intact 4 × 4 m tiles at Y = 0. The overlay covers these tiles only. A hidden door can lead to a passage without a known room outline. See [how to rebuild the layers](../tools/README.md#rest-and-secret-room-outlines).

## Bestiary and item guide

[Bestiary checks](../tests/bestiary.test.ts) cover all 18 journal entries, eight shared game sprites and 939 possible placements. The NightVision values 0 to 4 are ordered ratings from low to exceptional. Zero means low. The journal lists base health and three immunity flags. These values say nothing about hostility, damage or the chance of an encounter.

In the 0.4.0.2 assembly, `DamageType` lists None, Low, Normal and Critical. It does not identify weapon categories or weaknesses. The creature class also has flags for stellar dust and trap immunity, but neither the journal nor the scene indexes give their values per variant. Atlas cannot infer vulnerability multipliers from those flags.

The [guide export](../tools/README.md#check-items-and-creature-variants) records `CharacterBase.CharacterName` for each scene transform. Atlas matches the tier and transform, checks the controller and uses that journal key for the name, icon and map link. There are 896 placements for 17 journal entries, including three disabled objects on tier IV (382233, 544668 and 551713). The game files leave open whether they can later become active. The other 43 placements are 28 prisoners and 15 rats. Neither has a journal entry. Skeleton has a journal entry and no matching placement.

The Bile Matriarch has 11 placements among 452 spiders. The [bestiary](../src/bestiary.ts) links its card to just those 11. A free search for `Spider` includes the whole family. Live supplies a controller and a temporary ID, so a live observation can identify the family without identifying the variant.

The [item guide](../tests/item-guide.test.ts) covers all 283 keys in the Atlas dictionary. Several armor pieces share a key. The 348 cards cover 110 armor IDs, 55 entries with effects and 183 other items. Of those 348 cards, 280 have a matching game icon. Three blacksmith plans describe existing enhancements.

The [importer](../tools/import-guides.ts) reads 2,167 item references for 171 of the 183 additional items. Each has a size. Of the 15 keys with conflicting definitions, 14 have two sizes. The remaining key, `grindstone_usual`, has two weights, 0.15 and 0.2. The guide lists both values on the item card. For [103 loose items](#destinations-in-the-item-guide) the scene ID identifies the size at that location.

Nine container lists include a grindstone. For seven of those entries the export gives a local file number without identifying the asset file it refers to. The map leaves the weight of individual grindstones in chests unspecified.

| Weight in the guide | Keys | Evidence |
| --- | ---: | --- |
| Zero | 16 | All matching definitions record zero and keep that value. |
| A positive value | 21 | The definitions agree. |
| Two values | 1 | Both weights occur in the grindstone definitions. |
| Omitted | 133 | The game generates equipment stats or updates the weight with the contents of a bottle. |

The last group includes 98 weapons, 19 shields, 13 crossbows and three bottles. In 0.4.0.2, `GenerateSpecs`, `RecalculateWeight` and `SetPortionCount` can replace the initial zero.

### Names without an item definition

Twelve dictionary entries have no matching `ItemName` in the export. Atlas keeps them searchable without inventing a weight or size.

| Key | What the scene or game code establishes |
| --- | --- |
| `BagOfCoins` | The name of a container. Its coin contents, if any, have their own key, `item_coin`. |
| `lamp_usual`, `book_usual`, `crowbar_usual` | Generic labels from `HandItem.GetItemType` and `GetItemExternalName`. |
| `trap_bear_broken`, `trap_bear_deactivated` | `ActionZone.ShowLabel` selects a label for the current state of the trap. |
| `water`, `alcohol_miruvor` | Names of effects. The map can locate water taps independently. |
| `lamp_blue`, `lamp_green`, `lamp_magic`, `trap_usual` | No direct item match. The two blue lamp models (I 210961 and II 275970) have the item key `underground_scouts_lantern`. |

### Destinations in the item guide

The guide links 108 entries to 851 destinations. One location can hold several items.

- [Starting lists](LOOT.md#scene-lists) account for 92 links, including the conditional list in chest 324474.
- Another 33 links lead to 18 loose notes, 13 bodies, a backpack and a creature. Eight of the 41 key and note locations already appear in starting lists. On tier III a Krael (332421) can carry text #303 away from its starting point. The nearby marker 354776 would put it in the wrong place.
- 699 links lead to possible loose items, with 193 on tier I, 134 on II, 210 on III and 162 on IV. A flask in chest 182643 (I 192129) and a dagger inside cabinet 333138 (III 275624) are excluded here. Bear traps remain hazards on the map.
- For 103 of those loose items, the same item key has more than one size. Atlas uses the tier and scene ID to show the size at that location (29 on I, 14 on II, 46 on III and 14 on IV). Even on a single tier two items with the same name can differ in size. These are possible placements. The size shown here does not describe a different item found there during a run.
- 18 links lead to [pouches](LOOT.md#pouches), 17 on tier I and one on II. Their locations are independent of the coin list.
- The nine links for water use [the taps](#rest-water-and-hazards) across all four tiers. A handle can move between containers.

Four objects have a `StuckItem` component (I 184129, 187724, 213014 and II 247969). Manual pickup compares current Strength with `StrengthRequired`. The export omits the threshold and automatic pickup can skip this check. The hint only applies to these four locations.

## Passages and geometry

Across the break in the tier I barracks, two possible items (185970 and 310919) sit on a separate landing. The [contour builder](../tools/build_contours.py) checks the three 4 × 4 m floor panels against the 3D mesh, uses the wall cross section at 1.1 m and restores 18 original navigation polygons. The floor covers 48 m². The navigation polygons cover 16.11 m². The [platform tests](../tests/platforms.test.ts) check both points and keep the gap open at X 219.5, Z 330.5. The scene alone does not establish how to cross it.

The [2.5D support checks](../tests/box-supports.test.ts) cover eight wall shelves across the map and seven chests on the tilted floor in the tier II barracks. Two low shelves sit in recesses. The diagram cuts the front lip at 0.75 m and retains the back and side walls. For the chests, the [contour builder](../tools/build_contours.py) reads the two floor panels (240224 and 245047) from the 3D scene. The eastern edge meets the stone below the cobweb. At the western edge the wall and grille overlap the sloping panel. The diagram follows their outline instead of flattening the joint. These adjustments leave the original navigation surface and 3D models unchanged.

Across all four tiers, the [foundation builder](../tools/build_foundations.py) closes 43 gaps in the 2.5D outline around 34 grilles. These strips join the edges of the diagram. They provide no evidence of walkable ground. The [tests](../tests/foundations.test.ts) check the strips, the open shafts and the drop beside the grilles.

The camera in **Walk** uses the local arrival point of each active transition. The scenes define 37 rope landings, 14 ladder landings and 29 grate landings. Each belongs to the object that references it. For example, rope 308594 hangs at Y 7.76 m above the room. Its landing 308629 is at Y 0.05 m. The marker and the other camera modes use the rope itself. A local landing gives no information about the destination in a particular run.

Run `python tests/passages.py` to check the published marker pairs, route points and geometry. With `--exports /path/to/export`, the same script reads the four 0.4.0.3 scene indices. It compares all 38,306 navigation polygons vertex by vertex at centimetre precision, including height. It also checks the positions and active states of 218 scene markers and resolves 63 directed references. This check needs no game saves or item lists.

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

In the Great Librarium, rope anchor **548062** at X 177.63, Z 100.28 connects to **302807**. The 0.4.0.3 scene sets `AlwaysMountedRope` on the first anchor. The Beacon at X 151.63, Z 156.28 has the same ID (**493851**) in the route, light layer and marker catalog. The scene records cannot tell which areas are free of curses in a particular save.

On tier IV, the lift portals **395917** and **543946** point to each other. So do the museum portals **410875** and **543947**. Atlas links a portal to another marker only when `PortalWay.RemotePoint` names that marker’s transform. It never picks a portal by proximity.

The relief contains 1,537 stair tread outlines from the earlier geometry export. The script checks their count and polygon structure. Navigation polygons alone cannot confirm exact tread or wall positions.

The **2D hatching** follows the union of the navigation triangles in the selected height range. With all heights visible, one floor can cover a gap on another. The height filter uses each source polygon’s mean height. Hatching cannot predict the state of doors or moving platforms.

The **Great Bell** on tier I (**308259**, X 129.50, Z 242.50) hangs over a shaft. Its root sits at Y 0.05 m. The model rotates around the `Bell_Body` pivot at Y 3.29 m, where the cameras aim. Switch **352892** sits at Y 1.33 m. Drawing the supports and axle leaves the shaft open on the navigation mesh.

## Map checks in the game

- Compare the same rooms across runs. Check the 742 static item markers against actual pickups. The [placement filter](../tools/build_interiors.py) cannot predict each run.
- Check cabinet compartments, shelves and chests for heights, clearances and camera angles. A missing list gives no evidence that a box is empty. Tier IV has no authored list in this export.
- Compare overlapping stairways, door links and keys with the game. Five pairs of hidden doors have reciprocal references. The planner cannot determine whether a passage is open.
- Check call zones and possible creature positions across runs, including the effect of a blocked path. A creature placement does not establish a live spawn or hostility.

## Hidden geometry and pickup heights

The [plan filter](../tools/README.md#hidden-navigation-platforms) excludes 592 polygons below the rooms that belong to navigation helpers. Of these, 132 were visible in the relief and navigation masks. Three more isolated surfaces above the floor belong to spiders. These account for 95 polygons on tier II, 15 on III and 23 on IV. The filter keeps the surrounding cave paths, their spider markers and all 38,306 original polygon records.

The static scene omits hidden characters and their attachments. The [contact builder](../tools/build_contacts.py) checks whether a pickup belonged to an omitted character and finds the floor below it. Atlas lowers 210 pickup models across 405 vertex ranges in 118 tiles. Tier I has 77 corrections, tier II has 37 and tier III has 96.

On tier I the researcher's note moves down 35 mm, the bell ringer’s note 136 mm and a coin bag 74 mm. These changes affect only the 3D drawing. The [decoder check](../tests/verify-world.ts) verifies that the horizontal positions stay fixed across all 721 tiles. Run `uv run --python 3.12 tests/world_contacts.py` to verify that each corrected pickup is within 2 mm of a supporting surface.

The rock under item `230889` on tier I and the ribs `398962` on tier IV already reaches the models at their original heights. The contact tests check both against the measured rock. Decorative skeletons can be partly buried in the source scene.

Five other pickups share groups with scenery and hidden characters. In 0.4.0.3, each pickup was identified from its active scene transform, renderer and matching vertices in the full-detail Atlas tiles. The table shows the smallest vertical gap to a surface in the full-detail Atlas tiles, rounded to the nearest millimetre. X and Z locate the original scene pivot in metres.

| Tier | Transform | Gap (mm) | X | Z |
| --- | --- | ---: | ---: | ---: |
| 1 | `216250` | 37 | 167.75 | 165.54 |
| 1 | `214183` | 563 | 152.56 | 220.59 |
| 2 | `265060` | 97 | 138.66 | 167.64 |
| 2 | `454817` | 45 | 144.90 | 78.43 |
| 2 | `271850` | 32 | 46.45 | 59.99 |

Run `uv run --python 3.12 tests/world_contacts.py WorldContacts.test_documented_gaps` to reproduce the measurements using only the repository. The test decodes nine vertex ranges matched to the exported meshes and excludes each pickup's own triangles when checking surfaces below it. It applies the published adjustments to neighbouring models.

Compare these positions with the game before changing any heights. Start with `214183`, which has the largest gap. For `216250`, use the coordinates because the pickup has no entry in the map's item layer. A character or prop omitted from Atlas may support the object in the game.

## Distant 3D scenery

The [overview builder](../tools/build_overview.py) reads each verified ATW1 room tile. It keeps the distant floor and stair triangles on a shared 2 cm grid. Across the four tiers, 299,519 distinct floor triangles remain after rounding and removing duplicates and collapsed faces. Cave surfaces use a 16 cm grid. The renderer blends these models into the detailed rooms over 17–22 m in Orbit. The distant view uses material colours and directional light. Walking and collision queries continue to use the detailed scene.

High in **Fly**, the renderer can show a temporary floor plan while the overview downloads. It uses the floor and wall faces already in memory. The transition starts 17 m above the lower of the height cutoff and Y = 2.8 m. The plan has no furniture and does not affect collision. If the download fails, the plan stays available until you leave 3D.

The full-tier overview omits the detached `TransitionWay` on each tier. The game builds those passages separately from the fixed map. Their centres are more than 46 m from the nearest navigation polygon vertex. [Scene checks](../tests/scenery.test.ts) verify that those triangles are excluded from the current 0.4.0.3 overview and the native Collider room remains visible. The Deep Tower, its shaft and the detached playable rooms remain visible.

The Astral Collider on tier I belongs to `Room_StartMenu` (219839). The game also uses this room during play. Grate 189884 is a secret destination. The generator pairs it with an entrance for each run. Atlas shows only its position. [Nine verified markers](../tools/build_collider_room.py) cover this grate, the warden’s record (328895), three consoles, an inscription, a door, a switch and the gate it opens.

The original mesh export skipped this room and used a survey reconstruction. The current detailed tiles and distant 3D overview both include the native room. The terrain layer omits its partial backing there so it does not overlap the native surfaces. The survey still supplies the 2.5D diagram and the reconstruction used when a rendered room is absent.

The [survey builder](../tools/build_survey.py) matches four gaps to the capsule (215185) and consoles (211170, 310302 and 323404). The survey insets show approximate footprints, with centres at the exported base height of −0.05 m. Their 43 edges follow the survey. These shapes add no walkable ground. The [surface tests](../tests/foundations.test.ts) check the contours, the adjacent paths and the support by jewelry box 306701. The [browser test](../tests/explorer.py) opens step 10, clicks the floor beside the capsule, then checks the height of the box and the floor.

The [terrain builder](../tools/build_terrain.py) reads 36 height grids at 40 placements in Spark 0.4.0.3. It keeps exposed ground near paths and excludes cells marked as holes. Grid columns follow world X and rows follow decreasing Atlas Z, even under the rotated parent of the five DeepTower fields. Divide each sample by 32,766, multiply by the vertical scale and add the field’s origin height. In each cell the two triangles share the edge between the end of the first row and the start of the next. On a twisted cell the height between samples depends on this choice of diagonal.

The 3D map uses 292,888 triangles of measured ground and 5,173 triangles for remaining gaps and seams. The latter follow selected navigation faces, recessed by 14.5 cm, or join them to floor tiles. A patch stops where a room floor or measured rock starts. The 2.5D map uses a separate [set of small patches](../tools/build_relief_ground.py) for enclosed gaps and shows the sloping edges of broken slabs near the bell and cabinets. These drawing surfaces do not open new routes or change game collision.

The [browser check](../tests/terrain_views.py) tests the floor under the cursor and the brightness of 16 views. It covers the camp, the bell shaft, a secret passage and spider eggs on tier I, the approach to Moroh’s lair on II, the tipped cabinet and spider passage on III, and the two bends and the rope landing on IV. A dark area outside the checked paths may still be a genuine opening or missing geometry.

At the tier I camp, the main floor needs a separate outline around the lift and two spider nests. Two narrow gaps there use 196 triangles clipped from the navigation surface and the checked backing around it. The lift shaft stays open. The reconstructed patch approximates the ground level. It cannot recover the original texture or exact relief.

On tier IV, 11 sloping navigation faces mark the ground behind the blocked descent. The 3D map uses them to fill 5.48 m² missing from the exported floor. A vertical strip joins the slope to the edges of three floor tiles at both levels of detail. The [floor tests](../tests/terrain.test.ts) check the seam against those tiles and keep the notch at X 69.4, Z 153.95 open. The reconstruction does not imply a way through the barricade.

For 30 materials without a diffuse texture, the renderer chooses the surface colour from the material ID. This keeps details such as bronze trim and cobwebs distinct from the wall or furniture they belong to. These colour choices do not change wall cuts or collision checks.

## Lighting

The world builder reads the two components of a packed normal map before resizing them. Unity stores the horizontal component in the alpha channel on some surfaces. Resizing those textures as colour images can erase the direction of the surface. Run `uv run --python 3.12 tests/world_textures.py` to check both channel layouts on synthetic textures.

Light markers show the starting state recorded in the level files. A lamp marked **Initially lit** can be out in a save, damaged or too far from the hero for the game to draw it. A **Light to activate** can require a puzzle, a nearby switch or a rest. An **Other light source** has a confirmed lighting controller but no verified starting state. These markers do not track live brightness.

To try a remote switch, find lamp 482454 on tier IV. Its switch is at X 17.97, Z 295.28, Y 1.79. The lamp is roughly 16 metres away. A lamp can have both a switch and a local interaction. Atlas shows the switch when it can verify the link.

### Coverage

The light counts use active transforms in the current four scene indices. The builder checks the [current assembly digest](../tools/spark_build.py). The unit is one controller with a scene transform. Several emitters can belong to one controller.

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

Check the game build first. The current light builder uses the [audited assembly digest](../tools/spark_build.py). The byte offsets above describe the original reading; they must not be reused for a different build without a fresh scene export.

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
