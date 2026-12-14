using System;
using System.Text.Json;
using Actions;
using Dargroth;
using HandItems;
using Management;
using UnityEngine;

internal static class ReloadChecks
{
    // Each simulated reload reuses instance IDs so an old snapshot could look plausible.
    internal static void Run()
    {
        var registry = SaveGameManager.Instance.RegisteredObjects;
        var sampler = new Loot();
        var hero = new BestHero(77);
        var player = new MainChar(new Inventory([]));
        var tier = 1;
        var scene = 5;
        float now = 0;
        long lastRevision = 0;

        LootSnapshot Poll() => sampler.Tick(player, hero, tier, scene, now, true, true);

        void Check(bool pass, string message)
        {
            if (!pass)
                throw new InvalidOperationException(message);
        }

        static string FirstItem(JsonElement payload)
        {
            var boxes = payload.GetProperty("containers");
            return boxes[0][5][0].GetString();
        }

        LootSnapshot Restore(string key)
        {
            var content = new Container([]);
            var box = new GameObject(3, content, new BoxAction()) { scene = new Scene(scene) };
            registry["box"] = new SaveableObject(box);
            now += 2;
            Check(Poll() == null, "Previous loot visible at load");
            now += .1f;
            Check(Poll() == null, "Loot read before save restoration");

            var item = new GameObject(5, new HandItem(key), new ObjectInteraction()) { scene = box.scene };
            var location = new Vector3(-10.5f, -1.25f, 0);
            var actor =
                new GameObject(6, new SpiderController(false)) { scene = box.scene, position = location };
            registry["actor"] = new SaveableObject(actor);
            registry["item"] = new SaveableObject(item);
            content.Prefabs.Add(item);
            now += .2f;
            LootSnapshot snapshot = Poll();
            for (int i = 0; i < 1000 && sampler.Scanning; i++)
                snapshot = Poll();
            Check(snapshot != null && !sampler.Scanning, "Missing restored contents");
            Check(snapshot.Revision > lastRevision, "Reused revision after restoration");
            lastRevision = snapshot.Revision;

            // Serialize only after changing Unity state. The worker must see the completed sample.
            actor.position = new Vector3(110, 120, 130);
            item.GetComponent<HandItem>().ItemName = "changed";
            var payload = JsonSerializer.Deserialize<JsonElement>(snapshot.Payload.Value);
            Check(payload.GetProperty("id").GetInt32() == hero.Id &&
                      payload.GetProperty("tier").GetInt32() == tier &&
                      payload.GetProperty("rev").GetInt64() == lastRevision,
                  "Restored identity does not match the state response");
            var creature = payload.GetProperty("creatures")[0];
            Check(creature[1].GetSingle() == location.x && creature[2].GetSingle() == location.y &&
                      creature[3].GetSingle() == location.z,
                  "Actor position changed after capture");
            Check(FirstItem(payload) == key, "Item changed after capture");
            Check(payload.GetProperty("items").GetArrayLength() == 0, "Stored item shown on the floor");
            return snapshot;
        }

        var first = Restore("first");
        tier = 2;
        Restore("new-tier");
        scene++;
        Restore("new-scene");
        hero = new BestHero(hero.Id);
        Restore("same-id");
        hero = new BestHero(78);
        Restore("new-hero");
        player = new MainChar(new Inventory([]));
        Restore("new-player");
        LevelManager.Instance = new LevelManager();
        Restore("new-level");
        player = new MainChar(null);
        Check(Poll() == null, "Previous loot visible without inventory");
        player = new MainChar(new Inventory([]));
        Restore("inventory-back");
        Check(sampler.Clear() == null, "Previous loot visible in the menu");
        Restore("back-from-menu");
        var original = JsonSerializer.Deserialize<JsonElement>(first.Payload.Value);
        Check(FirstItem(original) == "first", "Old snapshot changed");
        registry.Clear();
        Console.WriteLine("Loot restoration, session isolation and deferred serialization passed.");
    }
}
