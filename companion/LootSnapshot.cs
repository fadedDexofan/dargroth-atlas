using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;

namespace Dargroth
{
    internal sealed class LootSnapshot
    {
        readonly struct Row
        {
            internal readonly int Id;
            readonly float x, y, z;
            readonly string key;
            readonly bool? open;
            readonly string[] contents;

            internal Row(int id, Vector3 position, string item, bool? opened, string[] keys)
            {
                Id = id;
                x = position.x;
                y = position.y;
                z = position.z;
                key = item;
                open = opened;
                contents = keys;
            }

            internal bool Matches(Row other)
            {
                if (Id != other.Id || x != other.x || y != other.y || z != other.z || key != other.key ||
                    open != other.open || contents?.Length != other.contents?.Length)
                    return false;
                if (contents != null)
                    for (int i = 0; i < contents.Length; i++)
                        if (contents[i] != other.contents[i])
                            return false;
                return true;
            }

            internal void Write(StringBuilder json)
            {
                json.AppendFormat(CultureInfo.InvariantCulture, "[{0},{1:0.###},{2:0.###},{3:0.###},", Id, x,
                                  y, z);
                if (key != null)
                    json.Append(Progress.Q(key));
                else
                {
                    json.Append(open == null ? "null," : open.Value ? "true," : "false,");
                    if (contents == null)
                        json.Append("null");
                    else
                    {
                        json.Append('[');
                        for (int i = 0; i < contents.Length; i++)
                        {
                            if (i != 0)
                                json.Append(',');
                            json.Append(Progress.Q(contents[i]));
                        }
                        json.Append(']');
                    }
                }
                json.Append(']');
            }
        }

        internal readonly int Hero, Tier;
        internal readonly long Revision;
        readonly List<Row> items = new List<Row>();
        readonly List<Row> boxes = new List<Row>();
        readonly List<Row> creatures;
        readonly bool inventory;
        internal readonly Lazy<byte[]> Payload;

        internal LootSnapshot(int hero, int tier, long revision, bool inventory, bool actors)
        {
            this.inventory = inventory;
            if (actors)
                creatures = new List<Row>();
            Hero = hero;
            Tier = tier;
            Revision = revision;
            Payload = new Lazy<byte[]>(Serialize);
        }

        internal void Box(int id, Vector3 pos, bool? open,
                          string[] keys) => boxes.Add(new Row(id, pos, null, open, keys));

        internal void Actor(int id, Vector3 pos,
                            string controller) => creatures.Add(new Row(id, pos, controller, null, null));

        internal void Item(int id, Vector3 pos, string key) => items.Add(new Row(id, pos, key, null, null));

        internal void Exclude(HashSet<int> carried) => items.RemoveAll(row => carried.Contains(row.Id));

        static bool SameRows(List<Row> a, List<Row> b)
        {
            if (a == null || b == null)
                return a == b;
            if (a.Count != b.Count)
                return false;
            for (int i = 0; i < a.Count; i++)
                if (!a[i].Matches(b[i]))
                    return false;
            return true;
        }

        internal bool SameAs(LootSnapshot other) => other != null && Hero == other.Hero && Tier == other.Tier
                                                    && inventory == other.inventory &&
                                                    SameRows(creatures, other.creatures) &&
                                                    SameRows(items, other.items) &&
                                                    SameRows(boxes, other.boxes);

        static void Append(StringBuilder json, List<Row> rows)
        {
            json.Append('[');
            for (int i = 0; i < rows.Count; i++)
            {
                if (i != 0)
                    json.Append(',');
                rows[i].Write(json);
            }
            json.Append(']');
        }

        byte[] Serialize()
        {
            var body = new StringBuilder();
            body.AppendFormat(CultureInfo.InvariantCulture,
                              "{{\"id\":{0},\"tier\":{1},\"rev\":{2},\"items\":", Hero, Tier, Revision);
            Append(body, items);
            body.Append(",\"containers\":");
            Append(body, boxes);
            body.Append(inventory ? ",\"hasLoot\":true" : ",\"hasLoot\":false");
            body.Append(",\"creatures\":");
            if (creatures == null)
                body.Append("null");
            else
                Append(body, creatures);
            return Encoding.UTF8.GetBytes(body.Append('}').ToString());
        }
    }
}
