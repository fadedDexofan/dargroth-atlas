"""Exercise upgrade, manual access and storage isolation under a Pages subpath."""

import json
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, RU, ProjectHandler, ProjectServer

VERSION = json.loads((Path(__file__).resolve().parents[1] / 'package.json').read_text())['version']
KEY = f'dargroth:{PREFIX}:seenVersion'


def visit(page, url):
    page.goto(url)
    page.wait_for_selector('#steps button', state='attached')
    page.wait_for_selector('header:not([inert])')


def seen(page):
    return page.evaluate('key => localStorage.getItem(key)', KEY)


def check_updates(browser, url):
    page = browser.new_page(service_workers='block')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    dialog = page.locator('#changelog')
    visit(page, url + '?lang=en')
    page.wait_for_function('([key,v]) => localStorage.getItem(key) === v', arg=[KEY, VERSION])
    expect(dialog).to_be_hidden()
    page.click('#showChanges')
    expect(dialog).to_be_visible()
    expect(dialog.locator('article h3').first).to_have_text('Atlas ' + VERSION)
    expect(dialog.locator('#changesTitle')).to_have_text('Map updates')
    english = dialog.inner_text()
    expect(dialog.get_by_role('button', name='Close')).to_have_attribute('title', 'Close')
    assert dialog.locator('#closeChanges').inner_text() == ''
    page.mouse.move(640, 220)
    page.mouse.down()
    page.mouse.move(2, 2, steps=4)
    page.mouse.up()
    expect(dialog).to_be_visible()
    box = dialog.bounding_box()
    page.mouse.click(box['x'] + 3, box['y'] + 35)
    expect(dialog).to_be_visible()
    page.keyboard.press('Escape')
    expect(dialog).to_be_hidden()
    expect(page.locator('#showChanges')).to_be_focused()

    # A shared link defers the prompt. Another project on this origin stays untouched.
    page.evaluate(
        """key => {
        localStorage.setItem(key, '0.26.1');
        localStorage.setItem('dargroth:/elsewhere/:seenVersion', '0.26.1');
    }""",
        KEY,
    )
    visit(page, url + '?lang=ru#shared-point')
    expect(dialog).to_be_hidden()
    assert seen(page) == '0.26.1'
    visit(page, url + '?lang=ru')
    expect(dialog).to_be_visible()
    expect(dialog).to_contain_text(VERSION)
    assert dialog.inner_text() != english
    expect(dialog.locator('#changesTitle')).not_to_have_text('Map updates')
    assert page.evaluate("localStorage.getItem('dargroth:/elsewhere/:seenVersion')") == '0.26.1'
    expect(dialog.get_by_role('button', name=RU['Close'])).to_have_attribute('title', RU['Close'])
    for w, h in [(320, 568), (844, 390), (1280, 760)]:
        page.set_viewport_size({'width': w, 'height': h})
        assert dialog.evaluate("""el => {
            const box = el.getBoundingClientRect();
            const button = el.querySelector('#closeChanges').getBoundingClientRect();
            const body = el.querySelector('.dialogBody');
            body.scrollTop = body.scrollHeight;
            const style = getComputedStyle(el);
            const corners = ['TopLeft','TopRight','BottomLeft','BottomRight'];
            return corners.every(c=>parseFloat(style['border'+c+'Radius'])>0)
                && style.overflow==='hidden' && body.scrollTop>0
                && body.getBoundingClientRect().bottom<box.bottom-5
                && button.top===el.querySelector('#closeChanges').getBoundingClientRect().top
                && button.width>=40 && button.width===button.height
                && box.left>=0 && box.right<=innerWidth && box.top>=0 && box.bottom<=innerHeight
                && el.scrollWidth<=el.clientWidth+1 && button.bottom<=innerHeight;
        }"""), (w, h)
    page.click('#closeChanges')
    expect(dialog).to_be_hidden()
    assert seen(page) == VERSION
    page.click('#showChanges')
    assert dialog.locator('.dialogBody').evaluate('el => el.scrollTop') == 0
    page.mouse.click(2, 2)
    expect(dialog).to_be_hidden()
    expect(page.locator('#showChanges')).to_be_focused()
    visit(page, url + '?lang=en')
    expect(dialog).to_be_hidden()
    for opener, modal in [
        ('sendPlan', 'share'),
        ('directory', 'library'),
        ('labButton', 'lab'),
        ('showTracker', 'tracker'),
    ]:
        page.click('#' + opener)
        panel = page.locator('#' + modal)
        expect(panel).to_be_visible()
        expect(panel.locator('.dialogHead .dismiss')).to_have_accessible_name('Close')
        page.mouse.click(2, 2)
        expect(panel).to_be_hidden()
        expect(page.locator('#' + opener)).to_be_focused()
    page.click('#runButton')
    page.fill('#runName', 'draft')
    page.mouse.click(2, 2)
    expect(page.locator('#runName')).to_be_visible()
    expect(page.locator('#runName')).to_have_value('draft')
    page.click('#closeRuns')
    page.set_viewport_size({'width': 320, 'height': 568})
    page.click('#labButton')
    page.click('#lab .versions')
    expect(dialog).to_be_visible()
    page.keyboard.press('Escape')
    expect(dialog).to_be_hidden()
    expect(page.locator('#lab')).to_be_visible()
    page.click('#lab .versions')
    page.mouse.click(2, 2)
    expect(dialog).to_be_hidden()
    expect(page.locator('#lab .versions')).to_be_focused()
    assert not errors, errors
    page.close()


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        check_updates(browser, url)

        # An old cache by itself says nothing about which notes the player has seen.
        returning = browser.new_page(service_workers='block')
        returning.goto(url + 'icon.svg')
        returning.evaluate("scope => caches.open('dargroth:' + scope + ':49')", url)
        visit(returning, url)
        expect(returning.locator('#changelog')).to_be_hidden()
        assert seen(returning) == VERSION
        returning.evaluate("key => localStorage.setItem(key, '0.26.14')", KEY)
        visit(returning, url)
        expect(returning.locator('#changelog')).to_be_visible()
        assert seen(returning) == VERSION
        visit(returning, url)
        expect(returning.locator('#changelog')).to_be_hidden()
        returning.close()

        page = browser.new_page(service_workers='block')
        # Emulate a browser without native backdrop dismissal, including the ignored HTML attribute.
        page.add_init_script('delete HTMLDialogElement.prototype.closedBy')
        page.add_init_script("""Object.defineProperty(window,'localStorage',{
            get(){throw new DOMException('disabled','SecurityError')}
        })""")
        visit(page, url)
        expect(page.locator('#changelog')).to_be_hidden()
        page.click('#showChanges')
        expect(page.locator('#changelog')).to_be_visible()
        page.locator('#changelog').evaluate("d => d.removeAttribute('closedby')")
        page.mouse.move(640, 220)
        page.mouse.down()
        page.mouse.move(2, 2, steps=4)
        page.mouse.up()
        expect(page.locator('#changelog')).to_be_visible()
        page.mouse.click(2, 2)
        expect(page.locator('#changelog')).to_be_hidden()
        browser.close()
        server.shutdown()
    print('Change history, update prompts and storage isolation passed')


if __name__ == '__main__':
    main()
