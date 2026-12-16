"""Catalog coverage, keyboard navigation, the private item list and map links."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import NAMES, PREFIX, RU, TIER_II_POUCH, ProjectHandler, ProjectServer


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
    restored = page.locator('.itemGrid').evaluate(
        script('tests/item-probes.ts', 'restoredCards'),
        original,
    )
    original.dispose()
    assert restored['same'], 'Filtering rebuilt existing item cards'
    assert restored['count'] == 110 and restored.get('first'), (language, restored)
    # A Live change while filtered must also invalidate the detached cards.
    item_id = restored['first']
    held = page.locator('.itemGrid .subCard').first
    inventory = RU['✓ In inventory'] if language == 'ru' else '✓ In inventory'
    for active in (True, False):
        search.fill('xyzzy-nonexistent')
        page.evaluate(
            script('tests/item-probes.ts', 'simulateInventory'),
            item_id if active else None,
        )
        search.fill('')
        expect(held).to_have_attribute('data-item', item_id)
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


def shared_list(browser, url):
    """Two tabs editing the same run must preserve each other's list and checks."""
    context = browser.new_context(service_workers='block')
    first, second = context.new_page(), context.new_page()
    for page in (first, second):
        page.goto(url + '?lang=en')
        page.click('#labButton')
        page.locator('#labTabs button').nth(2).click()
        page.select_option('#labBody select', 'ring')
    first.locator('[data-want=ring_avallor]').click()
    first.locator('[data-want=ring_teralixor]').click()
    first.locator('#labTabs button').nth(4).click()
    # An unrefreshed Add button must never remove an item saved in the first tab.
    again = second.locator('[data-want=ring_avallor]')
    if again.get_attribute('aria-pressed') == 'false':
        again.press('Enter')
    expect(again).to_have_attribute('aria-pressed', 'true')
    second.select_option('#labBody select', 'all')
    second.fill('#labBody input[type=search]', 'item_coin')
    second.locator('[data-want=item_coin]').click()
    second.locator('#labTabs button').nth(4).click()
    second.locator('[data-gear=ring_avallor]').check()
    first.locator('[data-gear=ring_teralixor]').press('Space')
    expect(first.locator('[data-gear=ring_teralixor]')).to_be_focused()
    expect(first.locator('[data-gear=ring_avallor]')).to_be_checked()
    second.locator('[data-remove=ring_avallor]').press('Enter')
    expect(second.locator('[data-remove=ring_teralixor]')).to_be_focused()
    expect(second.locator('[data-gear=ring_teralixor]')).to_be_checked()
    first.locator('[data-remove=ring_teralixor]').press('Enter')
    expect(first.locator('[data-remove=item_coin]')).to_be_focused()
    expect(first.locator('[data-gear]')).to_have_count(1)
    second.locator('#labTabs button').nth(2).click()
    second.locator('#labTabs button').nth(4).click()
    expect(second.locator('[data-gear]')).to_have_count(1)
    expect(second.locator('[data-gear=item_coin]')).to_be_visible()
    context.close()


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

    # The guide and the private list must agree, including for items with
    # multiple definitions and items whose weight is generated in game.
    category.select_option('all')
    weight, size, either = ('Weight', 'Size', ' or ')
    low, high = '0.15', '0.2'
    if language == 'ru':
        weight, size, either = RU[weight], RU[size], RU[either]
        low, high = '0,15', '0,2'
    samples = {
        'grindstone_usual': f'{weight} {low}{either}{high} · {size} S',
        'bone_sharpen': f'{size} S{either}M',
        'item_coin': f'{weight} 0 · {size} XS',
    }
    for key, text in samples.items():
        search.fill(key)
        card = page.locator(f'.itemGrid [data-item="{key}"]')
        expect(card.get_by_text(text, exact=True)).to_be_visible()
        card.locator('[data-want]').click()
    tabs.nth(4).click()
    for key, text in samples.items():
        row = page.locator(f'.gearList [data-item="{key}"]')
        expect(row.get_by_text(text, exact=True)).to_be_visible()
        expect(row.locator('[data-gear]')).to_have_attribute('aria-description', text)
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
    expect(destinations).to_have_count(20)
    labels = destinations.all_inner_texts()
    assert len(set(labels)) == 20
    loose = RU['Loose item'] if language == 'ru' else 'Loose item'
    expect(destinations.filter(has_text=loose)).to_have_count(4)
    for spot in destinations.filter(has_text=loose).all():
        assert NAMES[language]['item_coin'] in spot.get_attribute('aria-label')
    assert sum(any(f'#{i}' in label for i in range(321937, 321941)) for label in labels) == 4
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
    expect(targets).to_have_count(20)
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
    add = coin.locator('[data-want]')
    add.click()
    # Returning to an unchanged catalog must not recreate hundreds of cards.
    original = coin.element_handle()
    locations = coin.locator('.itemMap')
    offset = script('tests/item-probes.ts', 'scrollOffset')
    if width == 1280:
        # The pointer is still over the item. Only the catalog should scroll.
        view = script('tests/map-probes.ts', 'planView')
        camera, before = page.evaluate(view), body.evaluate(offset)
        page.mouse.wheel(0, -96)
        expect(body).not_to_have_js_property('scrollTop', before)
        assert body.evaluate(offset) < before and page.evaluate(view) == camera
        expect(add).to_be_focused()
        page.keyboard.press('Tab')
        expect(locations).to_be_focused()
        page.keyboard.press('Enter')
    else:
        locations.click()
    rows = page.locator('#placeRows')
    last = rows.locator('.placeRow').last
    last.scroll_into_view_if_needed()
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
    assert original.evaluate(script('tests/item-probes.ts', 'cardIsCurrent'))
    page.keyboard.press('Escape')
    expect(locations).to_be_focused()
    expect(locations).to_be_in_viewport(ratio=1)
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
    # Live can deliver a new inventory while the catalog is closed.
    ring.locator('.itemMap').click()
    page.evaluate(script('tests/item-probes.ts', 'simulateInventory'), 'ring_teralixor')
    back.click()
    status = '✓ In inventory'
    expect(ring).to_contain_text(RU[status] if language == 'ru' else status)
    page.evaluate(script('tests/item-probes.ts', 'simulateInventory'), None)
    expect(ring).not_to_contain_text(RU[status] if language == 'ru' else status)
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
    expect(page.locator('#info details')).to_contain_text('#332421')
    expect(page.locator('#info h3')).to_contain_text(labels.get('Krael', 'Krael'))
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
    original = source.element_handle()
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
        ('#332421', 'Possible loot'),
    ]:
        row = rows.locator('.placeRow').filter(has_text=marker)
        label = labels.get(hint, hint)
        expect(row).to_contain_text(label)
        if marker == '#332421':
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
        if marker == '#332421':
            expect(page.locator('#info')).to_contain_text(diary)
            expect(page.locator('#info h3')).to_contain_text(labels.get('Krael', 'Krael'))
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
    assert original.evaluate(script('tests/item-probes.ts', 'cardIsCurrent'))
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
        '#280004',
        '#476162',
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


