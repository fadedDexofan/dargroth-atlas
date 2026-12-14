# Lighting in Spark in the Dark 0.4

Light markers show the starting state recorded in the level files. A lamp marked **Initially lit** can be out in a save, damaged or too far from the hero for the game to draw it. A **Light to activate** can require a puzzle, a nearby switch or a rest. An **Other light source** has a confirmed lighting controller but no verified starting state. These markers do not track live brightness.

To try a remote switch, find lamp 482873 on tier IV. Its switch is at X 17.97, Z 295.28, Y 1.79. The lamp is roughly 16 metres away. A lamp can have both a switch and a local interaction. Atlas shows the switch when it can verify the link.

## Coverage

These counts come from the original four scene indices. The builder checks for assembly SHA-256 `61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad`. The unit is one controller with a scene transform. Several emitters can belong to one controller.

| Tier | Candidates | Excluded | Mapped | Lit | To activate | Unknown | Linked switches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| I | 67 | 4 | 63 | 14 | 46 | 3 | 3 |
| II | 105 | 2 | 103 | 16 | 80 | 7 | 5 |
| III | 94 | 6 | 88 | 11 | 77 | 0 | 14 |
| IV | 124 | 44 | 80 | 8 | 69 | 3 | 21 |
| All | 390 | 56 | 334 | 49 | 272 | 13 | 43 |

The candidate set contains 296 `StaticLampAction`, 69 `Bonfire`, 24 `StaticLightPoint` and one `HolyBeacon`. Exclusions cover 47 inactive lamp hierarchies, three start menu objects and six fire objects without an active rest interaction. One belongs to an inactive bed and five are part of forge scenery. Equipment, particle effects and meshes with names like Lamp do not establish a stationary light source. The original indices lack native Unity Light records, so the total number of emitters is unknown.

## How the controls were identified

[build_lights.py](../tools/build_lights.py) checks the assembly and scene number, walks the transform hierarchy and converts world coordinates to map metres. Rows in [lights.json](../web/data/v0.4/lights.json) store X, Z, Y, transform ID, type, state, activation method and an optional switch point in the same coordinate order. The stable key combines the tier and transform ID. The marker sits at the control or light point. The emitting bulb may be offset.

- **Lamps.** `StaticLampAction.Init` branches on `IsActive` and disables interaction for a lit lamp. `ActionZone.ShowLabel` checks the same field before presenting the activation prompt. In this build, the flag is at byte 32 of the serialized behaviour. For 155 unlit lamps the enabled `ObjectInteraction.Actions` list includes the lamp and no active switch was found. For 43 lamps, an active interaction links to `SwitchAction`, whose `Lamp` field points to the lamp. `SwitchAction.Activate` starts its activation. The switch field begins at byte 80. All 43 switch IDs and positions agree with the mechanism catalog within 2 cm.
- **Rest fires.** For 63 points, an active `SleepingPlace` references the fire through `BonfireActive`. The reference begins 160 bytes before the end of the serialized record. `SleepingScreen.Show` calls `ActivateBonfire` and `EndingRest` calls `DeactivateBonfire`. These are temporary lights. A bed's other requirements still apply.
- **Puzzle lights.** The tier II lamp below `HeroesSunActivator` follows the linked hero pedestals. The Beacon starts with `HolyBeacon.Start` turning the crystal off. `CheckActivation` requires at least four statues and checks that every linked statue is active. Four tier IV stones sit under `CortStatueLibraryController` objects. Their `Activate` methods trigger the light stone. `EnergyCore.CheckActivation` checks all segments and enables a light. `ForgeAction.Activate` lights the forge. The forge, core, statue and sun associations use the controller hierarchy. They still need runtime verification.
- **Other linked controls.** `SoolObeliskAction`, `PedestalAction` and `TeralixorPortal` reference their light points at offsets 128, 92 and 96 respectively. Their light, pedestal and sphere activation routines enable these points. The controls account for three unlit markers.
- **Uncertain lights.** An active `StaticLightPoint` can still lack a light reference. Its `Awake` method disables the component in that case. The remaining 13 controllers therefore stay in the unknown layer. A missing activation hint does not imply that activation is impossible.

## Verify against a fresh export

Check the game build first. The light builder uses the [assembly digest in build_survey.py](../tools/build_survey.py) and rejects the 0.4.0.2 hotfix. The byte offsets above apply to the original build. A new export from the hotfix alone cannot verify them.

For the original build, export all four indices with `--lite`. This includes native `UnityEngine.Light` components and lighting controllers. You can keep the existing geometry archives. From the repository root on macOS run

```sh
game="$HOME/Library/Application Support/Steam/steamapps/common/Spark in the Dark/sid.app"
python3 tools/sid_export.py --lite --data "$game"
```

The exporter prints a new output directory. Do not resume an earlier export. To inspect a matching scene set locally, substitute that directory below.

```sh
uv run --python 3.12 tools/build_lights.py "$HOME/Desktop/sid-atlas-EXAMPLE"
node --test tests/map-layers.test.mjs
```

The builder rewrites `web/data/v0.4/lights.json` and lists active native lights without a mapped ancestor for inspection. Check whether each belongs to scenery, a moving object, an effect or an existing puzzle before publishing any additional markers. Keep the index archives private.

For an in-game check, use a new character. Compare each tier before any interactions, then try a linked switch, rest and load a save. Record the tier, controller ID and observed state for any mismatch. A changed lamp in an existing save does not establish its initial state.
