using System;
using System.Diagnostics;
using System.Net;
using System.IO;
using System.Threading;
using System.Text;

namespace Dargroth
{
    internal sealed class Server : IDisposable
    {
        internal const string Url = "http://127.0.0.1:19747/";
        readonly HttpListener http = new HttpListener();
        readonly WebAssets assets;
        readonly string world;
        internal const string Idle = "{\"live\":false}";
        internal volatile string State = Idle;
        internal volatile LootSnapshot Loot;
        long requestedUntil, creaturesUntil;
        static readonly byte[] Unknown = Encoding.UTF8.GetBytes("null");

        internal bool WantsLoot => Stopwatch.GetTimestamp() < Interlocked.Read(ref requestedUntil);

        internal bool WantsCreatures => Stopwatch.GetTimestamp() < Interlocked.Read(ref creaturesUntil);

        public Server(WebAssets page, string worldDirectory)
        {
            world = worldDirectory;
            assets = page;
            http.Prefixes.Add(Url);
            http.Start();
            new Thread(Listen) { IsBackground = true, Name = "Atlas HTTP" }.Start();
        }

        void Listen()
        {
            while (http.IsListening)
            {
                try
                {
                    var ctx = http.GetContext();
                    ThreadPool.QueueUserWorkItem(
                        _ => Reply(ctx));
                }
                catch (Exception)
                {
                    if (!http.IsListening)
                        return;
                    Thread.Sleep(100);
                }
            }
        }

        // Only immutable, content-addressed map files and the fixed manifest.
        // Keep large geometry out of the embedded assembly and the Unity thread.
        void SendWorld(HttpListenerRequest req, HttpListenerResponse response)
        {
            string name = req.Url.AbsolutePath.Substring("/world/".Length);
            bool index = name == "index.json";
            if (req.Headers["X-Atlas-World"] != "1" ||
                (!index && !System.Text.RegularExpressions.Regex.IsMatch(name, @"\A[0-9a-f]{64}\.bin\z")))
            {
                response.StatusCode = 403;
                return;
            }
            if (!WebAssets.RegularFile(Path.GetDirectoryName(world), "World/" + name, out var file))
            {
                response.StatusCode = index ? 204 : 404;
                return;
            }
            response.ContentType = index ? "application/json" : "application/octet-stream";
            response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
            if (!index)
                response.Headers["Cache-Control"] = "private, max-age=31536000, immutable";
            using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 32768,
                                               FileOptions.SequentialScan))
            {
                response.ContentLength64 = stream.Length;
                stream.CopyTo(response.OutputStream, 32768);
            }
        }

        void Reply(HttpListenerContext ctx)
        {
            try
            {
                var req = ctx.Request;
                using (var r = ctx.Response)
                {
                    r.Headers["Cache-Control"] = "no-store";
                    r.Headers["X-Content-Type-Options"] = "nosniff";
                    r.Headers["Content-Security-Policy"] =
                        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
                        "style-src 'self' 'unsafe-inline'; img-src " +
                        "'self' data:; frame-ancestors 'none'; base-uri 'none'";
                    if (req.HttpMethod != "GET" || req.Headers["Host"] != "127.0.0.1:19747" ||
                        !IPAddress.IsLoopback(req.RemoteEndPoint.Address) ||
                        (req.Headers["Origin"] != null && req.Headers["Origin"] != "http://127.0.0.1:19747"))
                    {
                        r.StatusCode = 403;
                        return;
                    }
                    byte[] payload;
                    if (req.Url.AbsolutePath == "/state")
                    {
                        r.ContentType = "application/json; charset=utf-8";
                        if (req.QueryString["loot"] == "1")
                            Interlocked.Exchange(ref requestedUntil,
                                                 Stopwatch.GetTimestamp() + 3 * Stopwatch.Frequency);
                        if (req.QueryString["creatures"] == "1")
                            Interlocked.Exchange(ref creaturesUntil,
                                                 Stopwatch.GetTimestamp() + 3 * Stopwatch.Frequency);
                        payload = Encoding.UTF8.GetBytes(State);
                    }
                    else if (!assets.WebOnly &&
                             req.Url.AbsolutePath.StartsWith("/world/", StringComparison.Ordinal))
                    {
                        SendWorld(req, r);
                        return;
                    }
                    else if (!assets.WebOnly &&
                             req.Url.AbsolutePath.StartsWith("/local/", StringComparison.Ordinal))
                    {
                        var name = req.Url.AbsolutePath.Substring(7);
                        if (req.Headers["X-Atlas-Local"] != "1" ||
                            (name != "containers-1.bin" && name != "containers-2.bin" &&
                             name != "containers-3.bin" && name != "containers-4.bin"))
                        {
                            r.StatusCode = 403;
                            return;
                        }
                        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                        if (home.Length == 0 ||
                            !WebAssets.RegularFile(home, ".dargroth-atlas/v0.4/" + name, out var path))
                        {
                            r.StatusCode = 204;
                            return;
                        }
                        r.ContentType = "application/octet-stream";
                        r.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
                        using (var stream = File.OpenRead(path))
                        {
                            r.ContentLength64 = stream.Length;
                            stream.CopyTo(r.OutputStream);
                        }
                        return;
                    }
                    else if (req.Url.AbsolutePath == "/loot")
                    {
                        r.ContentType = "application/json; charset=utf-8";
                        payload = WantsLoot || WantsCreatures ? Loot?.Payload.Value ?? Unknown : Unknown;
                    }
                    else
                    {
                        if (!assets.TryRead(req.Url.AbsolutePath, out payload, out var mime))
                        {
                            r.StatusCode = 404;
                            return;
                        }
                        r.ContentType = mime;
                    }
                    r.ContentLength64 = payload.Length;
                    r.OutputStream.Write(payload, 0, payload.Length);
                }
            }
            catch (Exception)
            {
                try
                {
                    ctx.Response.Abort();
                }
                catch
                {
                }
            }
        }

        public void Dispose()
        {
            http.Close();
        }
    }
}
