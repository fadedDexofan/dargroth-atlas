using System;
using System.IO;
using System.Collections.Generic;
using System.Reflection;

namespace Dargroth
{
    internal sealed class WebAssets
    {
        readonly Dictionary<string, byte[]> assets = new Dictionary<string, byte[]>(StringComparer.Ordinal);

        public bool WebOnly { get; }

        public WebAssets(Assembly source)
        {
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
            WebOnly = !assets.ContainsKey("/index.html");
            if (WebOnly)
            {
                if (!assets.TryGetValue("/connect.html", out var launcher))
                    throw new InvalidDataException("Atlas index missing");
                assets.Add("/index.html", launcher);
            }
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
            return assets.TryGetValue(path, out content);
        }
    }
}
