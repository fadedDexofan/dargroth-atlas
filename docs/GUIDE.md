# Dargroth Atlas for Spark in the Dark 0.4

[Open the map](https://fadeddexofan.github.io/dargroth-atlas/) · [Russian interface](https://fadeddexofan.github.io/dargroth-atlas/?lang=ru) · [Install Live](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/INSTALL.md)

[Start a run](#start-a-run) · [Search](#find-an-item-or-a-passage) · [Rest and water](#find-a-bed-or-water) · [Chest contents](#find-containers-by-contents) · [2.5D](#read-the-relief-diagram) · [3D](#explore-in-3d) · [Builds](#plan-a-build) · [Backups](#share-a-plan-or-move-progress) · [Live](#follow-a-character-in-live)

The header and **Guide** show the Atlas version and the game build used to check the map. Connecting Live leaves these labels unchanged. Check your installed game version separately.

Select **?** in the header or press **?** on the 2D map to open help. In **Guide**, **Terrain settings** and **View and controls**, the same button opens the relevant section. Close help with **Esc**, **×** or a click outside the window to return to what you were doing. In **Guide**, **Character** and **Collections**, focus a tab and use the arrow keys to switch sections.

In the planner, open **? → Offline access and updates**. **Available offline** means the browser has saved a copy of the base map. If an update fails, the saved copy may be older than the map you see online. You may still need a connection to load 3D rooms. When the connection drops, look for a gold dot on **?**.

Select the version in the header or **Guide** to open **Map updates**. The web map remembers the last version you saw in this browser. Updates appear once on your next regular visit. Opening a shared plan or connecting through Live takes you straight to the map. If your browser blocks storage, you can still open the notes yourself.

Use **×** or **Esc** to close a window. You can also click the dimmed area around Map updates, Search, Collections, Guide, Character or Share. If you open Map updates from Guide, closing it takes you back to Guide. The Runs window stays open when you click outside so you can finish entering a name.

## Start a run

Choose a class at the top of the map. To play the same class again, open **Runs**, enter a name you haven’t used for this class and choose whether to copy the build without its progress. Select **Create**. The button now shows the name of your run.

Select a step in **Route** to see the destination. On a phone, tap the current task under the map to expand the list. Check a step when you finish it. In **Character → Route**, select the name to see the destination or use ↑ and ↓ to reorder steps. Each check stays with its objective.

In **Guide → Walkthrough**, choose a tier. Select a step title for instructions or **Show on map** to go straight to the destination. Neither action checks off the step. When you finish a step, expand it and select **Complete step**. Use **Mark incomplete** to undo it. Follow a prerequisite to find its location. Notes and items with known locations have their own links. With **Fewer spoilers** on, some steps and links stay hidden.

**Next objective** finds the first unfinished step on this tier whose prerequisite steps are complete. Check notes and conversation outcomes separately. The atlas cannot tell which doors are open in your run.

In instructions, italic text highlights books and notes. Other highlighted words identify characters, places, items, mechanisms and stats. Use **Locate entry** to find a required note. When tracking it manually, press its status to cycle through **Missing**, **Found** and **Read**. The status also changes in **Collections**.

## Find an item or a passage

To find a room, open **Search** and type its name as it appears on the map. Try `Great hall` on tier I. Choose **All types** to include places and route steps. Select a place to centre the map on it. Select a step to make it your current objective. Neither action marks a step complete. With **Fewer spoilers** on, these results stay hidden.

Select the compass to turn the plan north. If you zoomed in, you’ll keep that zoom level. Select **Full tier** (the four corners) to fit the whole tier on screen.

To look up a specific marker, try the chest near the camp.

1. Select the magnifying glass or press `/`. Search by name, ID or Unity object name. Enter `#205877` to match the full ID. Without `#`, a partial number works too. Search starts on the current tier. Choose **All tiers** to widen it. If the only matches are on other tiers, **Search all tiers** keeps your text and type filter. Turn off **Layers → Fewer spoilers** to reveal hidden items.
2. Choose **Show on map**. If there is one match, you can also press **Enter** in the search field. Zoom in to inspect the room. Dashed outlines indicate possible locations. A number next to a dot groups nearby markers. Use the arrows on the card to move between them.
3. Select **3D**. If you selected a container, the camera aims at the chest or compartment. Click its body or the pin above it to open the card. A drawer and the door next to it can have separate cards. The models show where to look. Contents and availability depend on the run.
4. Select **2.5D** at the top of the map or 3D viewer to see the room in relief. Drag to rotate and scroll to zoom. Hold Shift or toggle the four-arrow button to pan. On a phone, use two fingers to pan and zoom.
5. Lower the Y cutoff in the view controls until the lower passage appears. Heights are in metres before vertical exaggeration. Route heights are approximate. Select a point and return to the map to see its location in 2D.

Use **Layers** to filter by height, hide furniture, disable automatic item markers or export a PNG. Choose **All heights** to see route numbers and place names again. **Fewer spoilers** hides place names and furniture. The furniture switch is available on **Floor plan** and **Plan + walkable areas**. The map remembers your choices when you switch back.

To leave a note, select **Marker** and a location. Select your pin again to edit it.

On tier IV, search for `548062` to find the rope near the lift in the Great Librarium. The other end is `302807`. The 0.4.0.3 scene is configured with this rope already attached for a new run. An existing save can keep its previous state.

## Find a bed or water

Open **Rest, water and hazards** in **Layers** (2D) or **Terrain settings** (2.5D). Turn off **Fewer spoilers** to see these layers. You can select a bed or tap even with **Markers** off.

- **Safe rest with doors closed** marks beds with green circles. Select one and follow **Close for safe rest** to each door. Close all of them in the game. On tier II, try `#273279` to find a bed with two doors. A lit lamp alone does not make a bed safe.
- **Risky rest** marks beds with orange triangles. There’s always a risk at these beds. Shading shows the room when its outline is known.
- **Water taps** marks reservoirs with blue drops. Bring an empty flask. If the handle is missing, search nearby containers. On tier I, search for `#247129` or its handle `#246273` to find the same tap.

**Curses at the start of a run** marks locations with crosses. The range of each curse is unknown, and a curse may have lifted in your save. **Secret rooms** shades known floor tiles in purple. Turn on **Secret doors** separately to find entrances.

## Find containers by contents

Open **Map search → Scene items**. Search across **All tiers** or stay on one tier. Item names in the game's translations and internal item keys work. Search for `ring_teralixor` to find tier III box 328598. At tier I point 205877 the scene lists one grindstone and five bolts. Switch to **2.5D** or **3D** to see the same list. **Fewer spoilers** hides the filter and contents.

**Scene items** lists the starting loot in the level files. A count such as ×5 means five of the same item. For example, search for `item_coin` across all tiers to find 16 containers. The contents can change during play. A container without a list may still have loot.

**Possible loot** appears on tier II chest `324474`. Search for **Silent Punisher** to find it. The level lists nine items. The game can narrow the selection based on your character.

In Live, **Scene items** still searches the level files. Use **Live · Container loot** to search the latest game data. When the mod can match the container, its reading takes priority in the card. **Empty** means the mod found no items. **Contents unknown** means it could not read the list.

## Read the relief diagram

On the 2D plan, enable **Layers → Hatch outside walkable areas**. Hatching starts where the game’s navigation mesh ends. **All heights** combines stacked floors, so choose one height range to check a particular passage. A closed door can still block a clear path.

On tier I, search for `#308259` and switch to **2.5D**. The Great Bell hangs above an open shaft. Its switch is beside the support at `#352892`.

Blue surfaces are below the main floor. The diagram omits hidden platforms used to position creatures. The room beneath the storehouse and the lower tower floor remain visible. A gap in the diagram does not establish that the character can jump or fall through it.

The 2.5D view adds height to the floor plan. It uses WebGL 2 when the browser
offers hardware acceleration. If acceleration is unavailable or the graphics
context is lost, the map switches to software rendering. The controls stay the same.

Select a step in **Route**, then switch to **2.5D** to read its instructions alongside the map. If you pan away, use **Current objective** to return.

**Furniture** shows simplified chests, cabinet
sections and other furnishings. Decorative stacks of crates are omitted. With
markers enabled, tap a container icon, its visible line or the exposed part of
the corresponding model. With a group selected, use the counter to cycle
through its items. Tapping empty terrain still gives the coordinates.

In 2.5D, an orange star marks a personal note. When notes are close together, the number
beside the star tells you how many are there. Select the group, then use the
counter at the bottom to read each note. Zoom in to separate nearby pins.
When you drag the map, pins move with the floor plan. A pin may shift to clear
another marker, a control or the edge of the screen. Route numbers and game
markers stay separate from your notes.

Use the same switch in each view to move between **2D** (plan), **2.5D**
(relief) and **3D** (camera). Select a marker to keep it in focus when
switching. Use the comparison button on a linked object to see both points.
**Full tier** fits the plan or relief to the screen. With **Show items on zoom**, item markers
appear as the scale reaches six screen pixels per metre at the focus distance.
Tall cabinets are drawn just below wall height in 2.5D. For their actual proportions, open 3D and choose **No cutoff** in **View and controls**.

## Trace an interaction

In **Layers**, choose **Secret doors**, **Mechanisms**, **Passages** or **Interaction points**.
Search for `181506` on tier I. Open the door card and follow **Opens together**
to see the second panel. A distance on a link is the straight line between the
two objects. Walls and changes of floor can make the actual walk longer.

Use **Compare in relief** to frame A and B together. Choose another linked point from the list or select B to visit it. The compass and signed elevation change are relative to A. Vertical exaggeration only affects the drawing.

In **3D**, open **View and controls**. Keep **Markers** on and use **Highlight
interactions**, **Secret doors** and **Traps** to choose what to see. A coloured
outline follows a scene collider. Click the outline or its marker. Objects
without usable bounds have a marker only.

**Layers** shares your choices across the map, Relief and 3D. A dash in a
category means some of its layers are on. Open the layer list to select them
individually. **Markers** hides regular pins and remembers the layer selection. The rest, water and hazard layers have their own switches.
**Show items on zoom** marks close-range layers with a check and **On zoom**. Clear the check to hide that layer at every distance. Check it again to see it even in the whole-tier view. In 3D, pick a numbered group with a dot
and press the counter in the card to browse the other objects. In Walk mode,
walls can obscure nearby objects.

**Creatures and call zones** is off by default. On the flat map, **Creature
locations** and **Creature call zones** are separate layers.
A call zone can draw creatures from several starting positions. Follow the links
in its card to see which ones. Locations are taken from the level before a run.
They cannot tell you which creatures survived generation or where they moved.
Enable **Live · Living creatures** with the companion to see current observations.

## Look up a creature

Open **Collections → Bestiary**. Search by name, health or immunity. Select **Mark** when you study a creature. Live shows the game’s kill count and study status when available.

Choose **Locations** on the **Bile Matriarch** card. The map lists 11 possible locations. Select **Tier 1** to narrow the list to one, then choose **Show on map**. Use **← Locations** to return to the same row and **← Bestiary** to return to the card.

Editing the name switches to map search. It keeps your tier filter and includes related creatures. Markers opened from search no longer have a **← Locations** button. Choose **All tiers** and search for `Spider` to see all 452 spider locations.

Locations come from the level before a run. The creature may move or never appear. **Initially inactive** means the creature is switched off in the level file. We don’t know if it can appear there during a run. **Fewer spoilers** hides these links. Rats and prisoners have positions but no journal stats. Skeletons have stats but no confirmed starting positions.

## Explore in 3D

Open **3D** from the map or an object card. From the full plan, the camera starts near your current objective.

- **Fly** passes through walls. Press **L** for mouse look and **Esc** to release the cursor. Move with **WASD**, rise or descend with **E/Q** and hold **Shift** to accelerate. Change **Flight speed** in **View and controls**. On a phone, move with the joystick and drag with another finger to look around.
- Click the floor or the mini-map to move the camera. For a distant room, select it in **2D** or **2.5D** and switch to **3D**. Your character stays put.
- Opening **?** in **View and controls** stops the camera. Close help and press a movement key again to continue.
- High above the rooms in **Fly**, you may see the floor plan while the 3D overview loads. If the download fails, you can still see the floors and walls. Reopen **3D** to retry.
- Switching from **Fly** to **Orbit** keeps your selected point in focus. With no selection, aim at the room you want to inspect. If the centre of the screen points past the tier from high up, Atlas looks for a surface lower in the view.
- In **Orbit**, drag to rotate and scroll or pinch to zoom. Pan with the right mouse button, two fingers or WASD. Zoom all the way out to frame the tier. Click a room and zoom in to inspect it. The first time you zoom out, the browser downloads about 1.9 MB for that tier. At a distance, the map simplifies walls and furniture and lights the whole floor. Move closer to see the original surfaces and lamp light.
- Open **View and controls → Height cutoff** to see the current cut in metres. **Auto** opens up rooms in Orbit. In Fly, it cuts away the tops of rooms when you look down from above 4 m. At 16 m and higher the cut stays in place as you turn towards the horizon.
- Choose **Manual** to keep the current cut and adjust it with the slider. Choose **No cutoff** to see the full height of the scene. Changing cameras keeps that setting until you leave 3D.
- **Walk** follows the floor. If you select a rope, ladder or grate, the camera starts on the landing when the game specifies one. The pin stays on the object. Moving the camera leaves your character in place.
- Select a pin to open its card. The objective button takes you to the current step. **2D** returns to the plan. In Live, use the hero button in **View and controls** to find your character.

The viewer needs WebGL 2 and browser support for gzip. The browser loads 3D scenery as you explore. **Simplified geometry** means the map is using a reconstruction in that area. Cached rooms can disappear when the browser frees up space. For all four tiers without a network connection, use the optional offline package.

On tier I, open **Walkthrough → 10 · Astral Collider**. The entrance grate can change between runs. In 2.5D and 3D, the large inset marks the capsule and the three smaller ones mark its consoles. They show the space each object occupies. In Orbit, selecting a container shows the height of its centre. Select the floor to read the height of that spot instead.

## Check rendering speed

Turn on **Show FPS and renderer** in **Map layers**, **Terrain settings** or **View and controls**. The setting applies to all three views in this browser. The public site and Live save it separately.

Wait for the scene to load. Atlas briefly redraws the same view to measure FPS at rest. Pan or turn for a few seconds to measure movement. **Ⅱ** marks the last reading when the view stops changing. To test another position, turn the counter off and on again.

| View | Renderer | What the counter measures |
| --- | --- | --- |
| 2D | Canvas 2D | Redraws of the plan |
| 2.5D | WebGL 2 or Rust · WASM on the CPU | Redraws of the relief |
| 3D | WebGL 2 | Scene draws. Moving a marker alone does not count. |

The engine label shows which code handles calculations. All three views can use Rust/WASM to place markers. In 3D it also selects visible geometry, switches detail levels and checks which object you tapped. FPS here measures the browser view. The game has its own frame rate.

## Plan a build

In **Character**, choose up to three regular traits. Nerves of Steel and Marked by Darkness conflict. Enter counters manually without Live. In **Grimoires**, pick one outcome per book to plan your build. Pick it again to clear it. These traits have separate slots. If the book has a known location, **Go to route step** takes you there and makes that step your current objective.

Open **Skills** to set a target level next to a skill. A check mark in the menu means you’ve reached that level. Select **No target** to clear the goal. Perks have no level selector. With Live, the bar shows progress toward the next level.

**Attributes** shows the five starting values for your class. With Live, the large number is the current value. Base and maximum appear below it. A dash means the game did not supply a value. Select a star to pin a stat to the map. Select the pinned stat to return to its card. Press **Esc** to return to the pin. If you removed it, focus moves to a nearby pin or to **Character**.

If **Character** reports a storage error, your last change did not take effect. Allow the browser to store site data or free up space, then try again. Back up your runs before clearing site data.

Open **Guide → Calculator**. Pick the armor and the tier where you found it. Enter the weight of everything else under **Other weight**. The [calculator](MECHANICS.md) includes armor weight automatically.

On a phone, expand **Character and run settings** to change base health, the tier for Darkness, difficulty or bonuses. Select **Show results** to jump to the comparison.

Select **Save build**, adjust the inputs and pick the saved build under **Compare with**. The armor table appears when either build has armor. A signed number beside a stat shows how much it changed. Higher overload and faster Darkness gain are penalties. **Never** means Darkness won’t reach 80% under the selected conditions.

To use a saved build, open **Guide → My builds** and select **Apply**. Check the class and run in the prompt. Once you confirm, **Calculator** shows the new stats. Your notes and progress stay with the run. If two builds share a name, their numbers in **My builds** match those in **Compare with**. The saved names stay the same.

In **Guide → Items**, change **Armor** to **All items**. Search with the in-game name in any of 14 languages. Use English for the eight missing Hungarian names. If names repeat, compare armor weight and defense or use the item key. The outline of a breastplate stands in for a missing armor icon.

The guide and your item list show known sizes and weights. For example, a grindstone can weigh 0.15 or 0.2. A weight of 0 means the item adds no weight. If the card omits the weight, check your inventory in the game.

When the guide lists two sizes, the item’s markers show which size you might find. For example, search for `ancient_shield_old`. On tier I, the **Worn Ancient Shield** at #219010 is size L and the one at #237414 is size M. Either spot can be empty in your run.

Try `item_coin` and choose **Locations**. You’ll see 16 containers and four loose coins. **Loose item** means the item is outside a container. You might find a different item or nothing at that spot. The **Scene items** filter in map search lists only the contents of containers.

Search for `Pouch` and choose **Locations** to see 18 places where a pouch can appear. An empty pouch may disappear during play. On the `Water` card, **Locations** lists nine reservoir taps. Bring an empty flask. If the tap handle is missing, check nearby containers.

To find a key, try `key_mechanics`. Open **Locations** and choose a row by tier, coordinates or ID. A note or key can be on a body, in a container or out in the open. **Possible loot** means you might not find it there. With **Fewer spoilers** on, the guide hides locations.

- For several locations, use **← Locations** on the marker card to return to the same row. Press **Esc** in the list to return to the item.
- For a single location, **On map** shows the tier and opens the marker directly. **Possible loot** opens the same way. Use **← Items** or **← Item list** to return to the search or checklist.
- For a grimoire, **Go to route step** selects the step where you can find the book. It leaves the step unchecked unless you have already completed it.

Select **Add to list** on an item card, then open the **Item list** tab in **Guide**. It includes marked items, armor used in the calculator and selected grimoires. Select **Missing only** to hide the ones you have. Live recognizes rings, talismans, artifacts, some potions and grimoires. Mark other items yourself.

## Collections and story

Click a collection entry’s status to cycle through **Missing**, **Found** and **Read**. The walkthrough uses those marks too. Some texts appear randomly. Notes with a known location link to the map unless **Fewer spoilers** is enabled. For text `#303` on tier III, check marker `#332421`. A Krael may be carrying the diary and can move away from that spot.

Under **Collections → Texts**, type the exact ID shown on a card, such as `#1017`, to find that entry. With the keyboard, press **Space** on a status to change it. Focus stays on that entry. Press **Enter** on **Show on map** to move to the note’s card. Press **Esc** to return focus to the **Collections** button.

Record conversation outcomes separately from step completion. For additional requirements, open the step from the route panel.

<details>
<summary>Dialogue requirements and the tier IV reward</summary>

- For Aygred, any one page from the **Diary of the Adept of the Four Towers** counts. Expand the diary to see the nine page IDs. Mark the page you found.
- For Avallor, check whether the pedestal blessing is active and whether you have all six parts of **Avallor’s Covenant**.
- For Teralixor, find the **Chief Architect's Records** (note 3007) and read all three volumes of **The Great Engineer**.
- Before speaking to the Three-Headed One, read **Forbidden Archive** or **The Last Copy** for an extra reply. **Three Voices** opens a separate topic.
- If Aygred cursed your character, return Grallion before claiming the five-book reward. This removes the curse and keeps the reward choice open.

</details>

## Share a plan or move progress

A plan includes your class, goals, step order, pinned stats, calculator settings and shopping list. On the website, use **Share → Copy link**. For local copies, use **Export plan** and send the file. The recipient can use **Share → Import plan**. Confirming replaces the plan and keeps progress and notes. Use the latest release on both devices.

To switch devices, use **Guide → My builds → Download backup**. Restore the backup in the new browser. Restore replaces matching entries. If the backup includes saved builds, it replaces the entire build list. This private file includes notes and trails across local profiles. Back up each address separately before clearing browser data. Game saves are separate.

If the browser cannot read a saved build, you can still use the others. Saving and deleting are locked to protect the original list. Download a copy of the readable entries first, then restore a complete backup if you have one. Restoring a partial list replaces your builds with the ones in that list. If none of the builds can be read, the backup omits the list. Restoring it keeps the builds already on the device.

## Find light

Open **Layers**. The three light filters distinguish sources that start lit, lights that require an action and sources with an unknown starting state. Select the number beside a filter to jump between locations. Open a lamp card for its switch coordinates where known. Some fires burn only during rest. The starting state can differ from your current run.

## Follow a character in Live

Run the game and browser on the same computer. With [Live 1.0.0](https://github.com/fadedDexofan/dargroth-atlas/releases/download/live-v1.0.0/Dargroth-Live-1.0.0.zip) installed, choose **Layers → Connect to Live** on the website or a local copy of Atlas. Check **Map address** and select **Connect and open the map**. Keep both tabs open: the mod page shares the game, and the new tab shows the map. Choose **Disconnect** on the mod page to stop sharing. If the local mod page won’t open, use your browser’s Back button and check that the game is running with Live. To try a different address while waiting for a map, choose **Cancel** on the mod page.

Select **LIVE · Tier** on the map for health, stamina and run stats. Use **Center hero** beside the map controls to jump to the hero once. Turn on **Follow** in Layers to keep following.

Each connected tab keeps its own copy of your progress. If the connection drops and **Download backup** is available in **Layers**, save a copy before choosing **Reconnect**. Then confirm the map address on the mod page. You can also use **Guide → My builds → Download backup** before closing a connected tab. The download includes the notes, trails and checked steps of every hero in that tab. When the same hero appears again, choose **Restore backup** in **My builds**. A plan link from the website opens the planner and cannot establish a Live connection. If you installed the offline package, the [offline map](http://127.0.0.1:19747/) connects directly and keeps progress in your browser between sessions.

**Layers → Live · Living creatures** shows the last positions observed in the active scene. **Creature locations** and **Creature call zones** remain independent. A creature can move, disappear or be absent from the registry. The sampler does not determine hostility. Turn off all Live layers or use **Fewer spoilers** to stop scene requests.

Choose **Layers → Live · Ground items** or **Live · Container loot**. Search for an item to find it in the loaded scene. Select a container to check the quantities. A closed box can already contain items. An unreadable inventory differs from a known empty one. The registry may omit objects and some items require a skill or an event.

Each filter controls what you see. While either loot layer is on, the companion reads both sets of objects to distinguish loose items from stored ones. Turn both off or enable **Fewer spoilers** to stop requesting inventories. The map clears these results when you switch heroes or disconnect. Loot stays out of links and backups.

The hero button centres the map on your character. **Follow** keeps the character centred until you drag the map or select a step. Automatic tier switching tracks floor changes. The arrow shows character rotation, which can differ from camera direction. By default **Recent trail** fades movement over two minutes and starts fresh when you switch heroes. In **Map layers**, choose **Whole trail** to see up to 6,000 recorded positions, including from a restored backup, or **No trail** to hide the line. **Clear trail** affects only the selected hero.

In **2D**, select a marker on your character’s tier. **From hero** shows its compass direction, straight-line distance and any difference in height. For example, **E · 5.0 m · ↓ 4.0 m** means the target lies east of you, four metres below. The distance includes height and ignores walls. The reading updates when you move or the mod reports a new position for the creature.

Purple dashed lines link Cartography entrances and exits. A dash indicates missing data and zero means an empty list. The hero marker disappears after 3.5 seconds without updates.

Game-derived marks can disappear after loading a save. Manual progress is keyed by hero ID. Reusing an ID can mix progress. Check supplies and run statistics in the corresponding tabs. Acquired and queued regular traits share three slots. Rest grants one trait. Planned targets cannot change the queue.
