"""Keyboard, touch, focus and section state across Guide, Character and Collections."""

import os
import re
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def check_scroll_spacing(page, panel_id):
    selector = '.buildTools .primary' if panel_id == 'labBody' else 'article'
    panel = page.locator('#' + panel_id)
    panel.locator(selector).first.wait_for(state='visible')
    spacing = panel.evaluate(script('tests/guide-probes.ts', 'dialogSpacing'), selector)
    assert spacing['scrolls'] and spacing['overflow'] <= 1, (panel_id, spacing)
    assert spacing['gap'] >= 10, (panel_id, page.viewport_size, spacing)


def check_tabs(page, opener, selector, panel_id, count):
    button = page.locator('#' + opener)
    label = button.get_attribute('aria-label')
    button.click()
    if selector == 'labTabs':
        # The header uses a short label. The dialog names the tools it contains.
        russian = page.locator('html').get_attribute('lang') == 'ru'
        expect(button).to_have_accessible_name(RU['Guide'] if russian else 'Guide')
        label = RU['Calculator & guides'] if russian else 'Calculator & guides'
        expect(button).to_have_attribute('title', label)
        expect(page.locator('#lab')).to_have_accessible_name(label)
        heading = page.locator('#lab .dialogHead b').bounding_box()
        assert heading['height'] < 32, (page.viewport_size, heading)
    group = page.locator('#' + selector)
    tabs = group.locator('button:visible')
    expect(tabs).to_have_count(count)
    if page.viewport_size['width'] == 320 and count == 5:
        rects = tabs.evaluate_all(script('tests/guide-probes.ts', 'rectangles'))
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
        expect(group).to_have_accessible_name(label)
        expect(current).to_have_role('tab')
        expect(current).to_have_attribute('aria-controls', panel_id)
        expect(current).to_have_attribute('aria-selected', 'true')
        expect(group.locator('[aria-selected=true]')).to_have_count(1)
        expect(group.locator('[tabindex="0"]')).to_have_count(1)
        panel = page.locator('#' + panel_id)
        expect(panel).to_have_role('tabpanel')
        expect(panel).to_have_attribute('aria-labelledby', current.get_attribute('id'))
        expect(panel).to_have_accessible_name(current.inner_text())
        assert current.evaluate(script('tests/guide-probes.ts', 'tabTarget'))
    tabs.first.tap()
    expect(tabs.first).to_have_attribute('aria-selected', 'true')
    check_scroll_spacing(page, panel_id)
    page.keyboard.press('Escape')
    expect(page.locator('#' + opener)).to_be_focused()


def check_character(page, width):
    page.click('#showTracker')
    tabs = page.locator('#tabsLive button')
    tabs.nth(3).click()
    cards = page.locator('#cards article')
    expect(cards).to_have_count(5)
    expect(cards.locator('.count')).to_have_text(['10', '5', '5', '9', '4'])
    rects = cards.evaluate_all(script('tests/guide-probes.ts', 'rectangles'))
    if width >= 850:
        assert len({r['top'] for r in rects}) == 1, 'The five attributes should share one row'
        assert page.locator('#tracker').bounding_box()['height'] < 460
    else:
        assert len({r['top'] for r in rects}) == 5
    assert cards.locator('.row > b:not(.count)').evaluate_all(
        script('tests/guide-probes.ts', 'attributeLabels')
    ), (width, 'Attribute name wraps or overflows')
    expect(cards.locator('.detail')).to_have_count(0)
    pin = cards.first.locator('[data-pin]')
    pin.focus()
    page.keyboard.press('Space')
    expect(pin).to_have_attribute('aria-pressed', 'true')
    expect(pin).to_be_focused()
    page.keyboard.press('Escape')
    page.locator('#pins [data-target="c/Strength"]').click()
    expect(pin).to_be_focused()
    pin.tap()
    expect(pin).to_have_attribute('aria-pressed', 'false')
    tabs.nth(1).click()
    expect(cards).to_have_count(6)
    expect(cards.locator('.outcome')).to_have_count(12)
    assert cards.evaluate_all(script('tests/guide-probes.ts', 'bookLayout'))
    if width >= 1000:
        for i in (0, 1):
            tops = [cards.nth(j).locator('.pick').nth(i).bounding_box()['y'] for j in range(3)]
            assert max(tops) - min(tops) <= 1, tops
    picks = cards.first.locator('.pick')
    original = picks.first.element_handle()
    for i in (0, 1, 1):
        picks.nth(i).focus()
        page.keyboard.press('Enter')
        expect(picks.nth(i)).to_be_focused()
        assert original.evaluate(script('tests/guide-probes.ts', 'connected')), (
            'Choosing a book outcome replaced the grid'
        )
        expect(picks.nth(1 - i)).to_have_attribute('aria-pressed', 'false')
    expect(picks.nth(1)).to_have_attribute('aria-pressed', 'false')
    assert page.locator('#cards').evaluate(script('tests/guide-probes.ts', 'fits'))
    page.keyboard.press('Escape')


