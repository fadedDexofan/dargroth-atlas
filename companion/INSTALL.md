# Dargroth Live 0.25.2

Live runs a local copy of [Dargroth Atlas](https://fadeddexofan.github.io/dargroth-atlas/) on the computer running **Spark in the Dark 0.4.0.2** (Unity Mono). It adds the hero’s position, trail, stats and observations from the current tier. Live is experimental. Tests use simulated data. In-game validation on Windows and macOS is pending.

**Already have a Live package?** Unpack it and [install the mod](#install-the-mod). The package contains `Mods/Dargroth.Live.dll` and `SHA256.txt`. A GitHub source archive contains the project files and needs a build first.

The MIT license covers Atlas code only. The DLL embeds map data, and the World folder contains game-derived models and textures. Keep the build private unless you have permission to distribute those materials. See `LICENSE` and `NOTICE.txt` in the package.

## Build from source

Install Python 3.10 or later and the [.NET SDK](https://dotnet.microsoft.com/download). Open a terminal in the Atlas source folder containing `start.py`. Find the game’s `Managed` directory. It must contain both `Assembly-CSharp.dll` and `UnityEngine.CoreModule.dll`. Leave those files in the game directory.

On macOS, locate `sid.app` and use **Show Package Contents** to find the directory. Substitute the actual path.

```sh
python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed" --world web/data/v0.4/world
```

On Windows, find the game folder whose name ends in `_Data`. Replace the example path with its `Managed` subfolder.

```powershell
py -3 tools/package_live.py --managed "C:\Games\sid_Data\Managed" --world web/data/v0.4/world
```

The first build needs access to NuGet. Omit `--world web/data/v0.4/world` for a smaller package with the basic 3D reconstruction. Extract the ZIP from `dist` before continuing.

## Install the mod

1. Close the game. Install [MelonLoader 0.7.3](https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3) for your platform. Locate the `Mods` and `UserData` folders used by that installation.
2. Copy `Dargroth.Live.dll` from the package’s `Mods` folder into the game’s `Mods` folder.
3. If the package includes `UserData`, copy its `DargrothAtlas/World` folder into the game’s `UserData/DargrothAtlas` directory. Create missing folders. Keep other mods and settings. In Finder, merge the parent folders or copy the contents individually.
4. Start the game and load a character. On that computer, open [Live in English](http://127.0.0.1:19747/?lang=en) or [Live in Russian](http://127.0.0.1:19747/?lang=ru). Check that the map shows your character and tier. Move a few steps and watch the marker.

With the full environment installed, the folder layout should look like this.

```text
Mods/
  Dargroth.Live.dll
UserData/
  DargrothAtlas/
    World/
      index.json
      … .bin files
```

## Use Live

- **Follow your character.** Turn on **Follow**. Drag the map to inspect another room. Select the hero to centre the map again.
- **Bring in a plan.** Load a character of the same class. On the website choose **Share → Open in mod**. The plan includes the build and route. Notes, trails and private progress stay with the original profile.
- **Find creatures or loot.** In **Layers**, turn off **Fewer spoilers**. Enable **Live · Living creatures**, **Live · Ground items** or **Live · Container loot**. Give the first scan time to finish. Only the loaded tier supplies observations.
- **Check the scenery.** On tier I, search for `205877`, open **3D** and check **View and controls** for **Game environment**. The rooms come from the level files. Movable objects, lighting and surfaces may differ in your run.

A creature can move between updates. Its marker does not tell you whether it is hostile. An open lid does not prove a container is empty. **Contents unknown** means the mod could not read the list. A chest can also require a skill before you can take its contents. See [loot coverage](https://github.com/fadedDexofan/dargroth-atlas/blob/main/docs/LOOT.md).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The map opens in planner mode | Use the local link above on the computer running the game. The public website runs separately. |
| The local link will not open | Check that MelonLoader loaded the mod. Look for `Dargroth` in `MelonLoader/Latest.log` and check whether another program uses port `19747`. |
| The map is waiting for the hero | Load a character and wait for the tier to finish loading. |
| Some layers are missing | Check **Fewer spoilers** and the individual Live switches. Objects outside the game registry may never appear. |
| Rooms lack textures | Check that `index.json` and the matching `.bin` files are directly inside `World`. Reopen 3D. A package without World uses the basic reconstruction. |

The local server listens on this computer only. Other programs on the computer may read its state. Keep logs and backups private. [Timing diagnostics](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/TIMING.md) are disabled in release builds.

## Update or uninstall

Close the game first. To update, replace the DLL and its matching World folder together. To uninstall, remove only `Mods/Dargroth.Live.dll` and `UserData/DargrothAtlas/World`. Leave other mods, settings and saves intact.
