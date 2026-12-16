# Dargroth Live 1.0.0

Dargroth Live is an optional companion mod for [Dargroth Atlas 0.31.0](https://fadeddexofan.github.io/dargroth-atlas/) and **Spark in the Dark 0.4.0.3** (Unity Mono). The Atlas works without the mod. Install the DLL to add live tracking to the web map or a local copy of Atlas. Run the browser on the same computer as the game. In-game testing on Apple silicon used a diagnostic build with ARM64 MelonLoader 0.7.4-ci.2606. Windows, Intel Mac, CrossOver and the offline package have not been verified in-game for this game build.

[**Download the Live ZIP**](https://github.com/fadedDexofan/dargroth-atlas/releases/download/live-v1.0.0/Dargroth-Live-1.0.0.zip) · [SHA-256](https://github.com/fadedDexofan/dargroth-atlas/releases/download/live-v1.0.0/Dargroth-Live-1.0.0.zip.sha256) · [Instructions in Russian](https://github.com/fadedDexofan/dargroth-atlas/blob/main/README.ru.md)

Choose `Dargroth-Live-1.0.0.zip` under Assets. Extract it and check for `Mods/Dargroth.Live.dll`. GitHub’s “Source code” archives require a build.

The public ZIP includes the mod and its connection page. The MIT license covers original Atlas code only. If you build the offline map, keep its `Map` and `World` folders private unless you have permission to distribute the game data, models and textures. See `LICENSE` and `NOTICE.txt` in the package.

## Install the mod

1. Close the game. Install MelonLoader for the architecture of the game process. Use the platform guidance below. Locate the `Mods` and `UserData` folders used by that installation.
2. Copy `Mods/Dargroth.Live.dll` into the game’s `Mods` folder.
3. If you built the offline package, copy `Map` and `World` from the package’s `UserData/DargrothAtlas` into the same directory in the game folder. Create missing folders. Keep other mods and settings.
4. Start the game and load a character.

**Apple silicon:** Use the [ARM64 MelonLoader nightly from the tested build](https://github.com/LavaGang/MelonLoader/actions/runs/36804000790). GitHub may require you to sign in to download the artifact. On the tested Steam/NotProton setup, native mode alone did not load MelonLoader: a custom game-local launch wrapper was also needed to keep the loader environment variables and start the ARM64 executable. The workaround is not distributed with Live, and a fresh NotProton installation has not been verified. Do not use the x86_64 Mac loader with the native ARM64 game. Check that MelonLoader starts before installing the mod.

**Other platforms:** Follow the usual [MelonLoader installation instructions](https://melonwiki.xyz/#/README) for your platform. This is the loader setup route, not a claim that Live has been verified there.

## Connect a map

On the [web map](https://fadeddexofan.github.io/dargroth-atlas/) or your local Atlas, choose **Layers → Connect to Live**. Check **Map address** on the mod page. Atlas fills it in for you. Select **Connect and open the map** and allow the new tab. Check your hero and tier, then move a few steps. Keep the mod page open and choose **Disconnect** there to stop updates.

You can also open the [mod page](http://127.0.0.1:19747/connect.html?lang=en) directly. It defaults to the official website. To connect a local copy, start it first with `mise run dev` and enter `http://127.0.0.1:8080/`. Custom addresses must use HTTP with `127.0.0.1` or `localhost` and a port from 1024 to 65535 except 19747. Include the path if you serve Atlas in a subdirectory. Leave out query strings and fragments such as `?lang=en` or `#plan=…`. Only connect a local site you trust with your game data.

If the map does not respond, check whether the new tab loaded. Use **Cancel** on the connection page to change the address. **Use GitHub Pages** restores the public map. If a session ends, choose **Layers → Reconnect** and confirm the connection on the mod page.

The connected tab keeps manual progress, notes and trails for the session. Before reconnecting or closing the tab, select **Guide → My builds → Download backup**. When the same hero appears in the new tab, select **Restore backup** in **My builds**. Keep the backup private.

**Installed the offline package?** Open the [offline map](http://127.0.0.1:19747/) to follow your hero directly. The mod serves it without Python or a separate browser tab. This map saves progress in the browser between sessions.

## Use Live

- **Follow your character.** Turn on **Follow**. Drag the map to inspect another room. Select the hero to centre the map again.
- **Bring in a plan.** Load a character of the same class. On the website choose **Share → Open in Live**. The plan includes the build and route. Notes, trails and private progress stay with the original profile.
- **Find creatures or loot.** In **Layers**, turn off **Fewer spoilers**. Enable **Live · Living creatures**, **Live · Ground items** or **Live · Container loot**. Give the first scan time to finish. Only the loaded tier supplies observations.
- **Check the scenery.** On tier I, search for `205877`, open **3D** and check **View and controls** for **Game environment**. The rooms come from the level files. Movable objects, lighting and surfaces may differ in your run.

A creature can move between updates. Its marker does not tell you whether it is hostile. An open lid does not prove a container is empty. **Contents unknown** means the mod could not read the list. A chest can also require a skill before you can take its contents. See [loot coverage](https://github.com/fadedDexofan/dargroth-atlas/blob/main/docs/LOOT.md).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The map opens in planner mode | Select **Layers → Connect to Live** in the planner and confirm in the local prompt. |
| The new tab does not connect | Keep the prompt open, allow pop-ups from 127.0.0.1, and retry in the same browser. Refresh the map and check that MelonLoader loaded Live 1.0.0. The map has its own version number. |
| The local link will not open | Check that MelonLoader loaded the mod. Look for `Dargroth` in `MelonLoader/Latest.log` and check whether another program uses port `19747`. |
| The map is waiting for the hero | Load a character and wait for the tier to finish loading. |
| Some layers are missing | Check **Fewer spoilers** and the individual Live switches. Objects outside the game registry may never appear. |
| The offline map opens the connection prompt instead | Check that `Map/manifest.sha256` and `Map/index.html` are present. Install the entire `Map` folder and DLL from the same archive. |
| The offline map lacks textures | Check that `index.json` and the matching `.bin` files are directly inside `World`. Reopen 3D. |

The local server listens on this computer only. Other programs on the computer may read its state. Keep logs and backups private. [Timing diagnostics](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/TESTING.md#measure-the-update-callback) are disabled in release builds.

## Update or uninstall

Close the game first. Replace or remove `Mods/Dargroth.Live.dll`. If you installed the offline package, update or remove both `Map` and `World` under `UserData/DargrothAtlas`. Leave other mods, settings and saves intact.

## Build from source

For the full local map, use `git clone https://github.com/fadedDexofan/dargroth-atlas.git`. The source ZIP omits game data and screenshots.

Install [mise](https://mise.jdx.dev/getting-started.html) and the [.NET 8 SDK](https://dotnet.microsoft.com/download). Open a terminal in the Atlas source folder containing `start.py`. Find the game’s `Managed` directory. It must contain both `Assembly-CSharp.dll` and `UnityEngine.CoreModule.dll`. Leave those files in the game directory.

Review `.mise.toml` and install the pinned tools and dependencies. The Live build compiles the map and the connection page embedded in the mod.

```sh
mise trust
mise install
mise run setup
```

On macOS, locate `sid.app` and use **Show Package Contents** to find the directory. Substitute the actual path.

```sh
mise run live:build -- --managed "/path/to/sid.app/Contents/Resources/Data/Managed"
```

On Windows, find the game folder whose name ends in `_Data`. Replace the example path with its `Managed` subfolder.

```powershell
mise run live:build -- --managed "C:\Games\sid_Data\Managed"
```

The first build needs access to NuGet. Extract `dist/Dargroth-Live-1.0.0.zip`. To include the map for offline play, append `--world web/data/v0.4/world` to the build command and extract the archive ending in `-offline.zip` instead. Both packages use the same DLL.
