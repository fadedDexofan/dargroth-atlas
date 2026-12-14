# Dargroth Atlas for Spark in the Dark 0.4

[Open the map](https://fadeddexofan.github.io/dargroth-atlas/) · [Russian interface](https://fadeddexofan.github.io/dargroth-atlas/?lang=ru) · [Install Live](https://github.com/fadedDexofan/dargroth-atlas/blob/main/companion/INSTALL.md)

The header shows the Atlas version and the game build used to check the map. You can also find them in **Guide**, including in narrow landscape windows. The game version stays the same when Live connects. It does not identify your installed build.

## Start a run

Choose a class at the top of the map. To play the same class again, open **Runs**, enter a name and choose whether to copy the build without its progress. Select **Create**. The button now shows the name of your run.

Select a step in **Route** to see the destination. On a phone, tap the current task under the map to expand the list. Check a step when you finish it. In **Character → Route**, select the name to see the destination or use ↑ and ↓ to reorder steps. Each check stays with its objective.

In **Guide → Walkthrough**, choose a tier. Select a step title for instructions or **Show on map** to go straight to the destination. Neither action checks off the step. Follow a prerequisite to find its location. Notes and items with known locations have their own links. With **Fewer spoilers** on, some steps and links stay hidden.

**Next objective** finds the first unfinished step on this tier whose prerequisite steps are complete. Check notes and conversation outcomes separately. The atlas cannot tell which doors are open in your run.

In instructions, italic text highlights books and notes. Other highlighted words identify characters, places, items, mechanisms and stats. Use **Show on map** next to a step or note to go there.

## Find an item or a passage

1. Select the magnifying glass or press `/`. Search by name, ID or Unity object name. Search starts on the current tier. Choose **All tiers** to widen it. Turn off **Layers → Fewer spoilers** to reveal hidden items.
2. Choose **Show on map** and zoom in. Dotted outlines indicate possible locations. A number next to a dot groups nearby markers. Use the arrows on the card to move between them.
3. Select **3D**. For a reconstructed container, the camera aims at the chest or compartment. Click its body or the pin above it to open the card. A drawer and the door next to it can have separate cards. The models show where to look. Contents and availability depend on the run.
4. Select **2.5D** at the top of the map or 3D viewer to see the room in relief. Drag to rotate and scroll to zoom. Hold Shift or toggle the four-arrow button to pan. On a phone, use two fingers to pan and zoom.
5. Lower the Y cutoff in the view controls until the lower passage appears. Heights are in metres before vertical exaggeration. Route heights are approximate. Select a point and return to the map to see its location in 2D.

Use **Layers** to hide furnishings, disable automatic item markers, filter by height or export a PNG. To leave a note, select the pin tool and a location. Select your pin again to edit it.

On tier IV, search for `548531` to find the rope near the lift in the Great Librarium. The other end is `303052`. In game version 0.4.0.2 the rope is already attached when you start a new run. An existing save can keep its previous state.

## Find containers by contents

Open **Map search → Containers with scene items**. Search across **All tiers** or stay on one tier. Item names in the game's translations and internal item keys work. Search for `ring_teralixor` to find tier III box 328587. At tier I point 205877 the scene lists one grindstone and five bolts. Follow the card into Relief or 3D to see the same list. **Fewer spoilers** hides the filter and contents.

**Scene items** lists the starting loot in the level files. A count such as ×5 means five of the same item. **Unidentified item** means we know how many items are in a slot but cannot name them. The contents can change during play.

In Live, **Containers with scene items** still searches the level files. Use **Live · Container loot** to search the latest game data. When the mod can match the container, its reading takes priority in the card. **Empty** means the mod found no items. **Contents unknown** means it could not read the list.

## Read the relief diagram

Blue surfaces are below the main floor. The diagram omits hidden platforms used to position creatures. The room beneath the storehouse and the lower tower floor remain visible. A gap in the diagram does not establish that the character can jump or fall through it.

The 2.5D view adds height to the floor plan. It uses WebGL 2 when the browser
offers hardware acceleration. If acceleration is unavailable or the graphics
context is lost, the map switches to software rendering. The controls stay the same.

**Furniture** shows simplified chests, cabinet
sections and other furnishings. Decorative stacks of crates are omitted. With
markers enabled, tap a container icon, its visible line or the exposed part of
the corresponding model. With a group selected, use the counter to cycle
through its items. Tapping empty terrain still gives the coordinates.

Use the same switch in each view to move between **2D** (plan), **2.5D**
(relief) and **3D** (camera). Select a marker to keep it in focus when
switching. Use the comparison button on a linked object to see both points.
**Full tier** fits the plan or relief to the screen. With **Show items on zoom**, item markers
appear as the scale reaches six screen pixels per metre at the focus distance.
Explicit layer choices still apply at any distance.

## Trace an interaction

In **Layers**, choose **Secret doors**, **Mechanisms**, **Passages** or **Interaction points**.
Try searching for `181506` on tier 1. Open the door card and follow **Opens together**
to see the second panel. A distance on a link is the straight line between the
two objects. Walls and changes of floor can make the actual walk longer.

Use **Compare in relief** to frame A and B together. Choose another linked point from the list or select B to visit it. The compass and signed elevation change are relative to A. Vertical exaggeration only affects the drawing.

In **3D**, open **View and controls**. Keep **Markers** on and use **Highlight
interactions**, **Secret doors** and **Traps** to choose what to see. A coloured
outline follows a scene collider. Click the outline or its marker. Objects
without usable bounds have a marker only.

**Layers** shares your choices across the map, Relief and 3D. A dash in a
category means some of its layers are on. Open the layer list to select them
individually. **Markers** hides the overlay and remembers the layer selection.
**Show items on zoom** adds items at close range. Select a layer explicitly
to keep it in the whole-tier view. In 3D, pick a numbered group with a dot
and press the counter in the card to browse the other objects. In Walk mode,
walls can obscure nearby objects.

**Creatures and call zones** is off by default. On the flat map, **Creature
locations**, **Creature call zones** and **Spawn points** are separate layers.
A call zone can draw creatures from several starting positions. Follow the links
in its card to see which ones. Locations are taken from the level before a run.
They cannot tell you which creatures survived generation or where they moved.
Enable **Live · Living creatures** with the companion to see current observations.

## Explore in 3D

Open **3D** from the map or an object card. With the whole tier in view, the camera starts near your current objective.

- **Fly** passes through walls. Press **L** for mouse look and **Esc** to release the cursor. Move with **WASD**, rise or descend with **E/Q** and hold **Shift** to accelerate. Change **Flight speed** in **View and controls**. On a phone, move with the joystick and drag with another finger to look around.
- Click the floor or the mini-map to move the camera. For a distant room, select it in **2D** or **2.5D** and switch to **3D**. Your character stays put.
- In **Orbit**, drag to rotate and scroll or pinch to zoom. Pan with the right mouse button, two fingers or WASD.
- **Walk** starts on the nearest reachable surface and follows the navigation mesh.
- Select a pin to open its card. The objective button takes you to the current step. **2D** returns to the plan. In Live, use the hero button in **View and controls** to find your character.

The website displays **Simplified geometry** near the Astral Collider on tier I, the Order altar and Avallor’s tomb on tier II, and beyond 323 m on either horizontal axis. Walls in these areas follow the relief contours.

The viewer uses procedural materials and reconstructed surfaces. WebGL 2 and browser gzip support are required. The website caches room data as you visit it. Offline access lasts until the browser evicts those files. The full offline package and Live include all four tiers.

## Check rendering speed

Turn on **Show FPS and renderer** in **Map layers**, **Terrain settings** or **View and controls**. The setting applies to all three views in this browser. The public site and Live save it separately.

Wait for the scene to load. The counter runs a short redraw test at the initial camera position. Pan or turn for a few seconds to measure movement separately. **Ⅱ** marks a saved reading when the view stops changing. Turn the counter off and on again to test the current position. The graphics API and calculation engine appear side by side. All three views use **Rust/WASM** to place markers. In 3D it also selects visible geometry, switches detail levels and checks which object you tapped. The plan uses **Canvas 2D**. Relief shows **WebGL 2** when available. **Rust · WASM** with **CPU** means the software renderer is drawing the relief. The 3D view uses **WebGL 2** and counts scene draws. Updating a marker alone does not count as a new 3D scene. The number describes this browser view, not the running game.

## Plan a build

In **Character**, choose up to three regular traits. Nerves of Steel and Marked by Darkness conflict. Enter counters manually without Live. Choose one desired outcome per grimoire. These traits have separate slots. Select a star to pin a stat to the map.

In the calculator under **Guide**, choose armor, its generation tier and the rest of your load. Set the tier for darkness separately. Save the build, adjust the inputs and choose the saved build under **Compare with**. Higher overload and faster darkness accumulation are penalties.

Search **Items** with the in-game name in any of 14 languages. Use English for the eight missing Hungarian names. If names repeat, compare weight and protection. **Item list** includes marked items, armor used in the calculator and selected grimoires. Select **Missing only** to hide the ones you have.

## Collections and story

Click a collection entry’s status to cycle through **Missing**, **Found** and **Read**. The walkthrough uses those marks too. Some texts appear randomly. Notes with a known location link to the map unless **Fewer spoilers** is enabled.

Record conversation outcomes separately from step completion. For additional requirements, open the step from the route panel.

<details>
<summary>Dialogue requirements and the tier IV reward</summary>

- For Aygred, any one page from the **Diary of the Adept of the Four Towers** counts. Expand the diary to see the nine page IDs. Mark the page you found.
- For Avallor, check whether the pedestal blessing is active and whether you have all six parts of **Avallor’s Covenant**.
- For Teralixor, find the **Chief Architect’s Notes** and read all three volumes of **The Great Engineer**.
- Before speaking to the Three-Headed One, read **Forbidden Archive** or **The Last Copy** for an extra reply. **Three Voices** opens a separate topic.
- If Aygred cursed your character, return Grallion before claiming the five-book reward. This removes the curse and keeps the reward choice open.

</details>

## Share a plan or move progress

A plan includes your class, goals, step order, pinned stats, calculator settings and shopping list. On the website, use **Share → Copy link**. For local copies, use **Download plan** and send the file. The recipient can use **Share → Open plan**. Confirming replaces the plan and keeps progress and notes. Use the latest release on both devices.

To switch devices, use **Guide → My builds → Download backup**. Restore the backup in the new browser. Matching entries will be overwritten. This private file includes notes and trails across local profiles. Back up each address separately before clearing browser data. Game saves are separate.

## Find light

Open **Layers**. The three light filters distinguish sources that start lit, lights that require an action and sources with an unknown starting state. Select the number beside a filter to jump between locations. Open a lamp card for its switch coordinates where known. Some fires burn only during rest. The starting state can differ from your current run.

## Follow a character in Live

Run the game and the browser on the same computer. With Live 0.26.0 or later, open **Layers → Connect to Live** on the website. Confirm **Connect and open the map** on the local page. Leave it open and play with the map in the new tab. To stop sharing, use **Disconnect** on the local page. Opening the website alone grants no access.

The connected web tab keeps the hero’s notes and trail in session storage. Save a private backup before closing it. A shared plan opens the ordinary planner and cannot establish a Live connection. The full local edition keeps progress in its own browser storage.

**Layers → Live · Living creatures** shows the last positions observed in the active scene. **Creature locations** and **Creature call zones** remain independent. A creature can move, disappear or be absent from the registry. The sampler does not determine hostility. Turn off all Live layers or use **Fewer spoilers** to stop scene requests.

In the connected web tab or local map, choose **Layers → Live · Ground items** or **Live · Container loot**. Search for an item to find it in the loaded scene. Select a container to check the quantities. A closed box can already contain items. An unreadable inventory differs from a known empty one. The registry may omit objects and some items require a skill or an event.

Each filter controls what you see. While either loot layer is on, the companion reads both sets of objects to distinguish loose items from stored ones. Turn both off or enable **Fewer spoilers** to stop requesting inventories. The map clears these results when you switch heroes or disconnect. Loot stays out of links and backups.

The hero button centres the map on your character. **Follow** keeps the character centred until you drag the map or select a step. Automatic tier switching tracks floor changes. The arrow shows character rotation, which can differ from camera direction. The turquoise trail contains the last 6,000 positions. Clearing it affects only the selected hero.

Purple dashed lines link Cartography entrances and exits. A dash indicates missing data and zero means an empty list. The hero marker disappears after 3.5 seconds without updates.

Game-derived marks can disappear after loading a save. Manual progress is keyed by hero ID. Reusing an ID can mix progress. Check supplies and run statistics in the corresponding tabs. Acquired and queued regular traits share three slots. Rest grants one trait. Planned targets cannot change the queue.
