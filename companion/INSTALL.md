# Dargroth Live

Experimental companion for Spark in the Dark 0.4 (Unity Mono). Tested with simulated data only. Only the latest matching site and companion are supported. [Build the 0.18.2 candidate from this checkout](../CONTRIBUTING.md).

1. Close the game. Install [MelonLoader 0.7.3](https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3).
2. Copy only `Mods/Dargroth.Live.dll` into the game's `Mods` folder. Replace any older copy.
3. Start the game, load a character and open [the local map](http://127.0.0.1:19747/?lang=en) on the same computer. Use **Share → Open in mod** on the website to import a plan for the same class.

If the map won’t load, check port 19747 and look for `Dargroth` in `MelonLoader/Latest.log`. Other programs on this computer can read the local state. Keep it private. To uninstall, close the game and remove only `Dargroth.Live.dll`.

## Container models

The bundled art build already embeds the container packs and icons. Skip the import below for this build. Search for 205877 on Tier I and select 3D to check the model. The standalone atlas can display these assets without running the game. Current inventory still requires Live.

Use the 0.18.2 source archive on the computer running the game. Run `uv run --python 3.12 tools/game_models.py` in the project directory. The default is Steam on macOS. Use `--data` for a different installation. The DLL reads only the four per-tier model files in the current user's `~/.dargroth-atlas/v0.4/` directory. Reopen 3D after import. Keep these files private. **View and controls** shows the number of loaded models or indicates a reconstruction.

## Live creatures

Choose **Layers → Live · Living creatures** with **Fewer spoilers** off. A separate scan request covers active registered objects in the loaded scene. The sampler looks for a living `CharacterBase` and a `Creature` component or subclass on the same object. This can miss unregistered actors and actors with a different component layout. A marker indicates an observation, without a hostility check or a link to a particular spawn. Check the time between movements, disappearance after death, and a tier change in a test run.

## Live loot

In **Layers**, enable ground items or container loot separately. Allow time for the loaded scene to settle and the first scan to finish. An open lid does not tell you whether anyone took an item. A missing reading, a sealed area or a skill requirement can affect what you see in the game. See the [scope and limitations](https://github.com/fadedDexofan/dargroth-atlas/blob/main/LOOT.md).

The release DLL has timing diagnostics disabled. See [measuring update overhead](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/TIMING.md) for a local test build.
