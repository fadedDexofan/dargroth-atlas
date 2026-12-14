"""Time six search inputs including synchronous layout, with a warm catalog and a fresh page per build."""

import argparse
import functools
import os
import statistics
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


SCRIPT = """async () => {
 const term=document.querySelector('#term'), list=document.querySelector('#libRows'), stats=[];
 for(const q of ['', '2','20','205','2058','20587','205877']){
   await new Promise(requestAnimationFrame);
   const t=performance.now();
   term.value=q;
   term.dispatchEvent(new Event('input'));
   void list.offsetHeight;
   stats.push([performance.now()-t,list.querySelectorAll('article').length]);
 }
 return stats;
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
        times = []
        for _ in range(6):
            rows = page.evaluate(SCRIPT)
            assert [count for _, count in rows] == [982, 712, 279, 24, 13, 10, 1]
            times.append(sum(ms for ms, _ in rows[1:]))
        print('Six input events in ms after warm-up', times[1:])
        print('Median ms', round(statistics.median(times[1:]), 2))
        browser.close()


if __name__ == '__main__':
    main()
