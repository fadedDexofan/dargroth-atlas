"""Catalog coverage, keyboard navigation, the private item list and map links."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import NAMES, PREFIX, RU, ProjectHandler, ProjectServer


def armor_layout(page, search, language):
    # In 0.26.5 the last word of "Rusty armor of the Crimson Swords"
    # shared a line with the action. Compare every row, including absent art.
    for query, count in [('', 110), ('das', 27)]:
        search.fill(query)
        cards = page.locator('.itemGrid .subCard')
        if language == 'en' or not query:
            expect(cards).to_have_count(count)
        if language == 'en' and query:
            expect(cards.first.locator('b').first).to_have_text('Rusty armor of the Crimson Swords')
        for width in [320, 390, 768, 1050, 1280]:
            page.set_viewport_size({'width': width, 'height': 720})
            assert cards.evaluate_all(script('tests/item-probes.ts', 'alignedArmor')), (
                language,
                query,
                width,
            )
    search.fill('')
    page.set_viewport_size({'width': 410, 'height': 660})


def journey(browser, url, language):
    page = browser.new_page(viewport={'width': 410, 'height': 660}, service_workers='block')
    page.set_default_timeout(5000)
    page.goto(url + '?lang=' + language)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    search = page.locator('#labBody input[type=search]')
    # Clearing a search should restore the same controls in catalog order.
    original = page.locator('.itemGrid').evaluate_handle(script('tests/item-probes.ts', 'itemCards'))
    armor_layout(page, search, language)
    assert page.locator('.itemGrid').evaluate(
        script('tests/item-probes.ts', 'sameCards'),
        original,
    ), 'Filtering rebuilt existing item cards'
    original.dispose()
    # A Live change while filtered must also invalidate the detached cards.
    held = page.locator('.itemGrid .subCard').first
    item_id = held.get_attribute('data-item')
    inventory = RU['✓ In inventory'] if language == 'ru' else '✓ In inventory'
    for active in (True, False):
        search.fill('xyzzy-nonexistent')
        page.evaluate(
            script('tests/item-probes.ts', 'simulateInventory'),
            item_id if active else None,
        )
        search.fill('')
        if active:
            expect(held).to_contain_text(inventory)
        else:
            expect(held).not_to_contain_text(inventory)
    category = page.locator('#labBody select')
    category.select_option('ring')
    expect(page.locator('.armorCard')).to_have_count(0)
    category.select_option('armor')
    expect(page.locator('.armorCard')).to_have_count(110)
    search.fill('xyzzy-nonexistent')
    expect(page.locator('.itemGrid .subCard')).to_have_count(0)
    empty = page.locator('.itemGrid').inner_text()
    search.fill('')
    buttons = page.locator('[data-want]')
    ids = buttons.evaluate_all(script('tests/item-probes.ts', 'firstItemIds'))
    assert len(ids) == 16
    for i, key in enumerate(ids):
        action = buttons.nth(i)
        action.focus()
        page.keyboard.press('Enter')
        expect(action).to_be_focused()
        expect(action).to_have_attribute('aria-pressed', 'true')
        assert action.get_attribute('data-want') == key
    toggle = buttons.nth(15)
    toggle.press('Space')
    expect(toggle).to_have_attribute('aria-pressed', 'false')
    toggle.press('Space')
    expect(toggle).to_have_attribute('aria-pressed', 'true')

    search.fill('xyzzy-nonexistent')
    search.fill('')
    expect(toggle).to_have_attribute('aria-pressed', 'true')
    toggle.focus()

    # Replay the guide's real Live refresh event. A user can scroll away
    # from a focused card without moving keyboard focus.
    body = page.locator('#labBody')
    body.evaluate(script('tests/item-probes.ts', 'scrollList'), 120)
    page.evaluate(script('tests/item-probes.ts', 'simulateInventory'), 'ring_avallor')
    expect(toggle).to_be_focused()
    assert body.evaluate(script('tests/item-probes.ts', 'scrollOffset')) == 120
    tabs.nth(4).click()
    missing = page.locator('#labBody .labRow').first.locator('input[type=checkbox]')
    missing.check()
    checks = page.locator('[data-gear]')
    expect(checks).to_have_count(16)
    checks.nth(10).press('Space')
    expect(checks).to_have_count(15)
    assert page.evaluate(script('tests/item-probes.ts', 'focusedGear')) == ids[11], (
        'Focus skipped the next missing item'
    )
    assert body.evaluate(script('tests/item-probes.ts', 'scrollOffset')) > 0
    missing.uncheck()
    remove = page.locator('.gearList .subCard button')
    remove.nth(10).press('Enter')
    expect(checks).to_have_count(15)
    expect(remove.nth(10)).to_be_focused()
    page.keyboard.press('Enter')
    expect(checks).to_have_count(14)
    expect(remove.nth(10)).to_be_focused()
    assert body.evaluate(script('tests/item-probes.ts', 'scrollOffset')) > 0
    remove.last.press('Enter')
    expect(remove.last).to_be_focused()
    message = 'No matches. Try a different filter.'
    assert empty == (RU[message] if language == 'ru' else message)
    page.close()


def shopping(browser, url, language):
    page = browser.new_page(viewport={'width': 320, 'height': 630}, service_workers='block')
    page.goto(url + '?lang=' + language)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    search = page.locator('#labBody input[type=search]')
    category = page.locator('#labBody select')
    variants = ('armor58156', 'armor58298')
    for key in variants:
        page.locator('[data-want=' + key + ']').click()
    category.select_option('ring')
    search.fill('avallor')
    item = page.locator('[data-want=ring_avallor]')
    item.click()
    tabs.nth(4).click()

    # Different armor IDs can share the same localized name and artwork.
    rows = page.locator('.gearList [data-item]')
    expect(rows).to_have_count(3)
    assert rows.nth(0).locator('b').inner_text() == rows.nth(1).locator('b').inner_text()
    for i, key in enumerate(variants):
        row = rows.nth(i)
        assert '#' + key[5:] in row.inner_text(), (language, row.inner_text())
        assert (
            row.locator('[data-remove]').bounding_box()['width']
            < row.locator('label').bounding_box()['width']
        )
    browse = page.locator('#labBody .primary')
    browse.press('Enter')
    expect(category).to_have_value('ring')
    expect(search).to_have_value('avallor')
    expect(item).to_have_attribute('aria-pressed', 'true')
    tabs.nth(4).click()
    for key in (*variants, 'ring_avallor'):
        page.locator('[data-remove=' + key + ']').press('Enter')
    expect(rows).to_have_count(0)
    expect(page.locator('#labBody input[type=checkbox]')).to_be_hidden()
    expect(browse).to_be_focused()
    assert '0 / 0' not in page.locator('#labBody').inner_text()
    browse.press('Enter')
    expect(item).to_have_attribute('aria-pressed', 'false')
    page.keyboard.press('Escape')
    page.click('#labButton')
    tabs.nth(2).click()
    expect(search).to_have_value('')
    expect(category).to_have_value('armor')
    page.close()


def catalog(browser, url, language):
    page = browser.new_page(viewport={'width': 1280, 'height': 820}, service_workers='block')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(7000)
    page.goto(url + '?lang=' + language)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    category = page.locator('#labBody select')
    search = page.locator('#labBody input[type=search]')

    # Expand an armor search to the full catalog without losing the query.
    query = NAMES['zh']['legendary_crossbow']
    search.fill(query)
    wider = page.locator('.itemWiden')
    expect(wider).to_be_visible()
    wider.click()
    expect(search).to_be_focused()
    expect(search).to_have_value(query)
    expect(category).to_have_value('all')
    possible = RU['Possible loot'] if language == 'ru' else 'Possible loot'
    expect(page.locator('[data-item=legendary_crossbow] .itemMap')).to_contain_text(possible)
    search.fill('')
    cards = page.locator('.itemGrid > .subCard')
    expect(cards).to_have_count(348)
    ids = cards.evaluate_all(script('tests/item-probes.ts', 'catalogIds'))
    assert all(ids) and len(set(ids)) == 348
    # The eleven enhancements aren't collectible items.
    expect(page.locator('[data-want]')).to_have_count(337)
    for width in (1280, 768, 390, 320):
        page.set_viewport_size({'width': width, 'height': 760})
        issues = page.evaluate(script('tests/item-probes.ts', 'catalogOverflows'))
        assert not issues, (language, width, issues)
        if width in (1280, 320):
            category.select_option('light')
            expect(cards).to_have_count(9)
            assert cards.evaluate_all(script('tests/item-probes.ts', 'alignedActions')), (
                language,
                width,
            )
            sample = cards.filter(has=page.locator('.itemMap')).first
            before = sample.locator('[data-want]').bounding_box()
            sample.locator('.itemMap').click()
            expect(page.locator('#itemPlaces')).to_be_visible()
            page.keyboard.press('Escape')
            expect(sample.locator('.itemMap')).to_be_focused()
            assert before == sample.locator('[data-want]').bounding_box()
            category.select_option('all')
            expect(cards).to_have_count(348)

    # The same set of destinations must be reachable from the list and the guide.
    search.fill('item_coin')
    expect(cards).to_have_count(1)
    card = cards.first
    card.locator('.itemMap').click()
    destinations = page.locator('#placeRows .placeRow')
    expect(destinations).to_have_count(16)
    labels = destinations.all_inner_texts()
    assert len(set(labels)) == 16
    page.evaluate(script('tests/item-probes.ts', 'simulateInventory'), 'item_coin')
    page.locator('#itemPlaces .dismiss').click()
    expect(card.locator('.itemMap')).to_be_focused()
    page.evaluate(script('tests/item-probes.ts', 'simulateInventory'), None)
    expect(card.locator('.itemMap')).to_be_focused()
    card.locator('[data-want]').click()
    tabs.nth(4).click()
    row = page.locator('[data-item=item_coin]')
    expect(row).to_have_count(1)
    expect(row.locator('.faint')).to_have_count(0)
    expect(row.locator('[data-remove]')).to_be_in_viewport()
    row.locator('.itemMap').click()
    targets = page.locator('#placeRows .placeRow')
    expect(targets).to_have_count(16)
    assert targets.all_inner_texts() == labels
    marker_id = labels[0].split('#')[-1]
    targets.first.press('Enter')
    expect(page.locator('#info h3')).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#labButton')).to_be_focused()
    expect(page.locator('#lab')).not_to_be_visible()
    expect(page.locator('#info details')).to_contain_text('#' + marker_id)
    assert not errors, errors
    page.close()


def return_from_map(browser, url, language, width):
    page = browser.new_page(
        viewport={'width': width, 'height': 620}, service_workers='block', has_touch=width == 320
    )
    page.set_default_timeout(7000)
    page.goto(url + '?lang=' + language)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    body = page.locator('#labBody')
    category = body.locator('select')
    category.select_option('all')
    search = body.locator('input[type=search]')
    search.fill('i')
    coin = body.locator('[data-item=item_coin]')
    coin.locator('[data-want]').click()
    coin.locator('.itemMap').click()
    rows = page.locator('#placeRows')
    last = rows.locator('.placeRow').last
    last.scroll_into_view_if_needed()
    offset = script('tests/item-probes.ts', 'scrollOffset')
    top, location = body.evaluate(offset), rows.evaluate(offset)
    assert top > 0 and location > 0
    marker_id = last.locator('small').inner_text()
    last.press('Enter')
    expect(page.locator('#info details')).to_contain_text(marker_id)
    back = page.locator('#info .itemReturn')
    expect(back).to_be_visible()
    expect(back).to_be_in_viewport()
    assert page.evaluate(script('tests/item-probes.ts', 'pointActionsFit'))
    back.press('Enter')
    expect(last).to_be_focused()
    expect(last).to_have_attribute('aria-current', 'location')
    expect(rows.locator('[aria-current]')).to_have_count(1)
    assert rows.evaluate(offset) == location
    page.keyboard.press('Escape')
    expect(coin.locator('.itemMap')).to_be_focused()
    expect(search).to_have_value('i')
    expect(category).to_have_value('all')
    expect(coin.locator('[data-want]')).to_have_attribute('aria-pressed', 'true')
    assert body.evaluate(offset) == top

    # A single destination goes straight back to its source. A newly collected
    # item must also disappear from a filtered list when returning from the map.
    search.fill('ring_teralixor')
    ring = body.locator('[data-item=ring_teralixor]')
    ring.locator('[data-want]').click()
    ring.locator('.itemMap').click()
    back.click()
    expect(ring.locator('.itemMap')).to_be_focused()
    expect(search).to_have_value('ring_teralixor')
    tabs.nth(4).click()
    missing = body.locator('.itemFilters input[type=checkbox]')
    missing.check()
    ring.locator('.itemMap').click()
    assert page.evaluate(script('tests/item-probes.ts', 'pointActionsFit'))
    page.evaluate(script('tests/item-probes.ts', 'simulateInventory'), 'ring_teralixor')
    back.click()
    expect(missing).to_be_checked()
    expect(ring).to_have_count(0)
    expect(coin).to_have_count(1)
    expect(missing).to_be_focused()
    coin.locator('.itemMap').click()
    expect(rows.locator('[aria-current]')).to_have_count(0)
    rows.locator('.placeRow').first.click()
    back.click()
    expect(rows.locator('.placeRow').first).to_be_focused()
    page.keyboard.press('Escape')
    expect(missing).to_be_checked()
    expect(coin.locator('.itemMap')).to_be_focused()

    # A separate map search must not inherit the last catalog destination.
    page.keyboard.press('Escape')
    page.click('#directory')
    page.select_option('#which', '')
    page.fill('#term', '181008')
    page.locator('#libRows button').first.click()
    expect(page.locator('#info details')).to_contain_text('#181008')
    expect(back).to_have_count(0)
    page.close()


def scene_items(browser, url, language):
    page = browser.new_page(
        viewport={'width': 320, 'height': 568}, service_workers='block', has_touch=True
    )
    page.set_default_timeout(5000)
    page.goto(url + '?lang=' + language)
    # This record belongs to the creature. The journal and the item guide
    # must agree on the carrier rather than point to a stationary pickup.
    labels = RU if language == 'ru' else {}
    diary = labels.get('Forge Master’s Diary', 'Forge Master’s Diary')
    page.tap('#journalBtn')
    page.fill('#term', 'n303')
    page.tap('.locateNote')
    expect(page.locator('#info details')).to_contain_text('#332410')
    expect(page.locator('#info h3')).to_contain_text(labels.get('Cruel', 'Cruel'))
    expect(page.locator('#info')).to_contain_text(diary)
    page.tap('#close')
    page.tap('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).tap()
    body = page.locator('#labBody')
    category = body.locator('select')
    category.select_option('reading')
    search = body.locator('input[type=search]')
    search.fill('note_')
    source = body.locator('[data-item=note_bloody] .itemMap')
    expect(source).to_have_count(1)
    source.tap()
    rows = page.locator('#placeRows')
    offset = script('tests/item-probes.ts', 'scrollOffset')
    top = body.evaluate(offset)
    expect(rows.locator('.placeRow')).to_have_count(9)
    # The camp note shares a transform with a quest action. The bell ringer's
    # note is on a body. The tier III note belongs to a creature that can move.
    for marker, hint in [
        ('#235331', 'Diary of the Crimson Swords Paladin'),
        ('#320914', 'Search the nearby body.'),
        ('#332410', 'Possible loot'),
    ]:
        row = rows.locator('.placeRow').filter(has_text=marker)
        label = labels.get(hint, hint)
        expect(row).to_contain_text(label)
        if marker == '#332410':
            expect(row).to_contain_text(diary)
        if marker == '#235331':
            expect(row.locator('b')).to_have_text(label)
        row.scroll_into_view_if_needed()
        title = row.locator('b').bounding_box()
        coordinates = row.locator('span').bounding_box()
        identifier = row.locator('small').bounding_box()
        assert title['y'] + title['height'] <= identifier['y']
        assert coordinates['x'] + coordinates['width'] <= identifier['x']
        location = rows.evaluate(offset)
        row.press('Enter')
        expect(page.locator('#info details')).to_contain_text(marker)
        expect(page.locator('#info h3')).to_be_focused()
        expect(page.locator('#info')).to_contain_text(label)
        if marker == '#332410':
            expect(page.locator('#info')).to_contain_text(diary)
            expect(page.locator('#info h3')).to_contain_text(labels.get('Cruel', 'Cruel'))
        back = page.locator('#info .itemReturn')
        expect(back).to_be_in_viewport(ratio=1)
        if marker == '#235331':
            # A cluster pager and a wrapping journal title used to push the
            # return button below the card edge on short portrait displays.
            page.set_viewport_size({'width': 320, 'height': 480})
            expect(back).to_be_in_viewport(ratio=1)
            page.set_viewport_size({'width': 320, 'height': 568})
        back.tap()
        expect(row).to_be_focused()
        expect(row).to_have_attribute('aria-current', 'location')
        assert rows.evaluate(offset) == location
    page.keyboard.press('Escape')
    expect(source).to_be_focused()
    expect(category).to_have_value('reading')
    expect(search).to_have_value('note_')
    assert body.evaluate(offset) == top

    category.select_option('key')
    search.fill('key_bronze')
    body.locator('[data-item=key_bronze] [data-want]').tap()
    tabs.nth(4).tap()
    body.locator('[data-item=key_bronze] .itemMap').tap()
    assert set(rows.locator('.placeRow small').all_text_contents()) == {
        '#183639',
        '#213224',
        '#279996',
        '#476148',
    }
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    page.tap('#show')
    page.check('#veil')
    page.click('#closeLayers')
    page.tap('#labButton')
    tabs.nth(4).tap()
    expect(body.locator('[data-item=key_bronze]')).to_be_visible()
    expect(body.locator('.itemMap')).to_have_count(0)
    tabs.nth(2).tap()
    category.select_option('all')
    expect(body.locator('[data-item=note_bloody]')).to_be_visible()
    expect(body.locator('.itemMap')).to_have_count(0)
    page.close()


def compact_return(browser, url, language):
    # A two-item chest in portrait and a long status line in landscape used
    # to hide the entire return action below the initial scroll position.
    page = browser.new_page(
        viewport={'width': 320, 'height': 568}, service_workers='block', has_touch=True
    )
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'all')
    page.fill('#labBody input[type=search]', 'grindstone')
    source = page.locator('[data-item=grindstone_usual] .itemMap')
    source.tap()
    for width, height, marker in [(320, 568, '#205877'), (568, 320, '#241076')]:
        page.set_viewport_size({'width': width, 'height': height})
        row = page.locator('#placeRows .placeRow').filter(has_text=marker)
        row.tap()
        expect(page.locator('#info details')).to_contain_text(marker)
        back = page.locator('#info .itemReturn')
        # Check before Playwright can scroll the button into view.
        expect(back).to_be_in_viewport(ratio=1, timeout=2000)
        assert page.evaluate(script('tests/item-probes.ts', 'pointActionsFit'))
        if marker == '#205877':
            back.focus()
            page.evaluate(script('tests/item-probes.ts', 'observeEmptyChest'))
            expect(page.locator('#info .pointHint')).to_contain_text('Live')
            expect(back).to_be_focused(timeout=1500)
        back.tap()
        expect(row).to_have_attribute('aria-current', 'location')
        expect(row).to_be_focused()
    page.keyboard.press('Escape')
    expect(source).to_be_focused()
    page.close()


def compact_item_target(browser, url, language):
    page = browser.new_page(has_touch=True, service_workers='block')
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'key')
    page.tap('[data-item=key_bronze] .itemMap')
    # The stack pager makes the card taller. Open the point at each size to
    # exercise initial positioning rather than resizing a centred map.
    row = page.locator('#placeRows .placeRow').filter(has_text='#213224')
    for width, height in [
        (320, 480),
        (320, 431),
        (320, 461),
        (390, 500),
        (320, 568),
        (568, 320),
        (1280, 760),
    ]:
        page.set_viewport_size({'width': width, 'height': height})
        row.tap()
        expect(page.locator('#info details')).to_contain_text('#213224')
        expect(page.locator('#info .pointPager')).to_be_visible()
        assert page.evaluate(script('tests/item-probes.ts', 'itemTargetVisible')), (
            language,
            width,
            height,
        )
        back = page.locator('#info .itemReturn')
        expect(back).to_be_in_viewport(ratio=1)
        back.tap()
        expect(row).to_be_focused()
    page.close()


if __name__ == '__main__':
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        for lang in ('en', 'ru'):
            url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
            journey(browser, url, lang)
            catalog(browser, url, lang)
            shopping(browser, url, lang)
            compact_return(browser, url, lang)
            compact_item_target(browser, url, lang)
            scene_items(browser, url, lang)
            for width in (320, 1280):
                return_from_map(browser, url, lang, width)
        browser.close()
