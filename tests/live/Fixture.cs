// Minimal in-memory contracts for the production sampler. No game or loader assemblies required.
using System;
using System.Collections.Generic;
using System.Text.Json;
using HandItems;
using UnityEngine;

namespace Dargroth
{
    static class Progress
    {
        public static string Q(string key) => JsonSerializer.Serialize(key);
    }
}

namespace UnityEngine
{
    record MonoBehaviour;
    readonly record struct Vector3(float x, float y, float z);
    readonly record struct Scene(int handle);

    sealed class GameObject(int id, params object[] components)
    {
        public bool activeInHierarchy = true;
        public Scene scene = new Scene(1);
        public GameObject transform => this;
        public Vector3 position = new Vector3(-12.43f, 0.125f, 31.2f);
        public int GetInstanceID() => id;

        public void GetComponents<T>(List<T> target)
        {
            target.Clear();
            foreach (object component in components)
                if (component is T part)
                    target.Add(part);
        }

        public T GetComponent<T>()
            where T : class
        {
            foreach (object part in components)
                if (part is T value)
                    return value;
            return null;
        }

        public bool TryGetComponent<T>(out T result)
            where T : class
        {
            result = GetComponent<T>();
            return result != null;
        }

        public T GetComponentInChildren<T>()
            where T : class => GetComponent<T>();
        public T GetComponentInParent<T>()
            where T : class => GetComponent<T>();
    }
}

namespace Management
{
    sealed record SaveableObject(GameObject gameObject);
    sealed record BestHero(int Id);

    sealed class LevelManager
    {
        public static LevelManager Instance = new();
    }

    sealed class SaveGameManager
    {
        public static SaveGameManager Instance = new();
        public Dictionary<string, SaveableObject> RegisteredObjects = new();
    }
}

namespace HandItems
{
    class HandItem(string key)
    {
        public string ItemName = key;
        public GameObject gameObject { get; set; }
        public bool IsEquipped { get; set; }
    }

    class Trap(bool isStatic) : HandItem
    ("trap")
    {
        public bool IsStatic = isStatic;
    }

    class Armor(bool unusable) : HandItem
    ("armor")
    {
        public bool NonUsable = unusable;
    }
}

namespace Actions
{
    sealed class BoxAction
    {
        public enum BoxState
        {
            Closed = -1,
            Opened = 1
        }

        public BoxState State = BoxState.Closed;
    }
}

sealed record MainChar(Inventory Inventory);
sealed record Inventory(List<HandItem> InventoryList);
record CharacterBase(bool IsDead) : MonoBehaviour;
record Creature(bool Dead) : CharacterBase(Dead);
sealed record SpiderController(bool Dead) : Creature(Dead);
sealed record HumanController(bool Dead) : Creature(Dead);
sealed record Clothes(Armor Armor);
sealed record ObjectInteraction(bool isActiveAndEnabled = true);

sealed record Container(List<GameObject> Prefabs)
{
    public bool IsItemsAvailable() => throw new InvalidOperationException("Read mutated a game container");
}
