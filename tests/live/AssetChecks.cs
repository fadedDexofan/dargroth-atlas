using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using Dargroth;

internal static class AssetChecks
{
    static void Require(bool condition, string name)
    {
        if (!condition)
            throw new InvalidOperationException(name);
    }

    static string Record(string name, string content) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(content))).ToLowerInvariant() + "  " + name
        + "\n";

    internal static void Run()
    {
        var temp = Directory.CreateTempSubdirectory();
        try
        {
            var root = temp.FullName;
            var map = Directory.CreateDirectory(Path.Combine(root, "Map")).FullName;
            var src = Directory.CreateDirectory(Path.Combine(map, "src")).FullName;
            var index = Path.Combine(map, "index.html");
            var script = Path.Combine(src, "main.js");
            var manifest = Path.Combine(map, "manifest.sha256");
            WebAssets Load() => new WebAssets(typeof(AssetChecks).Assembly, root);
            var page = Load();
            Require(page.WebOnly && page.TryRead("/", out _, out _), "No launcher");
            File.WriteAllText(index, "map");
            File.WriteAllText(script, "module");
            File.WriteAllText(Path.Combine(src, "secret.js"), "unlisted");
            var signed = Record("index.html", "map") + Record("src/main.js", "module");
            File.WriteAllText(manifest, signed + Record("../secret.js", "unlisted"));
            Require(Load().WebOnly, "Forged manifest accepted");
            File.WriteAllText(manifest, signed);
            File.Delete(script);
            Require(Load().WebOnly, "Incomplete map accepted");
            File.WriteAllText(script, "module");
            page = Load();
            Require(!page.WebOnly, "Valid map rejected");
            Require(page.TryRead("/", out var content, out _) && Encoding.UTF8.GetString(content) == "map",
                    "Wrong root");
            Require(page.TryRead("/connect.html", out var launcher, out _) && launcher.Length > 3,
                    "Connection page missing");
            Require(page.TryRead("/src/main.js", out _, out var mime) && mime.StartsWith("text/javascript"),
                    "JS missing");
            foreach (var path in new[] { "/src/secret.js", "/manifest.sha256", "../src/main.js",
                                         "/src/../index.html", "/src/%2e/main.js", "/src\\main.js",
                                         "/data/v0.4/world/index.json" })
                Require(!page.TryRead(path, out _, out _), path);
            File.WriteAllText(script, "modified");
            Require(!page.TryRead("/src/main.js", out _, out _), "Modified asset accepted");
            Require(Load().WebOnly, "Corrupt startup module accepted");
            File.WriteAllText(script, "module");
            File.WriteAllText(index, "new");
            Require(Load().WebOnly, "Unexpected index accepted");
            File.WriteAllText(index, "map");
            if (!OperatingSystem.IsWindows())
            {
                var outside = Path.Combine(root, "other.js");
                File.WriteAllText(outside, "module");
                File.Delete(script);
                File.CreateSymbolicLink(script, outside);
                Require(Load().WebOnly, "Linked map file accepted at startup");
                Require(!page.TryRead("/src/main.js", out _, out _), "File link accepted");
                File.Delete(script);
                File.Delete(Path.Combine(src, "secret.js"));
                Directory.Delete(src);
                File.Move(outside, Path.Combine(root, "main.js"));
                Directory.CreateSymbolicLink(src, root);
                Require(Load().WebOnly, "Linked map directory accepted at startup");
                Require(!page.TryRead("/src/main.js", out _, out _), "Directory link accepted");
                Directory.Delete(src);
            }
            Console.WriteLine("Launcher and optional map checks passed.");
        }
        finally
        {
            temp.Delete(true);
        }
    }
}

// SHA-256 of the two-line test manifest, mirroring the packaging step.
internal static class MapSignature
{
    public const string Digest = "aa783918aab551397b92e210caaf3a62055ba93ee90592ba0f5b9184895b9db0";
}
