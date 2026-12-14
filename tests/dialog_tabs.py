"""Keyboard, touch, focus and section state across Guide, Character and Collections."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_tabs(page, opener, selector, panel_id, count):
    page.locator('#' + opener).click()
    group = page.locator('#' + selector)
    tabs = group.locator('button:visible')
    expect(tabs).to_have_count(count)
    if page.viewport_size['width'] == 320 and count == 5:
        rects = tabs.evaluate_all('tabs => tabs.map(el => el.getBoundingClientRect())')
        assert rects[0]['top'] == rects[2]['top'] < rects[3]['top'] == rects[4]['top']
        assert abs(rects[2]['right'] - rects[4]['right']) < 1
    tabs.first.focus()
    for key, index in [
        ('ArrowLeft', count - 1),
        ('ArrowRight', 0),
        ('End', count - 1),
        ('Home', 0),
        ('ArrowRight', 1),
    ]:
        page.keyboard.press(key)
        current = tabs.nth(index)
        expect(current).to_be_focused(timeout=1500)
        expect(group).to_have_role('tablist')
        expect(group).to_have_accessible_name(page.locator('#' + opener).get_attribute('aria-label'))
        expect(current).to_have_role('tab')
        expect(current).to_have_attribute('aria-controls', panel_id)
        expect(current).to_have_attribute('aria-selected', 'true')
        expect(group.locator('[aria-selected=true]')).to_have_count(1)
        expect(group.locator('[tabindex="0"]')).to_have_count(1)
        panel = page.locator('#' + panel_id)
        expect(panel).to_have_role('tabpanel')
        expect(panel).to_have_attribute('aria-labelledby', current.get_attribute('id'))
        expect(panel).to_have_accessible_name(current.inner_text())
        assert current.evaluate("""el=>{
          const r=el.getBoundingClientRect();
          return r.width>=40 && r.height>=40 && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
        }""")
    tabs.first.tap()
    expect(tabs.first).to_have_attribute('aria-selected', 'true')
    page.keyboard.press('Escape')
    expect(page.locator('#' + opener)).to_be_focused()


def check(browser, url, lang):
    page = browser.new_page(has_touch=True, service_workers='block')
    page.set_default_timeout(6000)
    page.goto(url + '?lang=' + lang)
    page.click('#showTracker')
    page.locator('#tabsLive button').nth(2).click()
    target = page.locator('#cards select').first
    target.focus()
    target.select_option(index=2)
    expect(target).to_be_focused(timeout=1500)
    expect(target).to_have_value('2')
    page.keyboard.press('Escape')
    for width, height in [(1280, 760), (320, 568), (568, 320)]:
        page.set_viewport_size({'width': width, 'height': height})
        check_tabs(page, 'labButton', 'labTabs', 'labBody', 5)
        check_tabs(page, 'showTracker', 'tabsLive', 'cards', 5)
        check_tabs(page, 'journalBtn', 'libSections', 'libRows', 3)
        page.click('#directory')
        expect(page.locator('#libSections')).to_be_hidden()
        assert page.locator('#libRows').get_attribute('role') is None
        expect(page.locator('#term')).to_be_focused()
        page.keyboard.press('Escape')
    page.click('#labButton')
    page.locator('#labTabs button').nth(2).click()
    search = page.locator('#labBody input[type=search]')
    search.fill('sample')
    page.locator('#labTabs button').nth(2).click()
    expect(search).to_have_value('sample')
    page.close()


if __name__ == '__main__':
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for language in ['en', 'ru']:
            check(browser, f'http://127.0.0.1:{server.server_port}{PREFIX}', language)
        browser.close()
        server.shutdown()
    print('Tab navigation, selections, search and focus passed in both languages')
