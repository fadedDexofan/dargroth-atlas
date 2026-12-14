using System;
using System.IO;
using System.Collections.Generic;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Dargroth
{
    internal sealed class WebAssets
    {
        readonly Dictionary<string, byte[]> assets = new Dictionary<string, byte[]>(StringComparer.Ordinal);

        readonly Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.Ordinal);
        readonly string atlas;

        public bool WebOnly => map.Count == 0;

        public WebAssets(Assembly source, string atlasDirectory)
        {
            atlas = atlasDirectory;
            foreach (var name in source.GetManifestResourceNames())
            {
                if (!name.StartsWith("site/", StringComparison.Ordinal))
                    continue;
                string path = name.Substring(4).Replace('\\', '/');
                using (var file = source.GetManifestResourceStream(name)) using (var output =
                                                                                     new MemoryStream())
                {
                    file.CopyTo(output);
                    assets.Add(path, output.ToArray());
                }
            }
            if (!assets.TryGetValue("/connect.html", out var launcher))
                throw new InvalidDataException("Connection launcher missing");
            LoadMap(MapSignature.Digest);
            if (WebOnly)
                assets.Add("/index.html", launcher);
        }

        static string Digest(byte[] bytes)
        {
            using (var hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(bytes))
                .Replace("-", "")
                .ToLowerInvariant();
        }

        // Only follow paths below the configured data directory. Check every
        // component again at read time, including directory junctions.
        internal static bool RegularFile(string root, string relative, out string path)
        {
            path = root;
            if (!Directory.Exists(root) || (File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0)
                return false;
            foreach (string part in relative.Split('/'))
            {
                if (part != ".dargroth-atlas" &&
                    !Regex.IsMatch(part, @"\A[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\z"))
                    return false;
                path = Path.Combine(path, part);
                if ((!Directory.Exists(path) && !File.Exists(path)) ||
                    (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    return false;
            }
            return File.Exists(path);
        }

        bool ReadFile(string name, string digest, out byte[] content)
        {
            content = null;
            try
            {
                if (string.IsNullOrEmpty(digest) || !RegularFile(atlas, "Map/" + name, out var path))
                    return false;
                var data = File.ReadAllBytes(path);
                if (Digest(data) != digest)
                    return false;
                content = data;
                return true;
            }
            catch (IOException)
            {
                return false;
            }
            catch (UnauthorizedAccessException)
            {
                return false;
            }
        }

        void LoadMap(string digest)
        {
            if (!ReadFile("manifest.sha256", digest, out var manifest))
                return;
            var files = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (string line in System.Text.Encoding.ASCII.GetString(manifest).Split(
                         new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Regex.IsMatch(
                        line, @"\A[0-9a-f]{64}  " + @"(?:index\.html|src/[a-z0-9_-]+\.(?:js|wasm)|styles/" +
                                  @"[a-z0-9_-]+\.css|data/v0\.4/(?:art/)?[a-z0-9_-]+\.(?:json|bin))\z"))
                    return;
                var key = "/" + line.Substring(66);
                if (assets.ContainsKey(key) || files.ContainsKey(key))
                    return;
                files.Add(key, line.Substring(0, 64));
            }
            // An interrupted copy must leave the launcher usable. Check every
            // path before switching modes. Hash larger assets only on demand.
            try
            {
                foreach (var key in files.Keys)
                    if (!RegularFile(atlas, "Map" + key, out _))
                        return;
            }
            catch (IOException)
            {
                return;
            }
            catch (UnauthorizedAccessException)
            {
                return;
            }
            if (!files.TryGetValue("/index.html", out var index) || !ReadFile("index.html", index, out _) ||
                !files.TryGetValue("/src/main.js", out var main) || !ReadFile("src/main.js", main, out _))
                return;
            foreach (var item in files)
                map.Add(item.Key, item.Value);
        }

        public bool TryRead(string path, out byte[] content, out string mime)
        {
            if (path == "/")
                path = "/index.html";
            switch (Path.GetExtension(path))
            {
            case ".txt":
                mime = "text/plain; charset=utf-8";
                break;
            case ".wasm":
                mime = "application/wasm";
                break;
            case ".bin":
                mime = "application/octet-stream";
                break;
            case ".js":
                mime = "text/javascript; charset=utf-8";
                break;
            case ".css":
                mime = "text/css; charset=utf-8";
                break;
            case ".json":
                mime = "application/json; charset=utf-8";
                break;
            case ".html":
                mime = "text/html; charset=utf-8";
                break;
            case ".svg":
                mime = "image/svg+xml";
                break;
            default:
                content = null;
                mime = null;
                return false;
            }
            if (assets.TryGetValue(path, out content))
                return true;
            return map.TryGetValue(path, out var digest) && ReadFile(path.Substring(1), digest, out content);
        }
    }
}