def direct_location(browser, url, language):
    # A solitary number after On map used to look like a result count, even on tier IV.
    page = browser.new_page(
        viewport={'width': 320, 'height': 568}, service_workers='block', has_touch=True
    )
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'all')
    search = page.locator('#labBody input[type=search]')
    search.fill('weapon_Hammer_1hand_534ATL')
    action = page.locator('#labBody [data-item="weapon_Hammer_1hand_534ATL"] .itemMap')
    labels = RU if language == 'ru' else {}
    expect(action).to_have_text(
        labels.get('On map', 'On map') + ' · ' + labels.get('Tier ', 'Tier ') + '1'
    )
    action.tap()
    expect(page.locator('#itemPlaces')).to_be_hidden()
    expect(page.locator('#info details')).to_contain_text('#185970')
    page.tap('#info .itemReturn')
    expect(action).to_be_focused()

    # A grimoire sets the current route step instead of opening a marker.
    search.fill('artifact_grimoire_song')
    book = page.locator('[data-item=artifact_grimoire_song]')
    title = NAMES[language]['artifact_grimoire_song']
    label = labels.get('Go to route step', 'Go to route step')
    step = book.locator('button:not([data-want])')
    expect(step).to_have_text(label)
    expect(step).to_have_accessible_name(label + ' · ' + title)
    step.tap()
    expect(page.locator('#info')).to_be_hidden()
    assert page.evaluate(
        script('tests/guide-probes.ts', 'destination'),
        [3, 10, '10 · ' + title, 214.09, 128.79],
    ), (language, page.locator('#brief').text_content())
    page.close()


