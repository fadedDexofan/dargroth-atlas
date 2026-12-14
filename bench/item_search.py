"""Measure filtering and clearing armor searches in the desktop Guide, including layout."""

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
  const input = document.querySelector('#labBody input[type=search]');
  const list = document.querySelector('.itemGrid');
  const original = [...list.children], seen = new Set(original), samples = [];
  const {equipment} = await import('./src/catalog.js');
  const {normalizeName} = await import('./src/item-search.js');
  for (const query of ['d', 'da', 'das', 'da', 'd', '', 'r', 'ru', 'rus', 'rust', 'rusty', '']) {
    await new Promise(requestAnimationFrame);
    const t = performance.now();
    input.value = query;
    input.dispatchEvent(new Event('input'));
    void list.offsetHeight;
    samples.push(performance.now() - t);
    const cards = [...list.children];
    const expected = equipment.armor.filter(item => item.search.includes(normalizeName(query)));
    if (!expected.length || cards.length !== expected.length ||
      cards.some((card, i) => card.dataset.item !== expected[i].id)) throw Error('Results changed: ' + query);
    cards.forEach(card => seen.add(card));
  }
  return [samples, seen.size - original.length];
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--items', type=Path, help='Override the built items.js for a comparison')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.docs.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(viewport={'width': 1440, 'height': 900}, service_workers='block')
        if args.items:
            page.route('**/src/items.js', lambda route: route.fulfill(path=args.items))
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=en')
        page.click('#labButton')
        page.locator('#labTabs button').nth(2).click()
        results = [page.evaluate(SCRIPT) for _ in range(8)][1:]
        print('Chromium', browser.version, 'new cards per sequence', [n for _, n in results])
        totals = [sum(samples) for samples, _ in results]
        print(
            '12 inputs, ms',
            [round(t, 2) for t in totals],
            'median',
            round(statistics.median(totals), 2),
        )
        print(
            'Input p95, ms',
            round(statistics.quantiles([t for times, _ in results for t in times], n=20)[18], 2),
        )
        browser.close()


if __name__ == '__main__':
    main()
