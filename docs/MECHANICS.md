# Atlas calculations for Spark in the Dark 0.4

Use **Guide → Calculator** to compare builds. The [calculator](https://github.com/fadedDexofan/dargroth-atlas/blob/main/web/src/mechanics.js) uses class presets, item templates and rules from the 0.4 game files. The [tests](https://github.com/fadedDexofan/dargroth-atlas/blob/main/tests/mechanics.test.mjs) check the examples below. A comparison with a running game is still pending.

[Character](#character) · [Light and darkness](#light-and-darkness) · [Books and rest](#books-and-rest) · [Story checks](#story-checks) · [Armor](#armor)

## Character

The calculator starts with the selected class. It then applies manual adjustments, planned traits and chosen book outcomes. Live shows the actual character separately and uses current skill progress for training costs when available.

**Example.** With the default health base of 100 and no adjustments, a **Blacksmith** starts with 208 health, 31.62 stamina and a carry limit of 28. The base options come from `GetBaseHealthValue`. The calculator assumes 100 until you choose another value.

| Stat | Calculation |
| --- | --- |
| Health | `base + 12 × Constitution`. **Hardy** multiplies the result by 1.08. |
| Stamina | `10 + 2.3 × (0.6 × Constitution + 0.4 × Strength)`. Reading *Grallion* can reduce the result by 20% or 40%. |
| Maximum fatigue | `40 × Stamina` |
| Carry limit | `10 + 2 × Constitution` |
| Spare capacity | Carry limit minus cargo and armor weight |

**Overload** is zero within the carry limit. Above the limit, divide the limit by the total weight. A ratio of at least 0.85 gives level 1, a ratio from 0.70 up to but excluding 0.85 gives level 2, and a lower ratio gives level 3.

Advancing from skill level `L` to the next costs `70 + 30 × L` points. Add the cost of each level up to the target, then subtract points already earned. For example, going from level 1 to 3 with 10 points earned costs `100 + 130 − 10 = 220` more points. The planner stops at level 10.

## Light and darkness

Base vision is `3 + 0.35 × Perception` metres. Multiply it by 1.1 for **Marked by Darkness**, by 1.2 for **Gaze Beyond the Veil** or 1.1 for **Alien Sight**, and by 1.2 for invisibility. `Lamp.GetTargetRange` returns 6 in a passage. Elsewhere it takes the greater of vision and lamp radius. An intact lamp has radius 8 and a damaged one has radius 7.

Darkness capacity is `4 × Will`. **Marked by Darkness** reduces it by 10%. The base accumulation rate in `DarknessOverlay.Update` is `0.65 − 0.045 × Will`. Apply each relevant multiplier once.

| Condition | Rate multiplier |
| --- | --- |
| Difficulty | 0.8, 1 or 1.2 |
| Resistance | `1 − resistance percent / 100` |
| Cursed area | 10 |
| **Stone Listener** or **Whisper-Possessed** | 1.5 or 2, respectively |
| Tier I | 0.75 |
| Tier IV with the Beacon lit | 2/3 |

**Time to 80% darkness** is `0.8 × capacity / rate` seconds. This assumes uninterrupted accumulation starting from zero. A zero or negative rate never reaches that threshold.

### Ancient Beacon in 0.4.0.2

Lighting the Beacon can lift several curses. `HolyBeacon.DispelCursedLocations` first deactivates its linked cursed location, if any. The remaining locations in the scene are grouped by parent under the cursed location folder. The game sorts nonempty groups by the distance from the Beacon light to the nearest location in each group. It uses the closest point on the box collider, falling back to the location position. It clears every location in the nearest `ceil(group count / 3)` groups. With four eligible groups, the game clears the nearest two. There is no fixed radius to draw on the map. This rule comes from the Mono assembly and still needs an in-game check.

## Books and rest

`GrimoireCatalog.GetReadingResult` draws an integer uniformly from 0 through 25. Success requires a roll strictly below `Will + round(26 × bonus percent / 100)`. Ties round to the nearest even integer. Will 4 gives 4/26 without a bonus and 9/26 with a 20% bonus. The forecast applies to the next book after the selected effects.

The chance of avoiding an invasion applies only once the game schedules one. The healing multiplier applies to drinking an elixir. Combining **Bad Blood** and **Living Root** yields 47.5% of normal healing.

## Story checks

[Story rules](https://github.com/fadedDexofan/dargroth-atlas/blob/main/web/src/story.js) use text IDs from 0.4. Status 1 means acquired and 2 means read. These checks describe individual dialogue options. Completing a route step alone does not guarantee the outcome.

- `Inventory.IsKnownNote` requires reading note 1017. `AygredController.IsDeadBrotherDiaryFound` calls `HasDiaryId(11)`, so any entry in that group suffices.
- `AvallorController.ReadAboutAvallor` checks for an active blessing first, then `Inventory.HasTotalPoemSerie(3)`. Memory groups 2009, 2012 and 2015 correspond to `StandardReward`, `DoubleReward` and `SpecialReward` respectively. The last includes a ring. Conflicting groups leave the outcome unknown. For Aygred, 2030 and 2033 distinguish peace from a curse. The active effect is checked separately.
- `TeralixorController.HeroFoundArchitectRecords` checks note 3007. `HeroKnowsTeralixor` requires reading all of series 21. The game counts earlier possession of the key. Atlas does not display that check.
- `ThreeHeadedStatueController.KnowsForbiddenBooks` accepts a conversation already started or book 401 or 408 read. `KnowsThreeVoices` checks 419. Returning Grallion eventually sets `GrallionReturned` and removes `Aygred_curse`. The reward still requires all five books. `CanReceiveReward` checks that the books are sealed and the reward is unclaimed. Hints cover these conditions only.

## Armor

[Item data](https://github.com/fadedDexofan/dargroth-atlas/blob/main/web/data/v0.4/items.json) contains 110 named armor variants. Names may repeat. IDs refer to objects in build 0.4. The model follows `Armor.GenerateSpecs`, `Generator.ApplyRandomFactor`, `HandItem.GetQualityFactor` and `InitDurability`.

- Let `T` equal the generation tier minus one. Before random variation, protection is `(10 + 2T)` times 1, 1.7 or 2.4 according to type. Durability starts at 400, 600 or 800 times `(1 + 0.05T)`. Marked rare templates receive a 1.1 multiplier.
- For a base value `B`, the random adjustment ranges from `−round(B)/10` to `(round(B)−1)/10`. The endpoints are inclusive. A tier I light armor piece with default weight and full quality therefore has protection from 9.0 to 10.9. Weight and quality affect protection and durability differently.
- Wear, modifications, intermediate rounding in Unity and temporary bonuses can change the observed values. The item list shows tier I. Select another generation tier in the calculator.

The Blacksmith data includes three upgrade plans. Alchemy entries describe elixir effects. Recipe ingredients remain unverified.
