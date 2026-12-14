# Dargroth Live

Experimental companion for Spark in the Dark 0.4 (Unity Mono). Tested with simulated data only. Only the latest matching site and companion are supported. [Build the 0.20.0 candidate from this checkout](../CONTRIBUTING.md).

1. Close the game. Install [MelonLoader 0.7.3](https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3) if needed.
2. Replace `Mods/Dargroth.Live.dll` with the included DLL. If the archive contains `UserData`, copy its `DargrothAtlas/World` folder into MelonLoader’s `UserData/DargrothAtlas/`. Create missing directories. Keep other mods and settings. On macOS, merge folders in Finder or copy their contents individually.
3. Start the game, load a character and open [the local map](http://127.0.0.1:19747/?lang=en) on the same computer. Use **Share → Open in mod** on the website to import a plan for the same class.

## Live environment

The private environment build includes the original container models and icons in the DLL. No further export or import is needed. Search Tier I for `205877`, open 3D and check **View and controls** for **Game environment**. If it is missing, verify that `UserData/DargrothAtlas/World/index.json` and the adjacent `.bin` files are in the same folder. Reopen 3D after copying the files. Without the pack, Live uses the existing map geometry.

The companion streams nearby static scenery to the browser on demand. Use **2D** or **2.5D** to see the whole tier, then select a destination and switch to **3D**. Some Unity shaders have no exported base texture and use map shading. Movable objects can differ from the scene export. Creature and loot observations come from the running game and are controlled separately in **Layers**.

If the map won’t load, check port 19747 and look for `Dargroth` in `MelonLoader/Latest.log`. Other programs on this computer can read the local state. Keep it private. To uninstall, close the game and remove only the mod DLL and its `UserData/DargrothAtlas/World` folder.

## Live creatures

Choose **Layers → Live · Living creatures** with **Fewer spoilers** off. A separate scan request covers active registered objects in the loaded scene. The sampler looks for a living `CharacterBase` and a `Creature` component or subclass on the same object. This can miss unregistered actors and actors with a different component layout. A marker indicates an observation, without a hostility check or a link to a particular spawn. Check the time between movements, disappearance after death, and a tier change in a test run.

## Live loot

In **Layers**, enable ground items or container loot separately. Allow time for the loaded scene to settle and the first scan to finish. An open lid does not tell you whether anyone took an item. A missing reading, a sealed area or a skill requirement can affect what you see in the game. See the [scope and limitations](https://github.com/fadedDexofan/dargroth-atlas/blob/main/LOOT.md).

The release DLL has timing diagnostics disabled. See [measuring update overhead](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/TIMING.md) for a local test build.