def repeat_return(browser, url, language):
    # The marker stays on the map after a return. Its shortcut must restore
    # the source even after another tab or a different search was opened.
    page = browser.new_page(service_workers='block')
    page.goto(url + '?lang=' + language)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    page.select_option('#labBody select', 'all')
    search = page.locator('#labBody input[type=search]')
    search.fill('old_dagger')
    page.click('#labBody [data-item="old_dagger"] .itemMap')
    row = page.locator('#placeRows .placeRow').filter(has_text='#184129')
    row.click()
    for change in ('tab', 'query', 'category', 'done'):
        page.locator('#info .itemReturn').press('Enter')
        expect(tabs.nth(2)).to_have_attribute('aria-selected', 'true', timeout=2000)
        expect(search).to_have_value('old_dagger')
        expect(page.locator('#labBody select')).to_have_value('all')
        expect(row).to_be_focused()
        page.keyboard.press('Escape')
        if change == 'tab':
            tabs.nth(0).click()
        if change == 'query':
            search.fill('dagger')
        if change == 'category':
            page.select_option('#labBody select', 'armor')
        page.click('#labClose')
    back = page.locator('#info .itemReturn')
    expect(back).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#info')).to_be_hidden()
    expect(page.locator('#labButton')).to_be_focused()
    page.close()


def pouch_locations(browser, url, language):
    # A pouch is a container in the scene. It is neither a loose coin nor
    # evidence that this particular run put any coins inside it.
    page = browser.new_page(
        viewport={'width': 320, 'height': 568}, service_workers='block', has_touch=True
    )
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    category = page.locator('#labBody select')
    category.select_option('all')
    search = page.locator('#labBody input[type=search]')
    search.fill('BagOfCoins')
    source = page.locator('#labBody [data-item=BagOfCoins] .itemMap')
    labels = RU if language == 'ru' else {}
    name = NAMES[language]['BagOfCoins']
    expect(source).to_have_text(labels.get('Locations', 'Locations') + ' · 18')
    source.tap()
    expect(page.locator('#itemPlacesTitle')).to_have_text(name)
    rows = page.locator('#placeRows')
    places = rows.locator('.placeRow')
    ids = {f'#{n}' for n in range(256252, 256269)} | {f'#{TIER_II_POUCH}'}
    expect(places).to_have_count(len(ids))
    assert set(places.locator('small').all_text_contents()) == ids
    expect(places.locator('b')).to_have_text([name] * len(ids))
    action = labels.get('Show on map', 'Show on map')
    for marker in ids:
        tier_name = labels.get('Tier ', 'Tier ') + ('2' if marker == f'#{TIER_II_POUCH}' else '1')
        expect(places.filter(has_text=marker)).to_have_accessible_name(
            ' · '.join([action, name, tier_name, marker])
        )
    offset = script('tests/item-probes.ts', 'scrollOffset')
    info = page.locator('#info')
    for tier, marker in [(1, '#256252'), (2, f'#{TIER_II_POUCH}'), (1, '#256268')]:
        row = places.filter(has_text=marker)
        row.scroll_into_view_if_needed()
        top = rows.evaluate(offset)
        row.tap()
        assert page.locator('#tier').evaluate(script('tests/item-probes.ts', 'currentTier')) == tier - 1
        expect(info.locator('details')).to_contain_text(marker)
        expect(info.locator('h3')).to_have_text(name)
        expect(info.locator('.pointFlag')).to_have_text(
            labels.get('Possible location', 'Possible location')
        )
        hint = 'Empty pouches can disappear.'
        expect(info.locator('.pointHint')).to_have_text(labels.get(hint, hint))
        expect(info.locator('.inventory')).to_have_count(0)
        expect(info.locator('.itemReturn')).to_be_in_viewport(ratio=1)
        assert page.evaluate(script('tests/item-probes.ts', 'itemTargetVisible'))
        assert page.evaluate(script('tests/item-probes.ts', 'pointActionsFit'))
        info.locator('.itemReturn').tap()
        expect(row).to_be_focused()
        expect(row).to_have_attribute('aria-current', 'location')
        expect(rows.locator('[aria-current]')).to_have_count(1)
        assert rows.evaluate(offset) == top
    page.tap('#itemPlaces .dismiss')
    expect(source).to_be_focused()
    expect(search).to_have_value('BagOfCoins')
    expect(category).to_have_value('all')
    search.fill('item_coin')
    page.tap('#labBody [data-item=item_coin] .itemMap')
    expect(page.locator('#itemPlacesTitle')).to_have_text(NAMES[language]['item_coin'])
    expect(places).to_have_count(20)
    assert ids.isdisjoint(places.locator('small').all_text_contents())
    page.tap('#itemPlaces .dismiss')

    # Water leads to the tap. Its handle can move and the water is not a loose item.
    search.fill(NAMES[language]['water'])
    tap = page.locator('#labBody [data-item=water] .itemMap')
    expect(tap).to_have_text(labels.get('Locations', 'Locations') + ' · 9')
    tap.tap()
    expect(places.locator('b')).to_have_text([labels.get('Reservoir tap', 'Reservoir tap')] * 9)
    source_row = places.filter(has_text='#247129')
    source_row.tap()
    expect(info.locator('h3')).to_have_text(labels.get('Reservoir tap', 'Reservoir tap'))
    message = 'Bring an empty flask. If the tap handle is missing, search nearby containers.'
    expect(info.locator('.pointHint')).to_contain_text(labels.get(message, message))
    page.tap('#info .itemReturn')
    expect(source_row).to_be_focused()
    page.tap('#itemPlaces .dismiss')
    expect(tap).to_be_focused()
    page.close()


