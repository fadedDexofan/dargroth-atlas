# Checks still needed in Spark in the Dark 0.4

## Devices and rendering

- Measure the same path in Safari on a physical iPhone and desktop browsers. Record model, OS, view, tier, camera position and renderer. Compare stationary readings with a continuous pan or turn. Keep the 60 FPS target open until measurements support it.
- Compare the same chest and stairs in 2D, 2.5D and 3D with identical layer settings. Check selected markers, camera controls and cut heights in both phone orientations.

## Map

- Compare the same rooms across runs. The scenes contain 751 item positions without an obvious random placement flag. Their persistence is unverified.
- Check cabinet compartments, shelves and chests in the game. Of 672 active container points without a random flag, 658 have reconstructed bodies or panels and 14 use existing housings. Several points can share a cabinet. Verify heights, clearances and camera angles.
- Compare overlapping stairways, door links and keys with the game. The planner shows direct references between objects and the order of objectives. It cannot determine whether a passage is open.
- Check call zones and possible creature positions across runs, including the effect of a blocked path. Only ten of the 39 hidden doors have an explicit paired reference in the export. Avoid inferring links for the others.

## Live

Test the latest build on macOS and Windows with MelonLoader 0.7.3, both with and without Cartography.

- Compare unopened containers, a loose pickup and the loaded scene after restoring a save. Record missing items separately from empty containers. See [loot verification](LOOT.md) and [update timing](../companion/TIMING.md).

- Compare positions at a landmark, switch tiers, return to the menu and load a different character. Check that trails and goals stay separate.
- Compare the trait queue before and after rest, then reload the save.
- Check notes, book returns and reward collection. Character events currently cover 15 of 47 route steps.
- Compare the calculator with equipped armor and temporary effects.

When [reporting a problem](https://github.com/fadedDexofan/dargroth-atlas/issues), include the game and Atlas versions, tier, landmark and steps to reproduce it. For interface issues, add the browser and a screenshot with private information removed.
