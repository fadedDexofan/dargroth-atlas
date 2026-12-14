"""Compare wheel-to-draw timing on two sites in alternating order under Chromium."""

import argparse
import functools
import json
import math
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.name != 'frame-stats.js':
            return super().do_GET()
        text = path.read_text()
        hook = 'export function recordFrame(canvas, backend, now, pose, ready = true, drawn = true) {'
        assert text.count(hook) == 1
        # recordFrame may precede painting. Sample after the synchronous callback returns.
        body = text.replace(
            hook,
            hook + '\n if(drawn) queueMicrotask(()=>globalThis.onDraw?.(canvas.id,backend,pose));',
        ).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


MEASURE = """async ([id, frames]) => {
  const canvas = document.getElementById(id === 'exLabels' ? 'exScene' : id);
  const box = canvas.getBoundingClientRect();
  const samples = [], poses = new Set();
  let renderer, last, peak = 0;
  for (let i=0; i<frames+2; i++) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(()=>reject(Error('No draw '+id+' step '+i)),60000);
      const start = performance.now();
      window.onDraw = (key,backend,pose) => {
        if (key !== id) return;
        const now = performance.now();
        window.onDraw = null;
        clearTimeout(timer);
        renderer = backend;
        peak = Math.max(peak, performance.memory.usedJSHeapSize);
        poses.add(JSON.stringify(pose));
        if(i>=2) samples.push([now-last,now-start]);
        last = now;
        resolve();
      };
      canvas.dispatchEvent(new WheelEvent('wheel', {
        deltaY: i%8<4 ? -60 : 60, bubbles:true, cancelable:true,
        clientX:box.left+box.width/2, clientY:box.top+box.height/2
      }));
    });
  }
  if (poses.size < 2) throw Error('Static view '+id);
  return {renderer, peak, samples};
}"""


def measure(browser, url, tier, frames):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    try:
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(120000)
        loads = []
        for _ in range(2):
            page.goto(url)
            page.wait_for_selector('#steps button', state='attached')
            loads.append(page.evaluate('performance.now()'))
        page.select_option('#tier', index=tier - 1)
        page.evaluate("""async () => {
          const {enabled}=await import('./src/ui.js');
          for(let j=0;j<24;j++) enabled.add(j);
          document.getElementById('groups').dispatchEvent(new Event('change'));
        }""")
        result = {'loads': loads}
        for canvas, button in [('map', None), ('terrain', '#openRelief'), ('exLabels', '#explore3')]:
            start = page.evaluate('performance.now()')
            if button:
                page.click(button)
            if canvas == 'exLabels':
                page.wait_for_selector('#explorer[data-state=ready]')
            page.wait_for_selector('#' + canvas)
            elapsed = page.evaluate('performance.now()') - start
            page.wait_for_timeout(500)
            stats = page.evaluate(MEASURE, [canvas, frames])
            result[canvas] = dict(stats, entry=elapsed)
        assert not errors, errors
        return result
    finally:
        context.close()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('sites', nargs='+', type=Path)
    cli.add_argument('--pairs', type=int, default=5)
    cli.add_argument('--frames', type=int, default=24)
    cli.add_argument('--tiers', default='1234')
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--enable-precise-memory-info',
                '--disable-accelerated-2d-canvas',
            ],
        )
        for pair in range(args.pairs):
            for site in args.sites[:: -1 if pair % 2 else 1]:
                handler = functools.partial(Site, directory=str(site.resolve()))
                with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
                    threading.Thread(target=server.serve_forever, daemon=True).start()
                    url = f'http://127.0.0.1:{server.server_port}/?lang=en'
                    for tier in args.tiers:
                        result = measure(browser, url, int(tier), args.frames)
                        for name in ('map', 'terrain', 'exLabels'):
                            stats = result[name]
                            intervals, delays = map(sorted, zip(*stats['samples'], strict=True))
                            for key, values in [('interval', intervals), ('input', delays)]:
                                stats[key] = [
                                    values[math.ceil(len(values) * p) - 1] for p in (0.5, 0.95, 0.99)
                                ]
                            stats['over'] = [
                                sum(t > limit for t in intervals) for limit in (16.67, 33.33)
                            ]
                        print(
                            json.dumps(dict(site=str(site), pair=pair, tier=tier, **result)), flush=True
                        )
                    server.shutdown()
        browser.close()


if __name__ == '__main__':
    main()
