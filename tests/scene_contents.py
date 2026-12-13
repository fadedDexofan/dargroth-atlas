"""Use a synthetic scene list without writing any test items to the catalog."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import NAMES, PREFIX, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        p = b.new_page(service_workers='block')
        p.route(
            '**/prefills.json',
            lambda r: r.fulfill(json=[{'181008': ['bandage', 'bandage']}, {}, {}, {}]),
        )
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.click('#directory')
        p.select_option('#kind', '7')
        p.fill('#term', NAMES['de']['bandage'])
        result = p.locator('#libRows article[data-group="7"]')
        expect(result).to_have_count(1)
        expect(result).to_contain_text('Scene items · Bandage ×2')
        result.locator('button').click()
        expect(p.locator('#info')).to_contain_text('Scene items · Bandage ×2')
        p.click('#openRelief')
        expect(p.locator('#read3')).to_contain_text('Bandage ×2')
        p.click('#reliefClose')
        p.click('#close')
        p.click('#show')
        p.check('#veil')
        p.click('#closeLayers')
        p.click('#directory')
        p.select_option('#kind', '7')
        p.fill('#term', NAMES['de']['bandage'])
        expect(result).to_have_count(0)
        p.fill('#term', '181008')
        expect(result).not_to_contain_text('Bandage')
        b.close()
        print('Scene lists, translations, relief and spoiler checks passed')


if __name__ == '__main__':
    main()
