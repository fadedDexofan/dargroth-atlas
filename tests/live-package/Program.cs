using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;

// Inspect the exact bytes that will enter the archive. Never resolve the
// game's references or load the candidate DLL into the packaging process.
internal static class Audit
{
    internal static readonly string[] Launcher = { "connect.html",    "NOTICE.txt",
                                                   "icon.svg",        "src/connect.js",
                                                   "src/bridge.js",   "src/locales.js",
                                                   "src/language.js", "data/v0.4/connect-ru.json" };

    internal static readonly string[] References = {
        "mscorlib",    "System",          "System.Core",           "MonoMod.Backports",
        "MelonLoader", "Assembly-CSharp", "UnityEngine.CoreModule"
    };

    static void Require(bool ok, string reason)
    {
        if (!ok)
            throw new InvalidDataException(reason);
    }

    static BlobReader Attribute(MetadataReader reader, string ns, string name)
    {
        foreach (var handle in reader.GetAssemblyDefinition().GetCustomAttributes())
        {
            var entry = reader.GetCustomAttribute(handle);
            if (entry.Constructor.Kind != HandleKind.MemberReference)
                continue;
            var parent = reader.GetMemberReference((MemberReferenceHandle)entry.Constructor).Parent;
            if (parent.Kind != HandleKind.TypeReference)
                continue;
            var type = reader.GetTypeReference((TypeReferenceHandle)parent);
            if (reader.GetString(type.Namespace) != ns || reader.GetString(type.Name) != name)
                continue;
            var blob = reader.GetBlobReader(entry.Value);
            Require(blob.ReadUInt16() == 1, "Invalid attribute: " + name);
            return blob;
        }
        throw new InvalidDataException("Missing attribute: " + name);
    }

    internal static void Check(Stream input, string version, Func<string, byte[]> read)
    {
        using var image = new MemoryStream();
        input.CopyTo(image);
        image.Position = 0;
        using var pe = new PEReader(image);
        var header = pe.PEHeaders.CorHeader ?? throw new InvalidDataException("Missing CLR header");
        Require(pe.PEHeaders.IsDll && header.Flags == CorFlags.ILOnly, "Expected a managed DLL");
        var end = pe.PEHeaders.SectionHeaders.Max(s => (long)s.PointerToRawData + s.SizeOfRawData);
        Require(image.Length == end, "Unexpected or truncated data after PE sections");
        var reader = pe.GetMetadataReader();
        var assembly = reader.GetAssemblyDefinition();
        Require(reader.GetString(assembly.Name) == "Dargroth.Live" &&
                    assembly.Version.ToString() == version + ".0",
                "Wrong assembly name or version");
        var mod = Attribute(reader, "MelonLoader", "MelonInfoAttribute");
        Require(mod.ReadSerializedString() == "Dargroth.Atlas" &&
                    mod.ReadSerializedString() == "Dargroth Live Atlas" &&
                    mod.ReadSerializedString() == version,
                "Wrong MelonLoader registration or version");
        Require(
            Attribute(reader, "System.Reflection", "AssemblyConfigurationAttribute").ReadSerializedString() ==
                "Release",
            "Expected a Release build");
        Require(reader.AssemblyFiles.Count == 0 && reader.ExportedTypes.Count == 0 &&
                    reader.GetTableRowCount(TableIndex.ModuleRef) == 0,
                "Unexpected linked module or file");
        var references =
            reader.AssemblyReferences.Select(h => reader.GetString(reader.GetAssemblyReference(h).Name));
        Require(reader.AssemblyReferences.Count == References.Length &&
                    new HashSet<string>(References, StringComparer.Ordinal).SetEquals(references),
                "Unexpected or missing assembly reference");
        foreach (var handle in reader.TypeDefinitions)
            Require(reader.GetString(reader.GetTypeDefinition(handle).Name) != "UpdateTiming",
                    "ATLAS_TIMING is enabled");

        var allowed = new HashSet<string>(Launcher, StringComparer.Ordinal);
        var directory = header.ResourcesDirectory;
        var data = pe.GetSectionData(directory.RelativeVirtualAddress).GetReader(0, directory.Size);
        foreach (var item in reader.ManifestResources.Select(reader.GetManifestResource)
                     .OrderBy(r => r.Offset))
        {
            var name = reader.GetString(item.Name);
            Require(name.StartsWith("site/", StringComparison.Ordinal) && item.Implementation.IsNil &&
                        item.Attributes == ManifestResourceAttributes.Public,
                    "Invalid embedded resource: " + name);
            var path = name[5..];
            Require(allowed.Remove(path), "Unexpected or duplicate resource: " + name);
            Require(item.Offset == data.Offset, "Unaccounted data before " + name);
            var expected = read(path);
            Require(data.ReadInt32() == expected.Length &&
                        data.ReadBytes(expected.Length).AsSpan().SequenceEqual(expected),
                    "Launcher differs from web build: " + path);
            // Roslyn aligns each length-prefixed payload to eight bytes.
            while (data.Offset % 8 != 0)
                Require(data.ReadByte() == 0, "Unexpected resource padding");
        }
        Require(allowed.Count == 0 && data.RemainingBytes == 0,
                "Missing launcher resource or trailing resource data");
        foreach (var entry in pe.ReadDebugDirectory())
            Require(entry.Type == DebugDirectoryEntryType.Reproducible && entry.DataSize == 0,
                    "Unexpected debug data: " + entry.Type);
    }

    static int Main(string[] args)
    {
        try
        {
            if (args is ["--self-test"])
                SelfTest.Run();
            else if (args is [var path, var version, var root])
            {
                using var input = path == "-" ? Console.OpenStandardInput() : File.OpenRead(path);
                Check(input, version, asset => File.ReadAllBytes(Path.Combine(root, asset)));
            }
            else
                throw new ArgumentException("Expected <DLL path or -> <version> <web root> or --self-test");
            Console.WriteLine("Dargroth Live package audit passed");
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("Dargroth Live package audit failed: " + e.Message);
            return 1;
        }
    }
}
