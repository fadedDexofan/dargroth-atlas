using System;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Text;
using Management;
using UI.Screens;

namespace Dargroth
{
    internal static class Progress
    {
        // The game has no public trait -> counter lookup. Bind the 0.4 Record branches by name.
        static readonly Dictionary<HeroTraitType, Func<HeroTraitProgress, int>> Counters =
            new Dictionary<HeroTraitType, Func<HeroTraitProgress, int>> {
                { HeroTraitType.Hardy, p => p.NearDeath },
                { HeroTraitType.BadBlood, p => p.Poisoned },
                { HeroTraitType.Scarred, p => p.Bleeding },
                { HeroTraitType.Lame, p => p.BearTrapInjuries },
                { HeroTraitType.SteelNerves, p => p.FrightResisted },
                { HeroTraitType.MarkedByDarkness, p => p.HighDarkness },
                { HeroTraitType.LastEffort, p => p.CriticalHealthKills },
                { HeroTraitType.SharpEye, p => p.LongRangeCrossbowHits },
                { HeroTraitType.LightStep, p => p.Backstabs },
                { HeroTraitType.HeavyHand, p => p.HeavyWeaponKills },
                { HeroTraitType.ThiefHabit, p => p.PicklockSuccesses },
                { HeroTraitType.ShieldBearer, p => p.ShieldBlocks }
            };
        static readonly string[] Books = { "artifact_grimoire_voices", "artifact_grimoire_dream",
                                           "artifact_grimoire_roots",  "artifact_grimoire_song",
                                           "artifact_grimoire_doors",  "artifact_grallion_book" };
        static readonly List<string> Empty = new List<string>();
        static readonly FieldInfo[] Fields =
            typeof(HeroStatistics).GetFields(BindingFlags.Public | BindingFlags.Instance);
        static readonly HeroTraitType[] Traits = (HeroTraitType[])Enum.GetValues(typeof(HeroTraitType));

        internal static string Q(string s)
        {
            var b = new StringBuilder("\"");
            foreach (char c in s ?? "")
            {
                if (c == '"' || c == '\\')
                    b.Append('\\').Append(c);
                else if (c < 32 || char.IsSurrogate(c))
                    b.Append("\\u").Append(((int)c).ToString("x4"));
                else
                    b.Append(c);
            }
            return b.Append('"').ToString();
        }

        static string F(float v) => float.IsInfinity(v) || float.IsNaN(v)
                                        ? "null"
                                        : v.ToString("0.###", CultureInfo.InvariantCulture);
        static string B(bool v) => v ? "true" : "false";

        static string Text(Func<string> get, string fallback)
        {
            try
            {
                var s = get();
                return string.IsNullOrWhiteSpace(s) ? fallback : s;
            }
            catch
            {
                return fallback;
            }
        }

        internal static string RunStats(HeroStatistics st)
        {
            if (st == null)
                return "{}";
            var fields = new List<string>();
            foreach (var f in Fields)
            {
                object v = f.GetValue(st);
                string value = v is bool b ? B(b) : v is int n ? n.ToString() : v is float x ? F(x) : null;
                if (value != null)
                    fields.Add(Q(f.Name) + ":" + value);
            }
            return "{" + string.Join(",", fields) + "}";
        }

