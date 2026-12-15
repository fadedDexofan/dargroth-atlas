using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using Management;
using MelonLoader;
using UnityEngine;
using UnityEngine.SceneManagement;

[assembly:MelonInfo(typeof(Dargroth.Atlas), "Dargroth Live Atlas", "0.26.14", "Dargroth Atlas")]
[assembly:MelonGame("Stellar Fish", "Spark in the Dark")]
namespace Dargroth
{
    public sealed class Atlas : MelonMod
    {
        Server server;
        readonly Loot loot = new Loot();
        bool lootWarning;
        float retryLoot;
        MainChar currentPlayer;
        int sceneHandle;
        float next, refresh;
        int id, level;
        bool warned;
        string extra;
        const BindingFlags flags =
            BindingFlags.Instance | BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic;

        public override void OnInitializeMelon()
        {
            try
            {
                string atlas = System.IO.Path.Combine(MelonLoader.Utils.MelonEnvironment.UserDataDirectory,
                                                      "DargrothAtlas");
                server = new Server(new WebAssets(typeof(Atlas).Assembly, atlas),
                                    System.IO.Path.Combine(atlas, "World"));
                LoggerInstance.Msg("Open " + Server.Url);
            }
            catch (Exception e)
            {
                LoggerInstance.Error("Atlas HTTP: " + e);
            }
        }

        public override void OnDeinitializeMelon()
        {
            loot.Clear();
            server?.Dispose();
            server = null;
        }

        static object Field(object o, string name) => o.GetType().GetField(name, flags).GetValue(o);
        static string Cell(object c) => Field(c, "X") + "," + Field(c, "Z");

        static string Links(int floor, BestHero hero)
        {
            try
            {
                foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
                {
                    var t = asm.GetType("SparkInTheDark.Cartography.MapRuntime", false);
                    if (t == null)
                        continue;
                    if (!ReferenceEquals(t.GetField("owner", flags).GetValue(null), hero))
                        return "null";
                    var list = new HashSet<string>();
                    foreach (string key in new[] { "<Drawn>k__BackingField", "pending" })
                    {
                        var obj = t.GetField(key, flags).GetValue(null);
                        var floors = (IDictionary)Field(obj, "Floors");
                        if (!floors.Contains(floor))
                            continue;
                        foreach (var p in (IEnumerable)Field(floors[floor], "Passages"))
                        {
                            string kind = Field(p, "Kind") as string;
                            if (kind != "grill" && kind != "rope" && kind != "ladder" && kind != "portal")
                                kind = "other";
                            list.Add("[" + Cell(Field(p, "A")) + "," + Cell(Field(p, "B")) + ",\"" + kind +
                                     "\"]");
                        }
                    }
                    return "[" + string.Join(",", list) + "]";
                }
            }
            catch (Exception)
            { /* Optional companion. Never modify the survey. */
            }
            return "null";
        }

        readonly Quest quest = new Quest();
        bool progressWarning, journalWarning, questWarning;

        string Stats(MainChar mc, BestHero hero, int floor)
        {
            var st = hero.LevelStatistics;
            string progress = "null";
            string questState = "null";
            try
            {
                questState = quest.Read(mc, floor);
            }
            catch (Exception ex)
            {
                if (!questWarning)
                {
                    LoggerInstance.Warning("Quest: " + ex);
                    questWarning = true;
                }
            }
            string journal = "null";
            try
            {
                journal = Journal.Read(mc, hero);
            }
            catch (Exception ex)
            {
                if (!journalWarning)
                {
                    LoggerInstance.Warning("Journal: " + ex);
                    journalWarning = true;
                }
            }
            try
            {
                progress = Progress.Read(mc, hero);
            }
            catch (Exception ex)
            {
                if (!progressWarning)
                {
                    LoggerInstance.Warning("Progress: " + ex);
                    progressWarning = true;
                }
            }
            var events = new List<string>();
            foreach (HeroEvent ev in Enum.GetValues(typeof(HeroEvent)))
                if (ev != HeroEvent.None && hero.HasHeroEvent(ev))
                    events.Add("\"" + ev + "\"");
            if (mc.Inventory != null)
            {
                if (mc.IsMemoryGroupKnown(195) || mc.IsMemoryGroupKnown(197))
                    events.Add("\"Page\"");
                if (mc.IsMemoryGroupKnown(196) || mc.IsMemoryGroupKnown(197))
                    events.Add("\"Paladin\"");
                if (mc.Inventory.IsKnownNote(1017))
                    events.Add("\"BellNote\"");
            }
            return ",\"kills\":" + st.KilledCreatures + ",\"locks\":" + st.OpenedLocks +
                   ",\"secrets\":" + st.FoundSecrets + ",\"total\":" + LevelManager.Instance.TotalSecrets +
                   ",\"artifacts\":" + st.FoundArtifacts + ",\"quest\":" + questState +
                   ",\"journal\":" + journal + ",\"progress\":" + progress + ",\"events\":[" +
                   string.Join(",", events) + "],\"links\":" + Links(floor, hero);
        }

