"""Exercise both a controlled fixture and the real offline catalog."""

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
        p = b.new_page()
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=ru')
        p.evaluate('navigator.serviceWorker.ready')
        p.context.set_offline(True)
        p.reload()
        p.click('#directory')
        expect(p.locator('#kind option[value="scene"]')).to_have_count(1)
        p.select_option('#kind', 'scene')
        result = p.locator('#libRows article[data-group="7"]')
        expect(result).to_have_count(30)
        p.select_option('#which', '')
        expect(result).to_have_count(76)
        p.fill('#term', 'ring_teralixor')
        expect(result).to_have_count(1)
        expect(result).to_contain_text('#328587')
        expect(p.locator('#libInfo')).to_contain_text('76')
        p.fill('#term', '185207')
        expect(result).to_contain_text('×2')
        expect(result).to_contain_text('×5')
        p.fill('#term', '181731')
        expect(result).to_contain_text('×3')
        p.fill('#term', '205877')
        expect(result).to_contain_text('×5')
        result.locator('button').click()
        expect(p.locator('#info')).to_contain_text('×5')
        p.click('#openRelief')
        expect(p.locator('#read3')).to_contain_text('×5')
        # Tap the lid of chest 205877 well outside its icon. The centre
        # remains the inspected position through top view and button zoom.
        p.click('#top3')
        for _ in range(5):
            p.click('#plus3')
        p.wait_for_function("document.querySelector('#pitch3').textContent === '90°'")
        for offset in (36, 0):
            box = p.locator('#terrain').bounding_box()
            p.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2 + 100)
            expect(p.locator('#read3')).not_to_contain_text('×5')
            box = p.locator('#terrain').bounding_box()
            p.mouse.click(box['x'] + box['width'] / 2 + offset, box['y'] + box['height'] / 2)
            expect(p.locator('#read3')).to_contain_text('×5')
            expect(p.locator('#read3')).not_to_contain_text('Y 0')
        p.context.set_offline(False)
        p.click('#explore3')
        expect(p.locator('#exCard')).to_be_visible()
        expect(p.locator('#exCard p')).to_contain_text('×5')
        p.click('#exDismiss')
        expect(p.locator('#exCard')).to_be_hidden()
        p.click('#exExit')
        p.click('#reliefClose')
        p.click('#close')
        p.click('#show')
        p.check('#veil')
        p.click('#closeLayers')
        p.click('#directory')
        expect(p.locator('#kind option[value="scene"]')).to_have_count(0)
        p.fill('#term', 'ring_teralixor')
        expect(result).to_have_count(0)
        b.close()
        print('Scene lists, translations, relief and spoiler checks passed')


if __name__ == '__main__':
    main()