def check_pins(page):
    page.click('#showTracker')
    page.locator('#tabsLive button').nth(3).click()
    for i in range(3):
        page.locator('#cards [data-pin]').nth(i).click()
    page.keyboard.press('Escape')
    page.reload()
    pins = page.locator('#pins button')
    expect(pins).to_have_count(3)
    for index, remove in [(1, False), (1, True), (1, True), (0, True)]:
        pin = pins.nth(index)
        pin.focus()
        key = pin.get_attribute('data-target')
        page.keyboard.press('Enter')
        expect(page.locator(f'#cards [data-pin="{key}"]')).to_be_focused()
        if remove:
            page.keyboard.press('Space')
        page.keyboard.press('Escape')
        target = (
            pins.nth(min(index, pins.count() - 1)) if pins.count() else page.locator('#showTracker')
        )
        expect(target).to_be_focused(timeout=1500)
    page.click('#showTracker')
    page.evaluate(script('tests/guide-probes.ts', 'denyWrites'), 'tracker')
    star = page.locator('#cards [data-pin]').first
    star.click()
    expect(star).to_have_attribute('aria-pressed', 'false')
    expect(page.locator('#tracker [role=alert]')).to_be_visible(timeout=1500)
    # A rejected write must not look like a saved build or change the map.
    tabs = page.locator('#tabsLive button')
    tabs.nth(1).click()
    choice = page.locator('#cards .pick').first
    choice.click()
    expect(choice).to_have_attribute('aria-pressed', 'false', timeout=1000)
    tabs.first.click()
    trait = page.locator('#cards .pick').first
    trait.click()
    expect(trait).to_have_attribute('aria-pressed', 'false')
    counter = page.locator('#cards input').first
    counter.fill('3')
    counter.blur()
    expect(counter).to_have_value('0')
    tabs.nth(2).click()
    target = page.locator('#cards select').first
    target.select_option(value='4')
    expect(target).to_have_value('')
    tabs.nth(6).click()
    step = page.locator('#cards .routeMap').first
    before = step.get_attribute('data-location')
    page.locator('#cards article').first.locator('[data-move]').last.click()
    expect(step).to_have_attribute('data-location', before)
    page.keyboard.press('Escape')
    page.reload()
    page.locator('#wrap:not([inert])').wait_for(state='attached')
    expect(pins).to_have_count(0)


def check_traits(page, width, height):
    page.set_viewport_size({'width': width, 'height': height})
    page.click('#showTracker')
    page.locator('#tabsLive button').first.click()
    choices = page.locator('#cards .trait .pick')
    original = choices.first.element_handle()
    alert = page.locator('#tracker [role=alert]')
    for i in [0, 1, 2]:
        button = choices.nth(i)
        button.press('Enter')
        expect(button).to_be_focused()
        expect(button).to_contain_text(f'{i + 1} / 3')
        assert original.evaluate(script('tests/guide-probes.ts', 'connected')), (
            'Choosing a trait replaced the grid'
        )
        counter = page.locator('#cards .trait input').nth(i)
        assert abs(button.bounding_box()['y'] - counter.bounding_box()['y']) <= 1
    choices.nth(3).press('Enter')
    expect(alert).to_be_visible(timeout=1000)
    expect(choices.nth(3)).to_be_in_viewport(ratio=0.98)
    expect(choices.nth(3)).to_have_attribute('aria-pressed', 'false')
    choices.first.press('Enter')
    expect(alert).to_be_hidden()
    expect(choices.nth(2)).to_contain_text('2 / 3')
    for i in [1, 2]:
        choices.nth(i).press('Enter')
    # The two incompatible traits should report the conflict inline.
    for key in ('steel_nerves', 'marked_by_darkness'):
        page.locator(f'.trait:has([data-pin="t/{key}"]) .pick').press('Enter')
    expect(alert).to_be_visible(timeout=1000)
    expect(page.locator('.trait .pick[aria-pressed=true]')).to_have_count(1)
    page.locator('.trait .pick[aria-pressed=true]').press('Enter')
    expect(alert).to_be_hidden()
    page.keyboard.press('Escape')
    page.set_viewport_size({'width': 1280, 'height': 720})


