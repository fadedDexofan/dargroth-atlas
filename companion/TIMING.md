# Measure the time Live spends in each game update

The target is **1 ms or less at p95** for the mod’s update callback. Only an in-game measurement can verify it. Release builds leave timing off.

## Build a diagnostic DLL

Use **Spark in the Dark 0.4.0.2** (Unity Mono), **MelonLoader 0.7.3** and the .NET SDK. Close the game and keep a copy of your release DLL. Run the command for your system from the repository root. Replace the example path with your game’s `Managed` directory.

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
dotnet run --project tests/live -c Release -- --bench
```

The test warms up the real sampler and runs five groups of 100 scans. Each scan covers 5,000 simulated objects, including 800 loose items and 200 containers. Each timing sample covers one slice of a scan. The test cannot measure Unity component access, Mono execution, hero statistics or game frame times.
