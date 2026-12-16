# Check a Live session

These tests simulate a game session. They need no game installation or saves. Run them from the repository root with .NET SDK 8, Node 22, Python and [Playwright with Chromium](../CONTRIBUTING.md#checks).

```sh
mise run test:live
npm test -- tests/live-session.test.ts tests/map-layers.test.ts
python tests/live/sessions.py
python tests/live/web_session.py
python tests/live/map_recovery.py
```

Set `CHROMIUM` to use a specific browser executable. To test the offline map from another checkout, run `python tests/live/sessions.py --web /path/to/checkout/web`.

## What each test checks

**.NET** runs the mod’s loot sampler and serializer against simulated Unity objects. It reuses object IDs across tiers, scenes, two heroes, a replacement player object and a reload of the same hero. It checks the delay while a save loads, revision changes, missing inventory and a return from the menu. Moving a creature or renaming an item after a scan must leave the recorded snapshot intact.

The same command checks that the DLL can serve the connection page on its own. Temporary map files exercise manifest and file checks. On non-Windows systems the test also checks that symbolic links to files and directories are rejected.

**Node** delays and drops responses to check that a late reply cannot restore loot from a previous tier or session. It covers the eight combinations of ground items, containers and creatures, along with negative heights and the spoiler switch.

The [DLL checks](https://github.com/fadedDexofan/dargroth-atlas/tree/main/tests/live-package) read synthetic assembly metadata and reject extra resources, wrong versions, debug data and timing builds. Packaging runs the same checks on the compiled DLL.

**Chromium** intercepts requests in three separate tests.

- `map_recovery.py` checks recovery from an orphaned tab, a temporary server error and a closed connection. Reconnecting requires a new confirmation on the mod page.

- `sessions.py` follows two heroes across four tiers, interrupts the connection, reconnects and returns to the menu. Each hero keeps a separate trail. The 2D card updates the distance when the hero or a creature moves. Coordinate details stay open and retain keyboard focus. The distance disappears on a different tier or after a disconnect. The test holds the main thread for 2.2 seconds during a 3D visit. After the stall, the selected container must stay open and show fresh data. Taking the server offline must close the card and clear the Live layer. Private notes belong in backups. Shared plans exclude notes and hero IDs. Live container contents must stay out of plans, backups and browser storage.
- `web_session.py` connects the same simulated mod to GitHub Pages and two local maps, including one in a subdirectory. It checks the address before launch, requires a click to connect and verifies that only the selected tab and origin can receive updates. It checks loot, tier changes, disconnecting and closing the tab. Connected maps keep trails in session storage.

## What to verify in the game

Use the [installed mod](INSTALL.md#connect-a-map). Repeat the session with the public map and both local configurations. Suspend the connected tab, resume it and restart the game. Confirm that only the chosen tab sees the new session.

Test the latest build on the supported configuration with and without Cartography. Record the game, loader and architecture. Track Windows, Intel Mac and CrossOver separately until tested.

- Compare unopened containers, a loose pickup and the loaded scene after restoring a save. Record missing items separately from empty containers. See [loot verification](../docs/LOOT.md).
- Compare positions at a landmark, switch tiers, return to the menu and load a different character. Check that trails and goals stay separate.
- Compare the trait queue before and after rest, then reload the save.
- Verify the 15 automatic route steps in a real session. Twelve use HeroEvent names and three use signals from memory groups or the bell ringer’s note. Check notes, book returns and reward collection separately.
- Compare the calculator with equipped armor and temporary effects.

## Measure the update callback

The target is **1 ms or less at p95** for the mod’s update callback. Only an in-game measurement can verify it. Release builds leave timing off.

## Build a diagnostic DLL

Use **Spark in the Dark 0.4.0.3** (Unity Mono), [MelonLoader for the game process architecture](INSTALL.md#install-the-mod) and the .NET SDK. Close the game and keep a copy of your release DLL. Run the command for your system from the repository root. Replace the example path with your game’s `Managed` directory.

### macOS

```sh
managed="/path/to/sid.app/Contents/Resources/Data/Managed"
dotnet build companion/Dargroth.Live.csproj -c Release -t:Rebuild \
  -p:GameManaged="$managed" -p:DefineConstants=ATLAS_TIMING
```

### Windows PowerShell

```powershell
$managed = 'C:\Games\sid_Data\Managed'
dotnet build companion/Dargroth.Live.csproj -c Release -t:Rebuild "-p:GameManaged=$managed" -p:DefineConstants=ATLAS_TIMING
```

Copy `companion/bin/Release/net472/Dargroth.Live.dll` over `Mods/Dargroth.Live.dll`. This direct build omits the offline map digest. [Connect a map](INSTALL.md#connect-a-map) from the mod page using the website or a local copy started with `python3 start.py`. Keep just one map connected.

## Record comparable runs

Use an unmodified save. Keep the hardware, other mods, settings, frame cap and camera path the same for each comparison.

1. Load a tier and turn off **Fewer spoilers** in **Layers**. Leave all three Live layers off. Wait for one complete 600-update interval after loading. Record the next five consecutive `Atlas timings` lines in `MelonLoader/Latest.log`.
2. Repeat with **Ground items** alone, **Container loot** alone and both together. Repeat those four combinations with **Living creatures** enabled. After a change, allow three seconds for old requests to expire. Discard the interval containing the change and one full warm-up interval.
3. Repeat on all four tiers. Visit a busy room, pick up an item and check that the map updates. Record loading and hero switches separately from steady movement.
4. Keep each interval’s sample count, p50, p95, p99 and maximum for both groups. Compare each p95 with the target. Report the worst p99 and maximum, including failed runs. Do not average percentiles across intervals.
5. Close the game and restore your saved release DLL. To rebuild it, follow the [package instructions](INSTALL.md#build-from-source) without the timing flag. Keep saves, local paths and full logs private.

## Read the log

- `all` includes every MelonLoader update, even when Live returns immediately.
- `active` includes callbacks that poll the game or continue a scan. A line with `n=0` has no samples for that group.

The timer measures elapsed time inside the callback, including scheduling delays and garbage collection. Sorting and logging happen after the last sample. Measure whole-game frame times separately with and without the mod. The callback timer excludes browser rendering and background HTTP work.

While loot is requested, the scanner normally copies the save registry once a second. With creature tracking enabled it can scan twice a second. The scanner checks its 0.35 ms budget between objects. Copying the registry, inspecting a large container or comparing snapshots can take longer.

## Run the sampler without Unity

With .NET SDK 8 installed, run

```sh
mise run bench:live
```

The test warms up the real sampler and runs five groups of 100 scans. Each scan covers 5,000 simulated objects, including 800 loose items and 200 containers. Each timing sample covers one slice of a scan. The test cannot measure Unity component access, Mono execution, hero statistics or game frame times.