def check_skills(page):
    page.click('#showTracker')
    page.locator('#tabsLive button').nth(2).click()
    cards = page.locator('#cards article')
    expect(cards).to_have_count(14)
    expect(cards.locator('select')).to_have_count(13)
    first = cards.first
    target = first.locator('select')
    height = first.bounding_box()['height']
    target.focus()
    handle = target.element_handle()
    for level in ('10', '1', '2', ''):
        target.select_option(value=level)
        expect(target).to_have_value(level)
        expect(target).to_be_focused()
        assert handle.evaluate(script('tests/guide-probes.ts', 'connected')), (
            'Changing one goal replaced the entire grid'
        )
        assert abs(first.bounding_box()['height'] - height) < 1
    first.locator('[data-pin]').click()
    target.select_option(value='6')
    expect(page.locator('#pins button')).to_contain_text('→ 6')
    page.keyboard.press('Escape')
    page.reload()
    page.locator('#pins button').click()
    expect(target).to_have_value('6')
    for w in (320, 390, 768, 1280):
        page.set_viewport_size({'width': w, 'height': 800})
        assert cards.evaluate_all(script('tests/guide-probes.ts', 'skillLayout'))
    first.locator('[data-pin]').click()
    page.keyboard.press('Escape')


def check_route(page):
    page.click('#showTracker')
    route = page.locator('#tabsLive button').nth(6)
    route.click()
    before = page.locator('[data-move="0-4"]').first
    before.press('Enter')
    expect(before).to_be_focused()
    row = page.locator('#cards article').filter(has=before)
    warning = row.locator('.red')
    expect(warning).to_contain_text('5')
    page.keyboard.press('Escape')

    # The map only warns about ordering an unfinished objective too early.
    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    stage = page.locator('[data-stage="0_4"]')
    stage.locator('summary').click()
    stage.locator('.stageMark').press('Enter')
    page.keyboard.press('Escape')
    page.click('#showTracker')
    route.click()
    expect(row.locator('.routeMap')).to_contain_text('✓')
    expect(warning).to_have_count(0, timeout=1200)

    # Step numbers restart on each tier. Direction and number alone are ambiguous.
    first = page.locator('[data-move="0-0"]').last
    second = page.locator('[data-move="1-0"]').last
    assert first.get_attribute('aria-label') != second.get_attribute('aria-label')
    expect(before).to_have_accessible_name(
        re.compile(re.escape(row.locator('.routeMap').inner_text().split('✓')[0].strip()))
    )
    page.keyboard.press('Escape')


def check(browser, url, lang):
    page = browser.new_page(has_touch=True, service_workers='block')
    page.set_default_timeout(6000)
    page.goto(url + '?lang=' + lang)
    check_traits(page, 1280, 768)
    check_traits(page, 320, 568)
    check_pins(page)
    check_skills(page)
    page.click('#showTracker')
    page.locator('#tabsLive button').nth(2).click()
    target = page.locator('#cards select').first
    target.focus()
    target.select_option(index=2)
    expect(target).to_be_focused(timeout=1500)
    expect(target).to_have_value('2')
    page.keyboard.press('Escape')
    page.set_viewport_size({'width': 850, 'height': 700})
    check_character(page, 850)
    for width, height in [(1280, 760), (320, 568), (568, 320)]:
        page.set_viewport_size({'width': width, 'height': height})
        check_tabs(page, 'labButton', 'labTabs', 'labBody', 5)
        check_tabs(page, 'showTracker', 'tabsLive', 'cards', 5)
        check_character(page, width)
        check_tabs(page, 'journalBtn', 'libSections', 'libRows', 3)
        page.click('#directory')
        expect(page.locator('#libSections')).to_be_hidden()
        assert page.locator('#libRows').get_attribute('role') is None
        expect(page.locator('#term')).to_be_focused()
        check_scroll_spacing(page, 'libRows')
        page.keyboard.press('Escape')
    page.click('#labButton')
    page.locator('#labTabs button').nth(2).click()
    search = page.locator('#labBody input[type=search]')
    search.fill('sample')
    page.locator('#labTabs button').nth(2).click()
    expect(search).to_have_value('sample')
    page.keyboard.press('Escape')
    check_route(page)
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
