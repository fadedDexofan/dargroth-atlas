using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text.Json;
using Actions;
using Dargroth;
using HandItems;
using Management;
using UnityEngine;

AssetChecks.Run();
var registry = SaveGameManager.Instance.RegisteredObjects;
var player = new MainChar(new Inventory([]));
var hero = new BestHero(1);
var sampler = new Loot();
var now = 0f;
var handle = 1;

static void Check(bool pass, string reason)
{
    if (!pass)
        throw new InvalidOperationException(reason);
}

GameObject Add(int id, params object[] parts)
{
    var obj = new GameObject(id, parts);
    registry.Add(id.ToString(), new SaveableObject(obj));
    if (obj.TryGetComponent(out HandItem item))
        item.gameObject = obj;
    return obj;
}

LootSnapshot Scan(bool creatures = false, bool loot = true)
{
    var start = now += 1.1f;
    var result = sampler.Tick(player, hero, 1, handle, start, loot, creatures);
    for (int i = 0; i < 1000 && sampler.Scanning; i++)
        result = sampler.Tick(player, hero, 1, handle, start, loot, creatures);
    Check(!sampler.Scanning && result != null, "Scan did not finish");
    return result;
}

static JsonElement Read(LootSnapshot data) => JsonSerializer.Deserialize<JsonElement>(data.Payload.Value);

var active = new ObjectInteraction();
var first = Add(-35, new HandItem("gem"), active);
var stored = Add(2, new HandItem("gem"), active);
stored.activeInHierarchy = false;
var chest = Add(3, new Container([first, stored]), new BoxAction(), new ObjectInteraction(false));
Add(4, new Container([]), active);
Add(5, new Container([new GameObject(99) { scene = new Scene(0) }]), active);
Add(6, new HandItem("outside"), active).scene = new Scene(2);
var loose = Add(7, new HandItem("coin"), active);
Add(8, new HandItem("worn") { IsEquipped = true }, active);
Add(9, new HandItem("disabled"), new ObjectInteraction(false));
Add(10, new Trap(true), active);
Add(14, new HandItem("invalid-position"), active).position = new Vector3(1, float.NaN, -1);
Add(11, new Container([stored]), new CharacterBase(false), active);
var armor = new Armor(false);
Add(12, armor);
Add(13, new CharacterBase(true), new Clothes(armor), new Container([]), active);

Check(sampler.Tick(player, hero, 1, handle, now) == null, "Wait for load restoration");
var sample = Scan();
var rows = Read(sample);
var boxes = rows.GetProperty("containers");
Check(boxes.GetArrayLength() == 4, "Only real containers in the active scene");
Check(!boxes[0][4].GetBoolean() && boxes[0][5].GetArrayLength() == 2, "Closed chest with duplicate items");
Check(boxes[1][4].ValueKind == JsonValueKind.Null && boxes[1][5].GetArrayLength() == 0, "No lid and empty");
Check(boxes[2][5].ValueKind == JsonValueKind.Null, "Templates are unknown");
Check(boxes[3][5][0].GetString() == "armor", "Usable worn armor");
var items = rows.GetProperty("items");
Check(items.GetArrayLength() == 1 && items[0][0].GetInt32() == 7 && items[0][2].GetSingle() == 0.125f,
      "Only loose interactive items, XYZ preserved");
Check(ReferenceEquals(Scan(), sample), "Unchanged contents republished");
chest.GetComponent<BoxAction>().State = BoxAction.BoxState.Opened;
chest.GetComponent<Container>().Prefabs.Clear();
player.Inventory.InventoryList.Add(loose.GetComponent<HandItem>());
player.Inventory.InventoryList.Add(first.GetComponent<HandItem>());
var updated = Scan();
Check(updated.Revision > sample.Revision, "Revision unchanged on pickup");
Check(Read(updated).GetProperty("items").GetArrayLength() == 0, "Collected items still visible");
var changed = Read(updated).GetProperty("containers");
var original = Read(sample).GetProperty("containers");
Check(changed[0][4].GetBoolean(), "Opened state missing");
Check(!original[0][4].GetBoolean(), "Old snapshot mutated");