def pouch_view_return(browser, url, language):
    # Switching views used to replace the card with a fresh one and lose
    # the way back to the item's locations, even with the same marker selected.
    page = browser.new_page(
        viewport={'width': 900, 'height': 600}, service_workers='block', has_touch=True
    )
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'all')
    page.fill('#labBody input[type=search]', 'BagOfCoins')
    source = page.locator('#labBody [data-item=BagOfCoins] .itemMap')
    source.tap()
    row = page.locator('#placeRows .placeRow').filter(has_text=f'#{TIER_II_POUCH}')
    row.tap()
    info = page.locator('#info')
    name = NAMES[language]['BagOfCoins']
    expect(info.locator('details')).to_contain_text(f'#{TIER_II_POUCH}')
    if language == 'en':
        info.locator('.objectsBar button').last.tap()
    else:
        page.tap('#openRelief')
        expect(page.locator('#object3')).to_have_text(name)
        page.tap('#explore3')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=35000)
    expect(page.locator('#exCard b')).to_have_text(name)
    expect(page.locator('#exCard .inventory')).to_have_count(0)
    page.tap('#exOrbit')
    page.tap('#exPlan')
    back = info.locator('.itemReturn')
    expect(info.locator('details')).to_contain_text(f'#{TIER_II_POUCH}')
    expect(back).to_be_visible()
    page.tap('#openRelief')
    expect(page.locator('#object3')).to_have_text(name)
    page.tap('#reliefClose')
    expect(info.locator('details')).to_contain_text(f'#{TIER_II_POUCH}')
    back.tap()
    expect(row).to_be_focused()
    expect(row).to_have_attribute('aria-current', 'location')
    # The route objective has no connection to this item. Closing an
    # inspected card must also end its visit, even at the same map centre.
    row.tap()
    page.tap('#openRelief')
    page.tap('#goal3')
    page.tap('#reliefClose')
    expect(info).to_be_hidden()
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'all')
    page.fill('#labBody input[type=search]', 'BagOfCoins')
    source.tap()
    row.tap()
    page.tap('#close')
    page.tap('#openRelief')
    page.tap('#reliefClose')
    expect(info).to_be_hidden()
    page.close()


