# Dargroth Atlas

[Open the map](https://fadeddexofan.github.io/dargroth-atlas/) · [Russian](README.ru.md)

An unofficial map of all four tiers in **Spark in the Dark 0.4**. Pick a class, plan a build and keep a separate checklist for each run. No mod or account required.

## Try the [web map 0.20.0](https://fadeddexofan.github.io/dargroth-atlas/)

1. Choose **Guide → Walkthrough** and a tier. Expand a step for instructions or use **Show on map** to go there. Checking a step off is a separate action.
2. To change the order, open **Character → Route**. Use ↑ or ↓ to move a step. Select the name to see its destination.
3. In **Map search**, try `205877` on tier I. The chest card lists one grindstone and five bolts. Select **2.5D** to see the room layout or **3D** to see the chest up close.

Use **Layers → Creature locations** and **Creature call zones** offline. With the matching companion and **Fewer spoilers** off, enable **Live · Living creatures** and **Live · Container loot**. Positions can change between samples. Disposition toward the hero is unknown.

In **Map search**, choose **Containers with scene items → All tiers**. Try `key` or `205877`. Of the 745 containers on the map, 76 have a list of starting items. We can identify every item in 56 of those lists. The other 20 show how many items are unidentified. A missing list tells you nothing about whether a box is empty during play. A matched Live reading takes priority in the card.

[![Tier I with the route from the Crimson Swords camp](.github/images/route-en.webp)](https://fadeddexofan.github.io/dargroth-atlas/)

Select a route step to find it on the map. Zoom in for items and containers. Where passages overlap, switch to [3D](.github/images/rooms.webp) and lower **View and controls → Height cutoff**. Doors and loot can vary between runs.

The interface opens in English. Use **RU** for Russian. In **Items**, search using the name shown by your game. The index covers 14 game languages. Eight Hungarian names are missing from the 0.4 files, so use English for those entries.

Open a chest or cabinet from search and choose **3D** to inspect it. Select the model to see its card even with pins hidden. Bodies and doors are reconstructed from scene data. A marker alone can indicate a possible spawn.

To trace a hidden passage, look up `181506` on tier I, open **3D** and click the purple wall outline. **Opens together** takes you to the paired door. In **View and controls**, enable **Creatures and call zones** for possible encounter locations. These come from the scene before the run. [How to follow mechanisms and keys](GUIDE.md#trace-an-interaction).

**3D** opens a free camera over the selected location or current objective. Press **L** for mouse look, **Esc** to release. Fly with **WASD**, rise or descend with **E/Q** and hold **Shift** to accelerate. On a phone, move with the joystick and drag to look around. Click the floor or mini-map to move the camera. For a distant room, select it in **2D** (plan) or **2.5D** (relief) and switch to **3D**. The same three buttons switch views everywhere. Flight speed is in **View and controls**. WebGL 2 is required. Rooms are cached as you visit them.

- **Layers → Fewer spoilers** hides upcoming steps. The current hint can still reveal story details.
- **Share → Copy link** copies a link to your build and route. To transfer progress and notes, use **Guide → My builds → Download backup**. Keep that file private.
- **[Dargroth Live](companion/INSTALL.md)** tracks your character on a local map. Build Atlas and Live from the same revision. Live has been tested with simulated game data.

In **Layers**, select **Initially lit** or **Lights to activate**. The [light survey](LIGHTS.md) covers 334 locations, including 43 lamps with linked switches. The light markers describe the original scene.

In Live, turn on **Ground items** or **Container loot** to search the loaded tier. Both are off by default. The [loot notes](LOOT.md) explain when closed containers have readable contents and which objects the mod can miss.

## Live and local setup

**Live with 3D scenery** uses a separate private pack for the four tiers. Follow the [installation instructions](companion/INSTALL.md) to copy both the DLL and `UserData/DargrothAtlas/World`. Open [Live](http://127.0.0.1:19747/?lang=en) after loading your character. The game supplies player, creature and loot updates. Nearby scenery comes from the static scene export.

### Bundled container art

If your copy contains `docs/data/v0.4/art/containers-1.bin`, run `python3 start.py` directly. All four tiers include container geometry. Textures load on demand in 3D. Visit a tier in 3D while online before using its cached models offline. The map and matching Live package use item and creature icons where the export gives a unique match. Conditional containers still follow the map's presence and spoiler rules. The importer below is only for copies without bundled art.

### Local game models for builds without bundled art

Run `uv run --python 3.12 tools/game_models.py --open` once on a Mac with the Steam installation. For another location add `--data "/path/to/sid.app"`. Both `python3 start.py` and the matching Live companion use these private, per-user files. **View and controls** shows how many containers loaded. Without a local pack the map retains its reconstruction. See [model import](tools/README.md#local-container-models) for limitations.

## Run locally

Extract the [source archive](https://github.com/fadedDexofan/dargroth-atlas/archive/refs/heads/main.zip) and run `python3 start.py` in its root directory. Open [the English map](http://127.0.0.1:8080/). The browser saves progress separately for each address.

[Player guide](GUIDE.md) · [Calculations](MECHANICS.md) · [Development](CONTRIBUTING.md) · [Performance](PERFORMANCE.md) · [Known limitations](ROADMAP.md)
