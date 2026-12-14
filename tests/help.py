"""Check help in context, keyboard access and connection changes on a Pages URL."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def topic(page, trigger, section):
    button = page.locator('#' + trigger)
    button.click()
    dialog = page.locator('#helpDialog')
    expect(dialog).to_be_visible()
    expect(dialog.locator('details[open]')).to_have_attribute('data-topic', section)
    assert dialog.locator('details[open] summary').evaluate("""el => {
      const r=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    }""")
    # The open attribute clears before Chromium delivers the native close
    # event. Finish this dialog's lifecycle before clicking the next trigger.
    dialog.evaluate("""el => {
        el.dataset.awaitClose = 'true';
        el.addEventListener('close', () => delete el.dataset.awaitClose, {once: true});
    }""")
    page.keyboard.press('Escape')
    expect(dialog).not_to_be_visible()
    expect(dialog).not_to_have_attribute('data-await-close', 'true')
    expect(button).to_be_focused()


def check_header(page, lang):
    for w, h in [
        (320, 568),
        (375, 740),
        (460, 320),
        (480, 320),
        (500, 320),
        (560, 760),
        (568, 320),
        (844, 390),
        (850, 720),
        (1031, 760),
        (1161, 760),
        (1221, 760),
        (1280, 760),
    ]:
        page.set_viewport_size(dict(width=w, height=h))
        # Let the map react to each resize before sampling the header.
        assert page.locator('header').evaluate(
            """async (header, size) => {
            await new Promise(requestAnimationFrame);
            if (innerWidth !== size[0] || innerHeight !== size[1]) return false;
            return [...header.querySelectorAll('select, button')].every(e => {
                const r=e.getBoundingClientRect();
                return r.width>=32 && r.left>=0 && r.right<=innerWidth+.1 &&
                  e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            });
        }""",
            [w, h],
        ), (w, h, lang)


def check(browser, url, lang):
    page = browser.new_page()
    page.goto(url + '?lang=' + lang)
    page.wait_for_selector('header:not([inert])')
    page.set_default_timeout(7000)

    def label(key):
        return RU[key] if lang == 'ru' else key

    dialog = page.locator('#helpDialog')
    expect(dialog).not_to_be_visible()
    expect(page.locator('#showHelp')).to_have_accessible_name(label('Map help'))
    check_header(page, lang)
    # A full-length run name must leave room for help and the language switch.
    page.click('#runButton')
    page.fill('#runName', 'W' * 42)
    page.press('#runName', 'Enter')
    expect(page.locator('#runButton')).to_contain_text('W' * 42)
    check_header(page, lang)
    page.keyboard.press('?')
    expect(dialog).to_be_visible()
    expect(dialog.locator('details')).to_have_count(8)
    expect(dialog.locator('details[open]')).to_contain_text('205877')
    expect(dialog.locator('[data-topic=offline] #offlineStatus')).to_have_text(
        label('Available offline'), timeout=20000
    )
    page.click('#closeHelp')
    expect(page.get_by_text(label('Available offline'), exact=True)).not_to_be_visible()
    page.context.set_offline(True)
    expect(page.locator('#connectionWarning')).to_have_text(label('Offline'))
    page.context.set_offline(False)
    expect(page.locator('#connectionWarning')).to_be_empty()
    for w, h in [(1280, 760), (320, 568)]:
        page.set_viewport_size(dict(width=w, height=h))
        topic(page, 'showHelp', 'find')
        page.click('#labButton')
        expect(page.locator('#lab:modal')).to_be_visible()
        expect(page.locator('#labTabs button').first).to_have_attribute('aria-selected', 'true')
        for i, section in enumerate(['items', 'runs', 'items', 'guide', 'items']):
            page.locator('#labTabs button').nth(i).click()
            expect(page.locator('#lab').get_by_text(label('Item list'), exact=True)).to_have_count(1)
            topic(page, 'labHelp', section)
            expect(page.locator('#labTabs button').nth(i)).to_have_attribute('aria-selected', 'true')
        page.click('#labClose')
    page.click('#openRelief')
    page.click('#settings3')
    topic(page, 'reliefHelp', 'relief')
    page.click('#closeSettings3')
    page.click('#explore3')
    page.click('#exOptions', timeout=30000)
    topic(page, 'cameraHelp', 'camera')
    page.close()
    print(lang, 'help, dialogs, header and offline status passed')


if __name__ == '__main__':
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            # Match visual_layout.py. Keep the 2D resize loop off SwiftShader
            # while still exercising the real WebGL camera and help controls.
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-accelerated-2d-canvas',
            ],
        )
        for lang in ['en', 'ru']:
            check(browser, f'http://127.0.0.1:{server.server_port}{PREFIX}', lang)
        browser.close()
        server.shutdown()
