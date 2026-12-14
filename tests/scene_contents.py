"""Exercise both a controlled fixture and the real offline catalog."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import NAMES, PREFIX, RU, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        p = b.new_page(service_workers='block')
        p.route(
            '**/prefills.json',
            lambda r: r.fulfill(json=[{'181008': ['bandage', 'bandage', *([None] * 5)]}, {}, {}, {}]),
        )
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.click('#directory')
        p.select_option('#kind', '7')
        p.fill('#term', NAMES['de']['bandage'])
        result = p.locator('#libRows article[data-group="7"]')
        expect(result).to_have_count(1)
        expect(result).to_contain_text('Scene items · Bandage ×2')
        expect(result).to_contain_text('Unidentified item ×5')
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
        # A cached view must respect spoiler changes in both directions.
        result.locator('button').click()
        p.click('#openRelief')
        expect(p.locator('#decor3')).to_be_disabled()
        expect(p.locator('#read3')).not_to_contain_text('Bandage')
        p.click('#reliefClose')
        p.click('#close')
        p.click('#show')
        p.uncheck('#veil')
        p.click('#closeLayers')
        p.click('#directory')
        p.select_option('#kind', '7')
        p.fill('#term', '181008')
        result.locator('button').click()
        p.click('#openRelief')
        expect(p.locator('#decor3')).to_be_enabled()
        expect(p.locator('#read3')).to_contain_text('Bandage ×2')
        p.close()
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
        for term in ('item_coin', NAMES['ru']['item_coin'], NAMES['zh']['item_coin']):
            p.fill('#term', term)
            expect(result).to_have_count(16)
        p.fill('#term', '185207')
        coin = NAMES['ru']['item_coin']
        expect(result.locator('.inventoryItem')).to_have_text(
            [
                NAMES['ru']['lamp_white'],
                NAMES['ru']['bottle_usual'] + ' ×3',
                coin + ' ×3',
            ]
        )
        p.fill('#term', '181731')
        expect(result.locator('.inventoryItem')).to_have_text([coin + ' ×3'])
        p.fill('#term', NAMES['hu']['legendary_crossbow'])
        expect(result).to_have_count(1)
        expect(result).to_contain_text('#324458')
        expect(result).to_contain_text(RU['Possible loot'])
        expect(result.locator('.inventoryItem')).to_have_count(9)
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
        # Tap the floor and the marker again before the next animation frame.
        # The inventory closing changes the available height of the canvas.
        values = p.locator('#terrain').evaluate("""canvas => {
            const tap = (dx,dy) => {
                const {left,top,width,height} = canvas.getBoundingClientRect();
                const init = {clientX:left+width/2+dx, clientY:top+height/2+dy,
                              pointerId:1, pointerType:'mouse', bubbles:true};
                for(const type of ['pointerdown','pointerup'])
                    canvas.dispatchEvent(new PointerEvent(type, init));
                return [height, document.querySelector('#read3').textContent];
            };
            return [tap(0,100),tap(0,0)];
        }""")
        assert values[0][0] < values[1][0], values
        assert '×5' not in values[0][1] and '×5' in values[1][1], values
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
