"""Check focus when opening and closing the map panels from their launchers."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_panel(page, opener, close, following):
    button = page.locator(opener)
    dismiss = page.locator(close)
    for key in ('Escape', 'Enter'):
        button.press('Enter')
        expect(dismiss).to_be_focused()
        page.keyboard.press('Tab')
        expect(page.locator(following)).to_be_focused()
        if key == 'Enter':
            page.keyboard.press('Shift+Tab')
            expect(dismiss).to_be_focused()
        page.keyboard.press(key)
        expect(dismiss).to_be_hidden()
        expect(button).to_be_focused()


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        for lang, width in [('ru', 390), ('en', 1220)]:
            page = browser.new_page(viewport={'width': width, 'height': 760}, service_workers='block')
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('header:not([inert])')
            check_panel(page, '#show', '#closeLayers', 'aside [data-frame-stats]')
            page.locator('#show').press('Enter')
            page.keyboard.press('Shift+Tab')
            expect(page.locator('#language' if width < 850 else '#tier')).to_be_focused()
            page.keyboard.press('Escape')
            page.keyboard.press('Tab')
            expect(page.locator('#marker')).to_be_focused()
            if width < 850:
                for opener in ('#guide', '#brief'):
                    check_panel(page, opener, '#closeRoute', '#locate')
                page.locator('#guide').press('Enter')
                page.locator('#steps button').last.press('Tab')
                expect(page.locator('main :focus')).to_have_count(0)
                page.keyboard.press('Escape')
                page.click('#brief')
                second = page.locator('#steps button').nth(1).inner_text().removeprefix('2').strip()
                page.click('#next')
                expect(page.locator('#closeRoute')).to_be_hidden()
                expect(page.locator('#brief')).to_have_text('2 · ' + second)
            else:
                page.click('#show')
                page.click('#closeLayers')
                expect(page.locator('#closeRoute')).to_be_visible()
            page.close()
        browser.close()
        print('Layers and mobile Route focus passed')


if __name__ == '__main__':
    main()
