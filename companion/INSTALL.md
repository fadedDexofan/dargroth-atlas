# Dargroth Live 0.26.0

Use the [web map](https://fadeddexofan.github.io/dargroth-atlas/) on the computer running **Spark in the Dark 0.4.0.2** (Unity Mono). Install the web edition to follow your hero without a local copy of the map. The full edition also works offline. Live is experimental. Browser tests use simulated characters. In-game checks on Windows and macOS are pending.

**Already have a Live package?** Unpack it and [install the mod](#install-the-mod). The package contains `Mods/Dargroth.Live.dll` and `SHA256.txt`. A GitHub source archive contains the project files and needs a build first.

The MIT license covers Atlas code only. The full DLL embeds map data, and the optional World folder contains game-derived models and textures. Keep the build private unless you have permission to distribute those materials. See `LICENSE` and `NOTICE.txt` in the package.

## Build from source

Install Python 3.10 or later and the [.NET SDK](https://dotnet.microsoft.com/download). Open a terminal in the Atlas source folder containing `start.py`. Find the game’s `Managed` directory. It must contain both `Assembly-CSharp.dll` and `UnityEngine.CoreModule.dll`. Leave those files in the game directory.

On macOS, locate `sid.app` and use **Show Package Contents** to find the directory. Substitute the actual path.

```sh
python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed" --web-only
```

On Windows, find the game folder whose name ends in `_Data`. Replace the example path with its `Managed` subfolder.

```powershell
py -3 tools/package_live.py --managed "C:\Games\sid_Data\Managed" --web-only
```

The first build needs access to NuGet. Extract the `-web.zip` package from `dist`. For an offline build, replace `--web-only` with `--world web/data/v0.4/world`. Omitting both options builds the local map with basic 3D scenery. Install one DLL at a time.

## Install the mod

1. Close the game. Install [MelonLoader 0.7.3](https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3) for your platform. Locate the `Mods` and `UserData` folders used by that installation.
2. Copy `Dargroth.Live.dll` from the package’s `Mods` folder into the game’s `Mods` folder.
3. If the package includes `UserData`, copy its `DargrothAtlas/World` folder into the game’s `UserData/DargrothAtlas` directory. Create missing folders. Keep other mods and settings. In Finder, merge the parent folders or copy the contents individually.
4. Load a character. On the same computer, open [Atlas](https://fadeddexofan.github.io/dargroth-atlas/) and select **Layers → Connect to Live**. The [local prompt](http://127.0.0.1:19747/connect.html?lang=en) also opens directly. Select **Connect and open the map**. Allow the new tab and keep the prompt open.
5. Check the hero and tier in the new tab. Move a few steps. Choose **Disconnect** on the prompt to stop updates.

The web edition stores manual progress, notes and trails for the tab session. Use **Guide → My builds → Download backup** before closing that map if you want to keep them. The full edition also offers a [local map](http://127.0.0.1:19747/) with persistent browser storage and no connection to Pages.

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
| The map opens in planner mode | Select **Layers → Connect to Live** in the planner and confirm in the local prompt. |
| The new tab does not connect | Keep the prompt open, allow pop-ups from 127.0.0.1, and retry in the same browser. Check that you installed Live 0.26.0 or later. |
| The local link will not open | Check that MelonLoader loaded the mod. Look for `Dargroth` in `MelonLoader/Latest.log` and check whether another program uses port `19747`. |
| The map is waiting for the hero | Load a character and wait for the tier to finish loading. |
| Some layers are missing | Check **Fewer spoilers** and the individual Live switches. Objects outside the game registry may never appear. |
| The offline map lacks textures | Check that `index.json` and the matching `.bin` files are directly inside `World`. Reopen 3D. A package without World uses the basic reconstruction. |

The local server listens on this computer only. Other programs on the computer may read its state. Keep logs and backups private. [Timing diagnostics](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/TIMING.md) are disabled in release builds.

## Update or uninstall

Close the game first. Replace or remove `Mods/Dargroth.Live.dll`. Update or remove `UserData/DargrothAtlas/World` only if you installed it. Leave other mods, settings and saves intact.
