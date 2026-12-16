<p align="center">
  <strong>English</strong> ·
  <a href="README.ru.md">Русский</a>
</p>

[![Dargroth Atlas](.github/images/atlas.svg)](https://fadeddexofan.github.io/dargroth-atlas/?lang=en)

<p align="center">
  <a href="https://fadeddexofan.github.io/dargroth-atlas/?lang=en"><img src=".github/images/badges/atlas.svg" alt="Atlas 0.32.0"></a>
  <a href="docs/DATA.md"><img src=".github/images/badges/game.svg" alt="Game 0.4.0.3"></a>
  <a href="LICENSE"><img src=".github/images/badges/code.svg" alt="Code MIT"></a>
  <br>
  <a href="crates/README.md"><img src=".github/images/badges/rust.svg" alt="Rust 1.100.1"></a>
  <a href="crates/atlas-wasm"><img src=".github/images/badges/wasm.svg" alt="WebAssembly"></a>
  <a href="src"><img src=".github/images/badges/ts.svg" alt="TypeScript"></a>
  <a href="bench/README.md"><img src=".github/images/badges/webgl.svg" alt="WebGL 2"></a>
  <a href="companion"><img src=".github/images/badges/live.svg" alt="C# net472"></a>
  <a href="https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3"><img src=".github/images/badges/loader.svg" alt="MelonLoader 0.7.3"></a>
</p>

<div align="center">
  <a href="https://fadeddexofan.github.io/dargroth-atlas/?lang=en"><strong>Open the map</strong></a> ·
  <a href="#install-live">Install Live</a> ·
  <a href="docs/GUIDE.md">Player guide</a>
</div>

## Unofficial map for Spark in the Dark

Plan a run across all four tiers, follow the 47-step walkthrough or find a chest by its contents. Open the map on your phone or computer. You don’t need an account or a copy of the game.

<p>
  <a href=".github/images/map-en.png"><img src=".github/images/map-en.png" width="49%" alt="Tier I floor plan with the route from the Crimson Swords camp"></a>
  <a href=".github/images/room-en.png"><img src=".github/images/room-en.png" width="49%" alt="The 3D view of a chest with one grindstone and five bolts"></a>
</p>

## Try the map

1. On tier I, select **Search**, enter `205877` and select **Show on map**. The level files list a **Grindstone** and five **bolts** in this chest. Loot can vary between runs.
2. Switch to [**2.5D**](.github/images/volume-en.png) to see the room layout, then **3D** to look around. Select **2D** to return to the plan. The same point stays selected. 2.5D can run without graphics acceleration. 3D requires WebGL 2.
3. Open **Guide → Walkthrough**. Expand a step for instructions or select **Show on map**. When you finish, expand the step and select **Complete step**. To change the order, use the arrows in **Character → Route**.

To find a room or a route step, leave the search filter on **All types**. Try **Great hall** on tier I. Choose **All tiers** to search the whole map.

To check performance, turn on **Show FPS and renderer** in **Map layers** or in the 2.5D or 3D settings. The first reading comes from a short redraw test once the view loads. Pan or turn to measure movement. **Ⅱ** marks the last reading while the view is still. **WebGL 2** draws the 3D scene. **Rust/WASM** handles geometry and markers.

Want to avoid spoilers? Turn on **Layers → Fewer spoilers**. On phones, the collapsed Guide hides your current objective. Opening Guide can still reveal story details. Turn this setting off to see **Locations** on creature and item cards.

Select the **map version** in the header or in **Guide** to see what changed. The web map opens the update notes once when it detects a new version.

## Web map and Live

**Collections → Bestiary** shows 18 creatures with game icons, base health, night vision and immunities. Choose **Locations** on the Bile Matriarch card to see 11 places where it can appear. Filter by tier and jump to the map.

**Guide → Items → All items** lists 348 entries, including 110 armor pieces. Cards show known sizes and weights. Search for `item_coin` and choose **Locations** to see both containers and loose coins. For an item with a single location, select **On map** or **Possible loot**. Use the arrow on the marker card to return to your results.

**The web map** lets you compare routes, plan a build, keep notes and track collections. Search accepts item names in 14 game languages. Eight Hungarian names are missing from the game files. Use English for those items.

**Dargroth Live** is an optional MelonLoader mod. The public DLL works with the web map and local maps served by `start.py`. If you build the offline package, install the DLL, `Map` and `World` from that same archive. To play with the web map, install only the mod on the computer running the game. Your browser loads the map and 3D scenery from GitHub Pages.

| What you want to see | Map without Live | Map with Live |
| --- | --- | --- |
| Rooms and passages | 2D, 2.5D and textured 3D | The same views, with your hero on the map |
| Route and progress | Order the steps and mark them yourself | Follow the hero and their trail. The game can confirm 15 of 47 steps |
| Creatures | Possible starting locations and call zones | Also shows recently observed living creatures on the loaded tier |
| Loot | 745 containers and 18 pouches. 76 containers have starting item lists. The map also shows where loose items may appear | Loose items and container contents detected in your run |
| Character | Compare armor, traits and grimoires | See current stats and progress alongside your plan |

**Use a web plan in Live.** Load a character of the same class, then choose **Share → Open in Live** on the website. The link carries your build and route. Notes and progress stay with the original profile.

## Install Live

[**Download Live 1.0.0**](https://github.com/fadedDexofan/dargroth-atlas/releases/download/live-v1.0.0/Dargroth-Live-1.0.0.zip) · [SHA-256](https://github.com/fadedDexofan/dargroth-atlas/releases/download/live-v1.0.0/Dargroth-Live-1.0.0.zip.sha256) · [Release notes](https://github.com/fadedDexofan/dargroth-atlas/releases/tag/live-v1.0.0)

Live is an optional companion mod for **Dargroth Atlas 0.32.0** and **Spark in the Dark 0.4.0.3** (Unity Mono). The Atlas works without the mod. To add live tracking to the web map, install only the mod DLL. In-game testing on Apple silicon used a diagnostic build and an ARM64 MelonLoader nightly. Windows, Intel Mac and CrossOver have not been verified for this game build.

1. Close the game and install [MelonLoader for the architecture of the game process](companion/INSTALL.md#install-the-mod).
2. Extract the Live ZIP. Copy `Mods/Dargroth.Live.dll` into the game’s `Mods` folder.
3. Load a character. On the same computer, open the [web map](https://fadeddexofan.github.io/dargroth-atlas/?lang=en) or your local Atlas and choose **Layers → Connect to Live**.
4. On the page that opens, check **Map address** and select **Connect and open the map**. Keep both tabs open. The mod page shares the game; the new tab shows the map. Select **LIVE · Tier** on the map to see your character’s stats. **Fewer spoilers** hides creature and loot observations.

**Keep your progress.** Each connected Live tab keeps its own progress for the session. Before closing the tab or reconnecting, select **Guide → My builds → Download backup**. When the same hero appears in the new tab, choose **Restore backup** in **My builds**. Keep the file private.

Choose **Disconnect** on the mod page to stop updates. If the connection drops and **Download backup** is available in **Layers**, save a copy before choosing **Reconnect**. If the local mod page won’t open, go back to the map and check the game is running with Live.

[Troubleshooting and offline setup](companion/INSTALL.md) · [Build from source](companion/INSTALL.md#build-from-source)

## What the map can tell you

The rooms come from the level files. Doors, props and loot can change between runs. A missing list means the contents are unknown. Only a successful Live reading can confirm an empty container. Creature markers can lag behind movement and do not indicate hostility.

Progress is stored in your browser separately for each address. To run a local copy, [build and start the map](CONTRIBUTING.md#website), then open [localhost](http://127.0.0.1:8080/).

## Development

[Build and test Atlas](CONTRIBUTING.md) · [Renderer benchmarks](bench/README.md)

## License and game content

The [MIT license](LICENSE) covers the original code of Dargroth Atlas and Live. It excludes data files, screenshots, artwork, branding and guides. See the [library notices](web/NOTICE.txt) and [badge credits](.github/images/badges/NOTICES.md).

**Spark in the Dark** is a game by **Stellar Fish**. The game’s rights holders retain their rights to its content, including the models, textures, icons and text used here. Atlas cannot grant permission to redistribute game materials in `web/data/` or the optional `Map` and `World` folders. This is an independent fan project.

[Report a problem](https://github.com/fadedDexofan/dargroth-atlas/issues) · [Loot coverage](docs/LOOT.md) · [Formulas](docs/MECHANICS.md) · [Roadmap](docs/ROADMAP.md)
