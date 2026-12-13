"""Exercise real relief input at four tier goals. Record RAF intervals, paint times and settled views."""

import argparse
import functools
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.name != 'relief.js':
            return super().do_GET()
        source = path.read_text().replace(
            '  function render() {',
            """  function render() {
          const t=performance.now();
          paintView();
          window.sample=[performance.now()-t,targets?.length];
        }
        function paintView() {""",
        )
        body = source.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


SCRIPT = """async (frames)=>{
const c=document.querySelector('#terrain'), tick=()=>new Promise(r=>requestAnimationFrame(r));
const out={};
for(const part of ['turn','pan','zoom']){
 const stats=[];
 await tick();
 let prev=performance.now();
 c.setPointerCapture=()=>{};
 c.onpointerdown({pointerId:1,button:0,offsetX:450,offsetY:350});
 for(let j=1;j<=frames;j++){
  window.sample=null;
  if(part==='zoom') c.onwheel({preventDefault(){},deltaY:j<=frames/2?-45:45,offsetX:470,offsetY:310});
  else c.onpointermove({pointerId:1,buttons:1,shiftKey:part==='pan',offsetX:450+j*7,offsetY:350+j*2});
  await tick();
  const now=performance.now();
  if(!window.sample)throw Error('frame not painted');
  stats.push([...window.sample,now-prev]);
  prev=now;
 }
 c.onpointercancel({pointerId:1});
 out[part]=stats;
}
return out;
}
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('docs'))
    parser.add_argument('--output', type=Path, default=Path('bench-results/relief'))
    parser.add_argument('--frames', type=int, default=16)
    parser.add_argument('--tiers', default='1234')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with (
        ThreadingHTTPServer(
            ('127.0.0.1', 0), functools.partial(Handler, directory=str(args.docs))
        ) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(viewport={'width': 1280, 'height': 800}, service_workers='block')
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        page.wait_for_selector('#steps button', state='attached')
        for n in args.tiers:
            page.select_option('#tier', index=int(n) - 1)
            page.click('#openRelief')
            page.click('#goal3')
            page.wait_for_timeout(550)
            results = page.evaluate(SCRIPT, args.frames)
            page.wait_for_timeout(450)
            page.locator('#terrain').screenshot(path=args.output / f'{n}.png')
            page.click('#reliefClose')
            for name, stats in results.items():
                print(
                    n,
                    name,
                    [
                        [
                            round(sorted(r[k] for r in stats)[int((len(stats) - 1) * p)], 1)
                            for p in (0.5, 0.95)
                        ]
                        for k in (0, 2)
                    ],
                    flush=True,
                )
            (args.output / f'{n}.json').write_text(json.dumps(results))
        browser.close()
        server.shutdown()
        assert not errors, errors


if __name__ == '__main__':
    main()