def pickup_sizes(browser, url, language):
    # These share the same item key and the same tier. The transform determines
    # which size is listed here, not the order of the two size alternatives.
    page = browser.new_page(
        viewport={'width': 320, 'height': 568}, service_workers='block', has_touch=True
    )
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'all')
    page.fill('#labBody input[type=search]', 'ancient_shield_old')
    card = page.locator('#labBody [data-item="ancient_shield_old"]')
    size, either, possible = 'Size', ' or ', 'Possible location'
    if language == 'ru':
        size, either, possible = RU[size], RU[either], RU[possible]
    expect(card).to_contain_text(f'{size} M{either}L')
    card.locator('.itemMap').tap()
    for marker, variant in [('#219010', 'L'), ('#237414', 'M'), ('#557970', 'M'), ('#423679', 'L')]:
        label = f'{size} {variant}'
        row = page.locator('#placeRows .placeRow').filter(has_text=marker)
        expect(row).to_contain_text(label)
        assert label in row.get_attribute('aria-label')
        assert either not in row.inner_text()
        row.tap()
        expect(page.locator('#info details')).to_contain_text(marker)
        flag = page.locator('#info .pointFlag').first
        expect(flag).to_contain_text(label)
        expect(flag).to_contain_text(possible)
        expect(flag).to_be_in_viewport(ratio=0.99)
        expect(page.locator('#info .pointHint')).to_be_in_viewport(ratio=0.99)
        assert page.evaluate(script('tests/item-probes.ts', 'itemTargetVisible'))
        page.tap('#info .itemReturn')
        expect(row).to_be_focused()
        expect(row).to_be_in_viewport()
    page.close()


def compact_pickups(browser, url, language):
    # A wrapped title or shared point used to push the pickup condition below
    # the card edge, hiding e.g. the Strength check on a small phone.
    page = browser.new_page(
        viewport={'width': 320, 'height': 568}, service_workers='block', has_touch=True
    )
    page.goto(url + '?lang=' + language)
    page.tap('#labButton')
    page.locator('#labTabs button').nth(2).tap()
    page.select_option('#labBody select', 'all')
    for key, marker in [
        ('Old_Draghian_axe', '#187724'),
        ('Old_Draghian_axe', '#247969'),
        ('ancient_axe_2hand', '#213014'),
        ('old_dagger', '#184129'),
        ('item_coin', '#321939'),
    ]:
        page.fill('#labBody input[type=search]', key)
        page.tap(f'#labBody [data-item="{key}"] .itemMap')
        page.locator('#placeRows .placeRow').filter(has_text=marker).tap()
        expect(page.locator('#info details')).to_contain_text(marker)
        if key != 'item_coin':
            hint = 'You may need Strength to pull this item free.'
            expect(page.locator('#info .pointHint')).to_have_text(
                RU[hint] if language == 'ru' else hint
            )
        expect(page.locator('#info .pointHint')).to_be_in_viewport(ratio=0.99, timeout=2000)
        assert page.evaluate(script('tests/item-probes.ts', 'itemTargetVisible'))
        page.tap('#info .itemReturn')
        page.tap('#itemPlaces .dismiss')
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
    for width, height, marker in [(320, 568, '#205877'), (568, 320, '#241092')]:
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
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None,
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
            if engine == 'chromium'
            else [],
        )
        url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
        shared_list(browser, url)
        for lang in ('en', 'ru'):
            journey(browser, url, lang)
            catalog(browser, url, lang)
            shopping(browser, url, lang)
            direct_location(browser, url, lang)
            repeat_return(browser, url, lang)
            pouch_locations(browser, url, lang)
            pouch_view_return(browser, url, lang)
            pickup_sizes(browser, url, lang)
            compact_pickups(browser, url, lang)
            compact_return(browser, url, lang)
            compact_item_target(browser, url, lang)
            scene_items(browser, url, lang)
            for width in (320, 1280):
                return_from_map(browser, url, lang, width)
        browser.close()
