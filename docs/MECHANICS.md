# Atlas calculations for Spark in the Dark 0.4

The [model](../web/src/mechanics.js) uses class presets, item templates and rules recovered from the 0.4 build. The [tests](../tests/mechanics.test.mjs) cover the formulas. Results still need comparison with a running game.

## Character

The calculator starts with the selected class. It then applies manual adjustments, planned traits and chosen book outcomes. Live shows the actual character separately and uses current skill progress for training costs when available.

For a Blacksmith with no adjustments and a health base of 100, expect 208 health, 31.62 stamina and a weight limit of 28. Compare different bases with your save. The options come from `GetBaseHealthValue`. The default of 100 is an assumption.

- Health starts at `base + 12 × Constitution`. Hardy multiplies this by 1.08.
- Stamina is `10 + 2.3 × (0.6 × Constitution + 0.4 × Strength)`. Reading Grallion can reduce it by 20% or 40%. Maximum fatigue equals 40 times stamina.
- The weight limit is `10 + 2 × Constitution`. Armor adds to the cargo weight you entered. The overload thresholds use the ratio of the limit to total load, at 0.85 and 0.70.
- Advancing from skill level L costs `70 + 30 × L` points. Add the cost of each level up to the target and subtract points already earned. The planner stops at level 10.

## Light and darkness

Base vision is `3 + 0.35 × Perception`. The model applies the darkness mark, book effects and invisibility. `Lamp.GetTargetRange` returns 6 during a transition. Otherwise it takes the greater of vision and lamp radius. An intact lamp has radius 8 and a damaged one has radius 7.

Darkness capacity is `4 × Will`, multiplied by 0.9 with the mark. In `DarknessOverlay.Update` the base rate is `0.65 − 0.045 × Will`. Multiply by difficulty (0.8, 1 or 1.2), the fraction left after resistance, 10 in a cursed area and 1.5 or 2 for the relevant book effect. Tier I adds a factor of 0.75. Tier IV with the Beacon adds a factor of 2/3. The time estimate assumes uninterrupted accumulation from zero to 80% of capacity. A nonpositive rate never reaches that threshold.

### Ancient Beacon in 0.4.0.2

Lighting the Beacon can lift several curses. `HolyBeacon.DispelCursedLocations` first deactivates its linked cursed location, if any. The remaining locations in the scene are grouped by parent under the cursed location folder. The game sorts nonempty groups by the distance from the Beacon light to the nearest location in each group. It uses the closest point on the box collider, falling back to the location position. It clears every location in the nearest `ceil(group count / 3)` groups. Four eligible groups therefore clear two groups. There is no fixed radius to draw on the map. This rule comes from the Mono assembly and still needs an in-game check.

## Books and rest

`GrimoireCatalog.GetReadingResult` draws an integer uniformly from 0 through 25. Success requires a roll strictly below `Will + round(26 × bonus percent / 100)`. Ties round to the nearest even integer. Will 4 gives 4/26 without a bonus and 9/26 with a 20% bonus. The forecast applies to the next book after the selected effects.

The chance of avoiding an invasion applies only once the game schedules one. The healing multiplier applies to drinking an elixir. Combining Bad Blood and Living Root yields 47.5% of normal healing.

## Story checks

[Story rules](../web/src/story.js) use text IDs from 0.4. Status 1 means acquired and 2 means read.

- `Inventory.IsKnownNote` requires reading note 1017. `AygredController.IsDeadBrotherDiaryFound` calls `HasDiaryId(11)`, so any entry in that group suffices.
- `AvallorController.ReadAboutAvallor` checks for an active blessing first, then `Inventory.HasTotalPoemSerie(3)`. Memory groups 2009, 2012 and 2015 correspond to `StandardReward`, `DoubleReward` and `SpecialReward` respectively. The last includes a ring. Conflicting groups leave the outcome unknown. For Aygred, 2030 and 2033 distinguish peace from a curse. The active effect is checked separately.
- `TeralixorController.HeroFoundArchitectRecords` checks note 3007. `HeroKnowsTeralixor` requires reading all of series 21. Previous possession counts for the key. Atlas does not display that key state.
- `ThreeHeadedStatueController.KnowsForbiddenBooks` accepts a conversation already started or book 401 or 408 read. `KnowsThreeVoices` checks 419. Returning Grallion eventually sets `GrallionReturned` and removes `Aygred_curse`. The reward still requires all five books. `CanReceiveReward` checks that the books are sealed and the reward is unclaimed. Hints cover these conditions only.

## Armor

[Item data](../web/data/v0.4/items.json) contains 110 named armor variants. Names may repeat. IDs refer to objects in build 0.4. The model follows `Armor.GenerateSpecs`, `Generator.ApplyRandomFactor`, `HandItem.GetQualityFactor` and `InitDurability`.

- Let T equal the generation tier minus one. Before random variation, protection is `(10 + 2T)` times 1, 1.7 or 2.4 according to type. Durability starts at 400, 600 or 800 times `(1 + 0.05T)`. Marked rare templates receive a 1.1 multiplier.
- For a parameter B, the random adjustment ranges from `−round(B)/10` to `(round(B)−1)/10`. Weight and quality then apply. Protection and durability have separate ranges.
- Wear, modifications, intermediate rounding in Unity and temporary bonuses can change the observed values. The item list shows tier I. Select another generation tier in the calculator.

The Blacksmith data includes three upgrade plans. Alchemy entries describe elixir effects. Recipe ingredients remain unverified.
