using System;
using System.IO;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Text;

// Synthetic metadata only. No game, mod loader, web build or executable code.
internal static class SelfTest
{
    static MemoryStream Fixture(string change)
    {
        var metadata = new MetadataBuilder();
        StringHandle Name(string value) => metadata.GetOrAddString(value);
        metadata.AddModule(0, Name("Dargroth.Live.dll"), default, default, default);
        var assembly =
            metadata.AddAssembly(Name("Dargroth.Live"), new Version(1, 2, 3, 0), default, default, 0, 0);
        foreach (string name in Audit.References)
        {
            if (change == "missing reference" && name == "Assembly-CSharp")
                continue;
            var reference = metadata.AddAssemblyReference(Name(name), new Version(0, 0, 0, 0), default,
                                                          default, 0, default);
            if (name == "MelonLoader")
                Attribute(reference, "MelonLoader", "MelonInfoAttribute", "Dargroth.Atlas",
                          "Dargroth Live Atlas", change == "stale mod" ? "1.2.2" : "1.2.3");
            if (name == "mscorlib")
                Attribute(reference, "System.Reflection", "AssemblyConfigurationAttribute", "Release");
        }

        void Attribute(AssemblyReferenceHandle parent, string ns, string name, params string[] values)
        {
            var type = metadata.AddTypeReference(parent, Name(ns), Name(name));
            var constructor = metadata.AddMemberReference(type, Name(".ctor"), default);
            var blob = new BlobBuilder();
            blob.WriteUInt16(1);
            foreach (var value in values)
                blob.WriteSerializedString(value);
            metadata.AddCustomAttribute(assembly, constructor, metadata.GetOrAddBlob(blob));
        }

        if (change == "timing")
            metadata.AddTypeDefinition(0, Name("Dargroth"), Name("UpdateTiming"), default, default, default);
        var resources = new BlobBuilder();
        foreach (var asset in Audit.Launcher)
        {
            if (change == "missing" && asset == "icon.svg")
                continue;
            var path = asset;
            if (asset == "data/v0.4/connect-ru.json" && change == "catalog")
                path = "data/v0.4/ru.json";
            if (asset == "icon.svg" && change == "duplicate")
                path = "connect.html";
            var bytes = Encoding.UTF8.GetBytes(change == "stale bytes" ? "bad" : path);
            if (change == "extra DLL" && asset == "icon.svg")
                metadata.AddManifestResource(ManifestResourceAttributes.Public, Name("Assembly-CSharp.dll"),
                                             default, 0);
            metadata.AddManifestResource(ManifestResourceAttributes.Public, Name("site/" + path), default,
                                         (uint)resources.Count);
            resources.WriteInt32(bytes.Length);
            resources.WriteBytes(bytes);
            resources.Align(8);
        }
        if (change == "trailing data")
            resources.WriteInt64(1);
        var debug = new DebugDirectoryBuilder();
        if (change == "symbols")
            debug.AddCodeViewEntry("Live.pdb", new BlobContentId(Guid.NewGuid(), 1), 0x0100);
        var image = new BlobBuilder();
        new ManagedPEBuilder(new PEHeaderBuilder(imageCharacteristics: Characteristics.Dll),
                             new MetadataRootBuilder(metadata), new BlobBuilder(),
                             managedResources: resources, debugDirectoryBuilder: debug)
            .Serialize(image);
        if (change == "overlay")
            image.WriteInt32(1);
        return new MemoryStream(image.ToArray());
    }

    internal static void Run()
    {
        foreach (var change in new[] { "", "missing reference", "timing", "stale mod", "version", "catalog",
                                       "missing", "duplicate", "stale bytes", "trailing data", "symbols",
                                       "extra DLL", "overlay" })
        {
            using var input = Fixture(change);
            try
            {
                Audit.Check(input, change == "version" ? "1.2.4" : "1.2.3", Encoding.UTF8.GetBytes);
            }
            catch (InvalidDataException) when (change != "")
            {
                continue;
            }
            if (change != "")
                throw new Exception("Accepted invalid fixture: " + change);
        }
    }
}
