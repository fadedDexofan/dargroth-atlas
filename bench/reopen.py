"""Measure returning from the plan to the same chest in relief on a phone viewport."""

import argparse
import functools
import os
import statistics
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from search import Handler

# The click handler resolves after scene setup. Two ticks also include canvas drawing
# and a chance to present the result. The first opening is reported separately.
SCRIPT = """async () => {
 const get = id => document.getElementById(id);
 const tick = () => new Promise(requestAnimationFrame);
 const samples = [];
 for(let i=0; i<9; i++) {
   await tick();
   const t = performance.now();
   await get('openRelief').onclick();
   const ready = performance.now();
   await tick();
   await tick();
   const end = performance.now();
   if(!get('relief').open || get('terrain').width < 300 ||
      !get('read3').textContent.includes('×5')) throw Error('Chest selection lost');
   samples.push([ready-t, end-t]);
   const closed = new Promise(resolve=>get('relief').addEventListener('close',resolve,{once:true}));
   get('reliefClose').click();
   await closed;
 }
 return samples;
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('docs'))
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.docs.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        page.click('#directory')
        page.fill('#term', '205877')
        page.locator('#libRows article button').click()
        first, *repeat = page.evaluate(SCRIPT)
        print('First setup and two ticks (ms)', *map(round, first))
        print(
            'Repeat medians (ms)',
            *(round(statistics.median(col), 1) for col in zip(*repeat, strict=True)),
        )
        browser.close()


if __name__ == '__main__':
    main()