var spider = Add(16, new SpiderController(false), new Container([stored]), active);
Add(17, new SpiderController(true));
Add(18, new SpiderController(false)).activeInHierarchy = false;
Add(19, new SpiderController(false)).scene = new Scene(4);
Add(20, new SpiderController(false)).position = new Vector3(0, 0, float.NaN);
Add(22, new HumanController(false));
Check(Read(Scan()).GetProperty("creatures").ValueKind == JsonValueKind.Null, "Creature scan is opt-in");
sampler.Tick(player, hero, 1, handle, now, false, true);
var enemies = Scan(true, false);
var actors = Read(enemies).GetProperty("creatures");
Check(actors.GetArrayLength() == 1 && actors[0][0].GetInt32() == 16 &&
          actors[0][4].GetString() == "SpiderController",
      "Only living scene creatures");
Check(Read(enemies).GetProperty("containers").GetArrayLength() == 0, "Unrequested container data");
Check(ReferenceEquals(Scan(true, false), enemies), "Stationary creature republished");
spider.position = new Vector3(1, 2, 3);
var moved = Scan(true, false);
Check(moved.Revision > enemies.Revision && Read(moved)
                                                   .GetProperty("creatures") [0]
                                                   [2]
                                                   .GetSingle() == 2,
      "Movement missing");
registry.Remove("16");
Add(21, new CharacterBase(false), new SpiderController(false));
Check(Read(Scan(true, false))
              .GetProperty("creatures") [0]
              [0]
              .GetInt32() == 21,
      "Separate controller not recognized");
registry.Remove("21");
Check(Read(Scan(true, false)).GetProperty("creatures").GetArrayLength() == 0, "Despawned creature");
sampler.Tick(player, hero, 1, handle, now, true, true);
var both = Read(Scan(true));
Check(both.GetProperty("containers").GetArrayLength() == 4 &&
          both.GetProperty("creatures").GetArrayLength() == 0,
      "Combined sample");

handle++;
Check(sampler.Tick(player, hero, 1, handle, now) == null, "Stale reload");
var reloaded = Scan();
Check(Read(reloaded).GetProperty("containers").GetArrayLength() == 0, "Wrong scene");
hero = new BestHero(2);
Check(sampler.Tick(player, hero, 1, handle, now) == null, "Stale hero");
Check(Scan().Hero == 2, "New hero not observed");
registry.Clear();
Check(sampler.Tick(player, hero, 1, handle, now) == null, "Missing registry advertised as known");
Console.WriteLine("Loot sampler checks passed.");
ReloadChecks.Run();

if (Array.IndexOf(args, "--bench") >= 0)
{
    // Measure real sampler code with managed stand-ins. Unity interop and
    // the existing hero/statistics collector require measurements in-game.
    handle = 1;
    player.Inventory.InventoryList.Clear();
    for (int i = 0; i < 5000; i++)
    {
        if (i < 200)
            Add(i, new BoxAction(), new Container([stored]));
        else if (i < 1000)
            Add(i, new HandItem("coin"), active);
        else
            Add(i);
    }
    sampler.Tick(player, hero, 1, handle, now);
    for (int i = 0; i < 10; i++)
        Scan();
    for (int run = 0; run < 5; run++)
    {
        var samples = new List<double>();
        for (int i = 0; i < 100; i++)
        {
            now += 1.1f;
            do
            {
                long start = Stopwatch.GetTimestamp();
                sampler.Tick(player, hero, 1, handle, now);
                samples.Add(Stopwatch.GetElapsedTime(start).TotalMilliseconds);
            } while (sampler.Scanning);
        }
        samples.Sort();
        double Percentile(double p) => samples[(int)Math.Ceiling(samples.Count * p) - 1];
        Console.WriteLine(
            $"Mock sampler {run+1} ({samples.Count} ticks, ms) p50={Percentile(.50):F3} p95={Percentile(.95):F3} p99={Percentile(.99):F3}");
    }
}
