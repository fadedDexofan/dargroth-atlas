using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using UnityEngine;

namespace Dargroth
{
    internal sealed class Quest
    {
        static readonly BindingFlags Fields =
            BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
        static object Get(object o, string field) => o?.GetType().GetField(field, Fields)?.GetValue(o);
        UnityEngine.Object statue;
        float retryAt;
        static string Bool(object value) => value is bool ok ? (ok ? "true" : "false") : "null";

        public string Read(MainChar hero, int floor)
        {
            var data = new List<string>();
            if (hero.Inventory != null)
            {
                if (hero.Inventory.Notes != null)
                    data.Add("\"diary11\":" + Bool(hero.Inventory.HasDiaryId(11)));
                bool peace = hero.IsMemoryGroupKnown(2030), curse = hero.IsMemoryGroupKnown(2033);
                bool standard = hero.IsMemoryGroupKnown(2009), twice = hero.IsMemoryGroupKnown(2012),
                     ring = hero.IsMemoryGroupKnown(2015);
                data.Add("\"aygredSpoken\":" + Bool(peace || curse));
                data.Add("\"avallorReward\":" + Bool(standard || twice || ring));
                // An ambiguous memory set should never imply a specific outcome.
                if (peace != curse)
                    data.Add("\"aygredOutcome\":" + Progress.Q(peace ? "peace" : "curse"));
                if ((standard ? 1 : 0) + (twice ? 1 : 0) + (ring ? 1 : 0) == 1)
                    data.Add("\"avallorOutcome\":" + Progress.Q(ring    ? "ring"
                                                                : twice ? "double"
                                                                        : "standard"));
                data.Add("\"aygredCurse\":" + Bool(hero.Character.HasBuff("Aygred_curse")));
                data.Add("\"yargeeCurse\":" + Bool(hero.Character.HasBuff("Yargee_curse")));
                var gear = new List<string>();
                if (hero.Inventory.InventoryList != null)
                    foreach (var item in hero.Inventory.InventoryList)
                    {
                        var id = item?.ItemName;
                        if (!string.IsNullOrEmpty(id) &&
                            (id.StartsWith("bottle_buff_", StringComparison.Ordinal) ||
                             id.StartsWith("ring_", StringComparison.Ordinal) ||
                             id.StartsWith("talisman_", StringComparison.Ordinal) ||
                             id.StartsWith("artifact_", StringComparison.Ordinal)))
                            gear.Add(Progress.Q(id));
                    }
                if (hero.Inventory.InventoryList != null)
                    data.Add("\"items\":[" + string.Join(",", gear) + "]");
            }
            if (floor != 4)
            {
                statue = null;
                retryAt = 0;
            }
            else
            {
                if (statue == null && Time.realtimeSinceStartup >= retryAt)
                {
                    retryAt = Time.realtimeSinceStartup + 8;
                    statue = UnityEngine.Object.FindObjectOfType(typeof(ThreeHeadedStatueController));
                }
                var state = statue == null ? null : Get(statue, "_state");
                if (state != null)
                {
                    if (Get(state, "InstalledBookIds") is IEnumerable ids)
                    {
                        int count = 0;
                        foreach (var id in ids)
                            if (!string.IsNullOrEmpty(id as string))
                                count++;
                        data.Add("\"returned\":" + count);
                    }
                    data.Add("\"sealed\":" + Bool(Get(state, "IsSealed")));
                    data.Add("\"rewardUsed\":" + Bool(Get(state, "RewardUsed")));
                    data.Add("\"grallionReturned\":" + Bool(Get(state, "GrallionReturned")));
                    data.Add("\"active\":" + Bool(Get(statue, "_isActive")));
                }
            }
            return "{" + string.Join(",", data) + "}";
        }
    }
}