        void Invalidate()
        {
            server.State = Server.Idle;
            server.Loot = loot.Clear();
            currentPlayer = null;
            extra = null;
        }

        void SampleLoot(MainChar mc, BestHero hero, int floor, int handle, float now)
        {
            try
            {
                bool inventory = server.WantsLoot, creatures = server.WantsCreatures;
                server.Loot = (inventory || creatures) && now >= retryLoot
                                  ? loot.Tick(mc, hero, floor, handle, now, inventory, creatures)
                                  : loot.Clear();
            }
            catch (Exception e)
            {
                server.Loot = loot.Clear();
                retryLoot = now + 1;
                if (!lootWarning)
                {
                    lootWarning = true;
                    LoggerInstance.Warning("Loot unavailable: " + e);
                }
            }
        }

#if ATLAS_TIMING
        readonly UpdateTiming timing = new UpdateTiming();
#endif

        public override void OnUpdate()
        {
#if ATLAS_TIMING
            timing.Begin();
            try
            {
                UpdateState();
            }
            finally
            {
                string result = timing.End();
                if (result != null)
                    LoggerInstance.Msg(result);
            }
#else
            UpdateState();
#endif
        }

        void UpdateState()
        {
            if (server == null)
                return;
            float now = Time.realtimeSinceStartup;
            bool publish = now >= next;
            if (!publish && !loot.Scanning)
                return;
#if ATLAS_TIMING
            timing.Processing = true;
#endif
            if (publish)
                next = now + .1f;
            try
            {
                var mc = MainChar.Instance;
                var active = SceneManager.GetActiveScene();
                string scene = active.name;
                int floor = scene == "Level1"   ? 1
                            : scene == "Level2" ? 2
                            : scene == "Level3" ? 3
                            : scene == "Level4" ? 4
                                                : 0;
                if (floor == 0 || mc == null || !mc.IsInitialized || mc.Character == null ||
                    !mc.Character.IsInitialized || Necropolis.Instance == null ||
                    Necropolis.Instance.CurrentHero == null || LevelManager.Instance == null)
                {
                    Invalidate();
                    return;
                }
                var hero = Necropolis.Instance.CurrentHero;
                if (!ReferenceEquals(currentPlayer, mc) || sceneHandle != active.handle || id != hero.Id ||
                    level != floor)
                {
                    Invalidate();
                    currentPlayer = mc;
                    sceneHandle = active.handle;
                    publish = true;
                }
                SampleLoot(mc, hero, floor, sceneHandle, now);
                if (!publish)
                    return;
                var pos = mc.transform.position;
                var dir = mc.transform.forward;
                var hp = mc.Character.GetSpec((CharSpecType)6);
                var sp = mc.Character.GetSpec((CharSpecType)8);
                if (extra == null || now >= refresh || id != hero.Id || level != floor)
                {
                    extra = Stats(mc, hero, floor);
                    id = hero.Id;
                    level = floor;
                    refresh = now + 1;
                }
                server.State =
                    string.Format(
                        CultureInfo.InvariantCulture,
                        "{{\"live\":true,\"id\":{0},\"tier\":{1},\"x\":{2:0.###},\"z\":{3:0.###}," +
                            "\"y\":{4:0.###},\"dx\":{5:0.###},\"dz\":{6:0.###},\"hp\":{7:0.#},\"maxHp\":{" +
                            "8:0.#},\"sp\":{9:0.#},\"maxSp\":{10:0.#},\"frame\":{11}",
                        id, level, pos.x, pos.z, pos.y, dir.x, dir.z, hp.CurrentValue, hp.MaxValue,
                        sp.CurrentValue, sp.MaxValue, Time.frameCount) +
                    ",\"lootRev\":" +
                    (server.Loot?.Revision.ToString(CultureInfo.InvariantCulture) ?? "null") + extra + "}";
            }
            catch (Exception e)
            {
                Invalidate();
                if (!warned)
                {
                    warned = true;
                    LoggerInstance.Warning("Snapshot: " + e);
                }
            }
        }
    }
}
