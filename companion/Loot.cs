using System;
using System.Collections.Generic;
using System.Diagnostics;
using Actions;
using HandItems;
using Management;
using UnityEngine;

namespace Dargroth
{
    // Runs on Unity's main thread. Only detached snapshots reach the HTTP worker.
    internal sealed class Loot
    {
        const float Interval = 1f;
        static readonly long Budget = Math.Max(1, Stopwatch.Frequency * 35 / 100000); // 0.35 ms
        long revision = DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond;
        int scene, cursor, count, heroId, tier;
        float next;
        bool inventory, actors;
        readonly List<MonoBehaviour> behaviours = new List<MonoBehaviour>();
        static readonly Dictionary<Type, string> Controllers = new Dictionary<Type, string>();
        MainChar player;
        BestHero owner;
        LevelManager level;
        SaveableObject[] objects = Array.Empty<SaveableObject>();
        readonly HashSet<int> carried = new HashSet<int>();
        LootSnapshot pending, current;

        internal bool Scanning => pending != null;

        internal LootSnapshot Clear()
        {
            if (player != null || current != null || pending != null)
            {
                Array.Clear(objects, 0, objects.Length);
                carried.Clear();
            }
            player = null;
            owner = null;
            level = null;
            pending = current = null;
            return null;
        }

        internal LootSnapshot Tick(MainChar mc, BestHero hero, int floor, int handle, float now,
                                   bool withLoot = true, bool withCreatures = false)
        {
            var registry = SaveGameManager.Instance?.RegisteredObjects;
            if (registry == null || registry.Count == 0 || (withLoot && mc.Inventory?.InventoryList == null))
                return Clear();
            if (!ReferenceEquals(owner, hero) || !ReferenceEquals(player, mc) ||
                !ReferenceEquals(level, LevelManager.Instance) || scene != handle || heroId != hero.Id ||
                tier != floor || inventory != withLoot || actors != withCreatures)
            {
                Clear();
                owner = hero;
                player = mc;
                level = LevelManager.Instance;
                scene = handle;
                heroId = hero.Id;
                tier = floor;
                actors = withCreatures;
                inventory = withLoot;
                // Container.WaitBeforeActions restores saved contents on a later tick.
                next = now + 0.2f;
                return null;
            }

            long deadline = Stopwatch.GetTimestamp() + Budget;
            if (pending == null)
            {
                if (now < next)
                    return current;
                // Never retain a dictionary iterator across frames. The game mutates
                // its registry on pickup, destruction and dynamic creation.
                count = registry.Count;
                if (count > objects.Length)
                    objects = new SaveableObject[count + 128];
                registry.Values.CopyTo(objects, 0);
                cursor = 0;
                carried.Clear();
                if (inventory)
                    foreach (var item in mc.Inventory.InventoryList)
                        if (item != null)
                            carried.Add(item.gameObject.GetInstanceID());
                pending = new LootSnapshot(hero.Id, floor, revision + 1, inventory, actors);
                next = now + (actors ? .5f : Interval);
            }
            while (cursor < count && Stopwatch.GetTimestamp() < deadline)
            {
                var saved = objects[cursor];
                objects[cursor++] = null;
                if (saved != null)
                    Inspect(saved.gameObject);
            }
            if (cursor == count)
            {
                pending.Exclude(carried);
                if (!pending.SameAs(current))
                {
                    current = pending;
                    revision++;
                }
                pending = null;
            }
            return current;
        }

        static bool Finite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);

        static bool Located(Vector3 pos) => Finite(pos.x) && Finite(pos.y) && Finite(pos.z);

        // Restrict observations to Creature subclasses. NPCs, the hero and
        // other CharacterBase components are not evidence of a creature.
        static string Controller(Type type)
        {
            if (Controllers.TryGetValue(type, out var known))
                return known;
            for (var parent = type; parent != null; parent = parent.BaseType)
            {
                // HumanController also derives from Creature in the 0.4 assembly.
                if (parent.Name == "HumanController")
                    break;
                if (parent.Name == "Creature")
                    return Controllers[type] = type.Name;
            }
            return Controllers[type] = null;
        }

        // Some actors have separate health and movement components on one object.
        string ActorController(GameObject obj, CharacterBase character)
        {
            var name = Controller(character.GetType());
            if (name != null)
                return name;
            try
            {
                obj.GetComponents(behaviours);
                foreach (var part in behaviours)
                {
                    if (part == null)
                        continue;
                    name = Controller(part.GetType());
                    if (name != null)
                        return name;
                }
                return null;
            }
            finally
            {
                behaviours.Clear();
            }
        }

        void Inspect(GameObject obj)
        {
            if (!obj.activeInHierarchy || obj.scene.handle != scene)
                return;
            CharacterBase character = null;
            if (actors && obj.TryGetComponent(out character) && !character.IsDead)
            {
                var controller = ActorController(obj, character);
                if (controller != null)
                {
                    var pos = obj.transform.position;
                    if (Located(pos))
                        pending.Actor(obj.GetInstanceID(), pos, controller);
                }
            }
            if (!inventory)
                return;
            if (obj.TryGetComponent(out Container container))
            {
                var action = obj.GetComponent<BoxAction>();
                // A living creature may have a prefilled but inaccessible inventory.
                if (!actors)
                    character = obj.GetComponent<CharacterBase>();
                if ((character == null || character.IsDead) && (action != null || CanInteract(obj)))
                {
                    bool? open = null;
                    if (action != null && (action.State == BoxAction.BoxState.Opened ||
                                           action.State == BoxAction.BoxState.Closed))
                        open = action.State == BoxAction.BoxState.Opened;
                    // ContainerDialog.ShowDialog lists usable worn armor separately.
                    var clothes = character == null ? null : obj.GetComponent<Clothes>();
                    var armor = clothes == null ? null : clothes.Armor;
                    var position = obj.transform.position;
                    var items = Contents(container, armor != null && !armor.NonUsable ? armor : null);
                    if (Located(position))
                        pending.Box(obj.GetInstanceID(), position, open, items);
                }
            }
            if (obj.TryGetComponent(out HandItem item) && !item.IsEquipped &&
                !(item is Trap trap && trap.IsStatic) && !string.IsNullOrEmpty(item.ItemName) &&
                CanInteract(obj) && obj.GetComponentInParent<Inventory>() == null)
            {
                var position = obj.transform.position;
                if (Located(position))
                    pending.Item(obj.GetInstanceID(), position, item.ItemName);
            }
        }

        static bool CanInteract(GameObject obj)
        {
            var interaction = obj.GetComponentInChildren<ObjectInteraction>();
            return interaction != null && interaction.isActiveAndEnabled;
        }

        string[] Contents(Container container, HandItem worn)
        {
            // IsItemsAvailable and GetLocalizedName modify game state. Read
            // instantiated references directly, including inactive stored items.
            var prefabs = container.Prefabs;
            if (prefabs == null)
                return null;
            if (prefabs.Count == 0 && worn == null)
                return Array.Empty<string>();
            var keys = new string[prefabs.Count + (worn == null ? 0 : 1)];
            bool complete = true;
            for (int i = 0; i < keys.Length; i++)
            {
                var obj = i == prefabs.Count ? worn.gameObject : prefabs[i];
                if (obj == null || obj.scene.handle != scene)
                {
                    complete = false;
                    continue;
                }
                carried.Add(obj.GetInstanceID());
                if (!obj.TryGetComponent(out HandItem item) || string.IsNullOrEmpty(item.ItemName))
                    complete = false;
                else
                    keys[i] = item.ItemName;
            }
            return complete ? keys : null;
        }
    }
}
