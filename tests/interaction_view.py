"""Check clickable 3D wall geometry, return links and the encounter layer."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer

# Locate a pixel on the highlighted wall contour, outside the marker's hit radius.
EDGE = script('tests/map-probes.ts', 'wallEdge')


def check_rope(page):
    """The IV rope's pivot is high above the local landing, near a spider web."""
    page.select_option('#tier', index=3)
    page.click('#directory')
    page.select_option('#which', '')
    page.fill('#term', '#308594')
    page.locator('#libRows button').first.click()
    expect(page.locator('#info')).to_contain_text('#308594')
    page.click('#reliefBtn')
    page.wait_for_selector('#explorer[data-state=ready]')
    coords = page.locator('#exCoords')
    page.click('#exWalk')
    expect(coords).to_contain_text('X 150.4 Z 313.5 Y 0.0')
    page.click('#exOrbit')
    expect(coords).to_contain_text('X 155.1 Z 314.4 Y 7.8')
    # The selected pin stays centred over the original rope model.
    box = page.locator('#exScene').bounding_box()
    page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    expect(page.locator('#exCard b')).to_have_text('Rope')
    link = page.locator('#exLinks button')
    expect(link).to_contain_text('Leads to')
    link.click()
    expect(coords).to_contain_text('X 143.6 Z 198.3 Y 0.0')
    link.click()
    expect(coords).to_contain_text('X 155.1 Z 314.4 Y 7.8')
    link.click()
    page.click('#exWalk')
    expect(coords).to_contain_text('X 143.4 Z 197.5 Y 0.2')
    page.keyboard.down('w')
    try:
        expect(coords).not_to_contain_text('X 143.4 Z 197.5')
    finally:
        page.keyboard.up('w')
    page.click('#exOptions')
    page.click('#exHome')
    expect(coords).to_contain_text('X 150.4 Z 313.5 Y 0.0')

    # A linked destination keeps its own landing when the camera closes the card.
    page.click('#exOrbit')
    expect(coords).to_contain_text('X 155.1 Z 314.4 Y 7.8')
    page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    expect(link).to_contain_text('Leads to')
    link.click()
    page.click('#exWalk')
    expect(coords).to_contain_text('X 143.4 Z 197.5 Y 0.2')
    page.click('#exExit')
    expect(page.locator('#object3')).to_have_text('Rope')
    expect(page.locator('#pair3')).to_contain_text('#308594')
    page.click('#explore3')
    page.wait_for_selector('#explorer[data-state=ready]')
    page.click('#exWalk')
    expect(coords).to_contain_text('X 143.4 Z 197.5 Y 0.2')

    # Scrolling away in Walk returns the new position, just like a keyboard move.
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.mouse.wheel(0, -120)
    expect(coords).not_to_contain_text('X 143.4 Z 197.5')
    page.click('#exPlan')
    expect(page.locator('#info')).to_be_hidden()
    assert page.evaluate(script('tests/map-probes.ts', 'ringOffset')) is None


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
        )
        p = b.new_page(viewport={'width': 1024, 'height': 700})
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(90000)
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.click('#directory')
        p.fill('#term', '181506')
        p.locator('#libRows button').first.click()
        expect(p.locator('#info')).to_contain_text('Face the wall')
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        # Await presentation before sampling the overlay. The scene streams
        # independently of the canvas used for picking.
        p.screenshot()
        edge = p.evaluate(EDGE)
        assert edge, p.inner_text('#exCoords')
        p.mouse.click(*edge)
        expect(p.locator('#exCard b')).to_have_text('Secret door')
        expect(p.locator('#exLinks button')).to_contain_text('Opens together')
        p.click('#exLinks button')
        p.click('#exLocate')
        assert '#182403' in p.locator('#info details').text_content()
        p.click('#info .pointLinks button')
        assert '#181506' in p.locator('#info details').text_content()
        print('Wall contour and paired door round trip')
        p.click('#close')
        p.click('#directory')
        p.fill('#term', '178790')
        p.locator('#libRows button').first.click()
        expect(p.locator('#info')).to_contain_text('Can call')
        p.locator('#info .pointLinks button').first.click()
        expect(p.locator('#info')).to_contain_text(
            'The creature may move, appear later or be absent in your run.'
        )
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        p.click('#exOptions')
        expect(p.locator('#exEnemies')).to_be_checked()
        p.uncheck('#exEnemies')
        p.click('#exHide')
        p.click('#exExit')
        expect(p.locator('#isoEnemies')).not_to_be_checked()
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        check_rope(p)
        b.close()
        assert not errors, errors
        print('Creature call zone, possible placement and layer toggle')


if __name__ == '__main__':
    main()
