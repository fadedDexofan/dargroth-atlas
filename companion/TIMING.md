# Measuring Live update overhead

Use the current Spark in the Dark 0.4 Mono build, MelonLoader 0.7.3 and a .NET SDK. Build on your own computer using the game's Managed directory. From the repository root on macOS run

```sh
game="/path/to/sid.app"
dotnet build companion/Dargroth.Live.csproj -c Release \
  -p:GameManaged="$game/Contents/Resources/Data/Managed" \
  -p:DefineConstants=ATLAS_TIMING
```

On Windows, pass the full path to the game's Managed directory as `GameManaged`. With the game closed, replace only `Mods/Dargroth.Live.dll` with `companion/bin/Release/net472/Dargroth.Live.dll`. Use an unmodified save and the same settings, hardware, frame cap, camera path and other mods for every comparison.

1. Load a tier and open the local map. Enable neither loot layer. Wait for at least one entire 600-frame line after loading, then record five consecutive complete lines starting with `Atlas timings` in `MelonLoader/Latest.log`.
2. Repeat with ground items alone, container contents alone and both enabled. Allow three seconds for the previous request to expire when disabling both layers. After every switch discard the window containing the switch and one warm-up window.
3. Repeat on each tier. Include a busy room and a pickup. Check that the map updates. Time loading and hero switches separately from steady movement. Compare the same sections of the same route.
4. Compare p95 with the 1 ms target for each window. Report both groups, the count of samples and the worst p99 and maximum. Keep failed runs. Do not average percentiles or combine windows into a single percentile.
5. Restore a normal release DLL after measuring. Rebuild without the property using `dotnet build -t:Rebuild` and the same project, configuration and game path. Keep game saves, paths, personal data and full logs private.

**All** counts every MelonLoader update including early exits. **Active** counts callbacks that performed polling or continued a scan. The timer includes wall time spent inside the update, including wait time from scheduling or collection. Sorting and logging occur after the last sample. The timer does not cover the browser, background HTTP work or frame effects outside the callback. Compare whole-game frame times with and without the mod separately.

The scanner copies the current save registry at most once per second while a browser requests loot. It checks a 0.35 ms work budget between objects. Copying the registry, inspecting a single large container and comparing snapshots can exceed that interval. The budget is not an upper bound.

## Managed check without Unity

```sh
dotnet run --project tests/live -c Release -- --bench
```

This runs the real sampler and snapshot code against managed stand-ins. Five runs each measure 100 warmed scans of 5,000 registered objects, including 800 loose items and 200 containers. Each sample is one work slice. The fixture cannot reproduce Unity component access, Mono execution, hero statistics or a real game frame. Only the in-game procedure can verify the callback target.
