using System;
using System.Collections.Generic;
using System.Globalization;
using Management;

namespace Dargroth
{
    internal static class Journal
    {
        // Null means the game has not exposed a section yet. An empty object
        // means the section was available and the player has no entries.
        private static string Section(List<string> entries) => "{" + string.Join(",", entries) + "}";

        private static string Reading(MainChar player)
        {
            var inv = player.Inventory;
            if (inv.Books == null || inv.Notes == null || inv.Poems == null)
                return "null";

            var found = new List<string>();
            void Add(string key, bool reviewed) => found.Add(Progress.Q(key) + (reviewed ? ":2" : ":1"));

            foreach (var book in inv.Books)
                if (book != null)
                    Add("b" + book.Id, book.IsReviewed);

            foreach (var note in inv.Notes)
                if (note != null)
                    Add("n" + note.Id, note.IsReviewed);

            foreach (var poem in inv.Poems)
                if (poem != null)
                    Add("p" + poem.SerieId + "-" + poem.PoemId, poem.IsReviewed);

            return Section(found);
        }

        private static string Supplies(MainChar player, BestHero hero)
        {
            var inv = player.Inventory;
            var values = new List<string>();

            void Count(string id, Func<double> read)
            {
                try
                {
                    double value = read();
                    if (!double.IsInfinity(value) && !double.IsNaN(value))
                        values.Add(Progress.Q(id) + ":" +
                                   value.ToString("0.##", CultureInfo.InvariantCulture));
                }
                catch (Exception)
                {
                    // During inventory refresh a single getter can fail. Keep
                    // the other readings and retry on the next game update.
                }
            }

            Count("weight", () => inv.GetTotalWeight());
            Count("coins", () => inv.GetCoinsNumber());
            Count("lockpicks", () => inv.GetPicklocksNumber());
            Count("bandages", () => inv.GetTotalBandages());
            Count("surgicalKitUses", () => inv.GetSurgicalKitsUsages());
            Count("crowbarUses", () => inv.GetCrowbarUsages());
            Count("days", () => hero.Days);

            return Section(values);
        }

        private static string Achievements()
        {
            var manager = AchievementsManager.Instance;
            if (manager == null || manager.AchievementList == null)
                return "null";

            var rows = new List<string>();
            foreach (var achievement in manager.AchievementList)
            {
                if (achievement == null)
                    continue;

                var id = (int)achievement.AchievementId;
                var completed = achievement.IsCompleted ? "true" : "false";
                rows.Add($"\"{id}\":[{achievement.Counter},{achievement.TargetCounter},{completed}]");
            }

            return Section(rows);
        }

        private static string Creatures()
        {
            var bestiary = Bestiary.Instance;
            if (bestiary == null || bestiary.BestiaryCharacters == null)
                return "null";

            var rows = new List<string>();
            foreach (var creature in bestiary.BestiaryCharacters)
            {
                if (creature == null || creature.Name == null)
                    continue;

                var completed = bestiary.IsCreatureCompleted(creature.Name) ? "true" : "false";
                rows.Add($"{Progress.Q(creature.Name)}:[{creature.KilledNumber},{completed}]");
            }

            return Section(rows);
        }

        internal static string Read(MainChar player, BestHero hero)
        {
            if (player.Inventory == null)
                return "null";

            return "{\"beasts\":" + Creatures() + ",\"ach\":" + Achievements() +
                   ",\"found\":" + Reading(player) + ",\"supplies\":" + Supplies(player, hero) +
                   ",\"total\":" + Progress.RunStats(hero.GetTotalStatistics()) + "}";
        }
    }
}