        internal static string Read(MainChar mc, BestHero hero)
        {
            var c = mc.Character;
            var p = c.HeroTraitProgress;
            var owned = c.HeroTraits ?? Empty;
            var pending = p?.PendingTraitIds ?? Empty;
            int used = HeroTraitCatalog.CountLimitedTraits(owned);
            int waiting = HeroTraitCatalog.CountLimitedTraits(pending);
            int limit = HeroTraitCatalog.MaxTraits;
            var rows = new List<string>();
            var books = new List<string>();
            foreach (var book in Books)
            {
                if (!GrimoireCatalog.TryGetTraits(book, out var good, out var bad))
                    continue;
                bool carried = false;
                if (mc.Inventory?.InventoryList != null)
                    foreach (var item in mc.Inventory.InventoryList)
                        if (item != null && item.ItemName == book)
                        {
                            carried = true;
                            break;
                        }
                books.Add("{\"id\":" + Q(book) + ",\"read\":" +
                          (p?.ReadGrimoireIds == null ? "null" : B(p.ReadGrimoireIds.Contains(book))) +
                          ",\"held\":" + (mc.Inventory?.InventoryList == null ? "null" : B(carried)) +
                          ",\"success\":" + Q(HeroTraitCatalog.GetId(good)) +
                          ",\"failure\":" + Q(HeroTraitCatalog.GetId(bad)) + "}");
            }
            foreach (var t in Traits)
            {
                if (t == HeroTraitType.None)
                    continue;
                string id = HeroTraitCatalog.GetId(t);
                bool book = HeroTraitCatalog.IsGrimoireTrait(t);
                int wait = pending.IndexOf(id);
                int goal = HeroTraitCatalog.GetThreshold(t);
                bool known = Counters.TryGetValue(t, out var getter);
                bool conflict =
                    HeroTraitCatalog.HasConflict(t, owned) || HeroTraitCatalog.HasConflict(t, pending);
                string state = owned.Contains(id)        ? "owned"
                               : wait >= 0               ? "queued"
                               : conflict                ? "conflict"
                               : book                    ? "book"
                               : used + waiting >= limit ? "full"
                               : p == null || !known     ? "unknown"
                                                         : "active";
                rows.Add("{\"id\":" + Q(id) +
                         ",\"name\":" + Q(Text(() => HeroTraitCatalog.GetName(t), t.ToString())) +
                         ",\"description\":" + Q(Text(() => HeroTraitCatalog.GetDescription(t), "")) +
                         ",\"negative\":" + B(HeroTraitCatalog.IsNegativeTrait(t)) +
                         ",\"book\":" + B(book) + ",\"state\":" + Q(state) + ",\"queue\":" + (wait + 1) +
                         ",\"value\":" + (known && p != null ? getter(p).ToString() : "null") +
                         ",\"goal\":" + (goal > 0 && goal < int.MaxValue ? goal.ToString() : "null") + "}");
            }
            var skills = new List<string>();
            if (c.Skills != null)
                foreach (var s in c.Skills)
                {
                    if (s == null)
                        continue;
                    float target = s.IsPerk || s.Level >= 10 ? 0 : s.GetTargetLevelValue();
                    skills.Add("{\"id\":" + Q(s.Type.ToString()) + ",\"name\":" +
                               Q(Text(() => NamingHelper.GetSkillName(s.Type), s.Type.ToString())) +
                               ",\"level\":" + s.Level + ",\"perk\":" + B(s.IsPerk) +
                               ",\"value\":" + F(s.CurrentLevelValue) + ",\"goal\":" + F(target) + "}");
                }
            var specs = new List<string>();
            if (c.Specs != null)
                foreach (var v in c.Specs)
                {
                    if (v == null)
                        continue;
                    specs.Add("{\"id\":" + Q(v.SpecType.ToString()) + ",\"name\":" +
                              Q(Text(() => NamingHelper.GetSpecName(v.SpecType), v.SpecType.ToString())) +
                              ",\"value\":" + F(v.CurrentValue) + ",\"base\":" + F(v.OriginalValue) +
                              ",\"max\":" + F(v.MaxValue) + "}");
                }
            return "{\"class\":" + Q(mc.Class.ToString()) + ",\"used\":" + used + ",\"queued\":" + waiting +
                   ",\"limit\":" + limit + ",\"traits\":[" + string.Join(",", rows) + "],\"books\":[" +
                   string.Join(",", books) + "],\"skills\":[" + string.Join(",", skills) + "],\"specs\":[" +
                   string.Join(",", specs) + "],\"stats\":" + RunStats(hero.LevelStatistics) + "}";
        }
    }
}
