#if ATLAS_TIMING
using System;
using System.Diagnostics;
using System.Globalization;

namespace Dargroth
{
    // Diagnostic build only. Keep sorting, formatting and logging outside the sample.
    internal sealed class UpdateTiming
    {
        const int Window = 600;
        readonly long[] all = new long[Window];
        readonly long[] active = new long[Window];
        long started;
        int frames, samples;
        internal bool Processing;

        internal void Begin()
        {
            Processing = false;
            started = Stopwatch.GetTimestamp();
        }

        internal string End()
        {
            var elapsed = Stopwatch.GetTimestamp() - started;
            all[frames++] = elapsed;
            if (Processing)
                active[samples++] = elapsed;
            if (frames < Window)
                return null;
            var result = "Atlas timings (ms) " + Summary("all", all, frames) + " " +
                         Summary("active", active, samples);
            frames = samples = 0;
            return result;
        }

        static string Summary(string label, long[] ticks, int count)
        {
            if (count == 0)
                return label + " n=0";
            Array.Sort(ticks, 0, count);
            double Percentile(int p) => ticks[(count * p + 99) / 100 - 1] * 1000d / Stopwatch.Frequency;
            return string.Format(CultureInfo.InvariantCulture,
                                 "{0} n={1} p50={2:F4} p95={3:F4} p99={4:F4} max={5:F4}", label, count,
                                 Percentile(50), Percentile(95), Percentile(99), Percentile(100));
        }
    }
}
#endif
