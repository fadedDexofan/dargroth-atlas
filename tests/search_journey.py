"""Find a specific chest and follow it through the three map views."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import (
    NAMES,
    PREFIX,
    RU,
    TIER_I_LIBRARY_ROWS,
    TIER_I_SEARCH_COUNTS,
    TIER_II_POUCH,
    ProjectHandler,
    ProjectServer,
)


def check_collections(page):
    page.wait_for_selector('header:not([inert])')
    opener = page.locator('#journalBtn')
    opener.press('Enter')
    status = page.locator('#libRows article > button')
    term = page.locator('#term')
    size = page.viewport_size
    for kind in ['ach', 'beasts', '']:
        page.locator('#libSections button').nth(['', 'ach', 'beasts'].index(kind)).click()
        term.fill('' if kind else 'n1017')
        for width, height in [(320, 280), (390, 260), (568, 320)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert status.first.evaluate(script('tests/guide-probes.ts', 'collectionAction')), (
                kind,
                width,
                height,
                'Collection action clipped above keyboard',
            )
    page.set_viewport_size(size)
    metadata = page.locator('#libRows article small').inner_text().split(' · ')
    assert metadata[0] != metadata[1], metadata
    term.fill('')
    for kind in ['ach', 'beasts', '']:
        page.locator('#libSections button').nth(['', 'ach', 'beasts'].index(kind)).click()
        entry = status.nth(13)
        entry.focus()
        before = entry.inner_text()
        scroll = page.locator('#libRows').evaluate(script('tests/guide-probes.ts', 'scrollTop'))
        page.keyboard.press('Enter')
        expect(entry).not_to_have_text(before)
        expect(entry).to_be_focused()
        assert page.locator('#libRows').evaluate(script('tests/guide-probes.ts', 'scrollTop')) == scroll
    # A status change can remove the only matching row.
    term.fill('n1017')
    page.select_option('#which', '0')
    status.press('Enter')
    expect(status).to_have_count(0)
    expect(term).to_be_focused()
    # Changing text type must narrow the active status, not silently clear it.
    page.select_option('#kind', 'n')
    expect(page.locator('#which')).to_have_value('0', timeout=1000)
    expect(status).to_have_count(0)
    page.select_option('#which', '1')
    expect(status).to_have_count(1)
    page.select_option('#kind', 'b')
    expect(status).to_have_count(0)
    page.select_option('#kind', '')
    expect(page.locator('#which')).to_have_value('1')
    expect(status).to_have_count(1)
    page.select_option('#which', '')
    note = page.locator('#libRows .locateNote')
    name = page.locator('#libRows .bookName').inner_text()
    assert name in note.get_attribute('aria-label')
    note.press('Enter')
    expect(page.locator('#info h3')).to_be_focused()
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()
    expect(page.locator('#info')).to_be_hidden()


def check_landing(page, language):
    # The detached landing in the tier I barracks has two loose items. Its
    # keyboard focus ring must not run behind the floating close button.
    for number, key in [(185970, 'weapon_Hammer_1hand_534ATL'), (310919, 'weapon_shield_507ATL')]:
        page.locator('#directory').press('Enter')
        page.select_option('#which', '0')
        page.fill('#term', f'#{number}')
        page.locator('#term').press('Enter')
        title = page.locator('#info h3')
        expect(title).to_be_focused()
        expect(title).to_have_text(NAMES[language][key])
        position = title.bounding_box()
        close = page.locator('#close').bounding_box()
        assert (
            position['x'] + position['width'] + 6 <= close['x']
            or position['y'] >= close['y'] + close['height'] + 6
        ), (position, close)
        page.keyboard.press('Escape')
        expect(page.locator('#directory')).to_be_focused()


def check_item_names(page, language):
    check_landing(page, language)
    # Ground markers and their chests should answer to the same item names.
    # Spoiler mode must also hide matches cached during a previous search.
    opener = page.locator('#directory')
    term = page.locator('#term')
    rows = page.locator('#libRows article[data-group]')
    opener.click()
    # Pouches are searchable containers, but their contents are unknown until Live sees them.
    page.select_option('#kind', '7')
    for tier, ids in [('0', range(256252, 256269)), ('1', [TIER_II_POUCH])]:
        page.select_option('#which', tier)
        for query in (NAMES[language]['BagOfCoins'], NAMES['zh']['BagOfCoins'], 'BagOfCoins'):
            term.fill(query)
            expect(rows.locator('b')).to_have_text([NAMES[language]['BagOfCoins']] * len(ids))
            expect(rows.locator('small')).to_contain_text([f'#{marker}' for marker in ids])
        expect(rows.locator('.resultStock')).to_have_count(0)
    page.select_option('#which', '')
    page.select_option('#kind', 'scene')
    expect(rows).to_have_count(0)
    page.select_option('#kind', '')
    for tier, key, ids in [
        ('0', 'key_bronze', [183639, 213224]),
        ('2', 'key_metal', [266870, 266871, 462574]),
        ('2', 'key_gold', [275391, 476160]),
    ]:
        page.select_option('#which', tier)
        for query in (NAMES[language][key], NAMES['zh'][key], key):
            term.fill(query)
            expect(rows).to_have_count(len(ids))
            for marker in ids:
                row = rows.filter(has_text='#' + str(marker))
                expect(row).to_contain_text(NAMES[language][key])
    page.select_option('#which', '')
    for key, total in [
        ('key_bronze', 4),
        ('key_gold', 3),
        ('key_mechanics', 3),
        ('key_metal', 5),
        ('key_usual', 2),
        ('note_diary_page', 3),
        ('note_bloody', 9),
    ]:
        term.fill(NAMES[language][key])
        expect(rows).to_have_count(total)
        order = rows.locator('small').all_text_contents()
        term.fill(key)
        expect(rows).to_have_count(total)
        assert rows.locator('small').all_text_contents() == order
    expect(rows.filter(has_text='#332421')).to_have_count(1)
    expect(rows.filter(has_text='#354776')).to_have_count(0)
    # A category-specific lookup still accepts raw quest action names.
    page.select_option('#kind', '10')
    expect(rows.filter(has_text='#235331')).to_have_count(1)
    page.select_option('#kind', '')
    expect(rows).to_have_count(9)
    # Extending an exact catalog key switches back to matching raw scene
    # names. A note and a quest action share this transform.
    term.fill('note_bloody_2')
    expect(rows.filter(has_text='#235331')).to_have_count(2)
    term.fill('#235331')
    expect(rows).to_have_count(2)
    term.fill('note_usual')
    expect(rows).to_have_count(12)
    page.select_option('#which', '0')
    term.fill(NAMES['de']['note_bloody'])
    title = 'Diary of the Crimson Swords Paladin'
    expect(rows.filter(has_text='#235331').locator('b')).to_contain_text(
        RU[title] if language == 'ru' else title
    )
    term.fill(NAMES[language]['key_bronze'])
    rows.filter(has_text='#213224').locator('button').press('Enter')
    expect(page.locator('#info h3')).to_have_text(NAMES[language]['key_bronze'])
    page.click('#close')
    for hide in (True, False):
        page.click('#show')
        page.locator('#veil').set_checked(hide)
        page.click('#closeLayers')
        opener.click()
        for query in (NAMES[language]['key_bronze'], 'key_bronze', NAMES['zh']['key_bronze']):
            term.fill(query)
            expect(rows).to_have_count(0 if hide else 2)
        page.select_option('#which', '')
        for query in ('note_bloody', NAMES[language]['note_bloody']):
            term.fill(query)
            expect(rows).to_have_count(0 if hide else 9)
        page.click('#libClose')


def check(page, url, mobile):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url + ('?lang=ru' if mobile else '?lang=en'))
    page.set_default_timeout(30000)
    check_collections(page)
    check_item_names(page, 'ru' if mobile else 'en')
    opener = page.locator('#directory')
    term = page.locator('#term')
    dialog = page.locator('#library')

    def activate(button):
        if mobile:
            button.tap()
        else:
            button.press('Enter')

    activate(opener)
    expect(term).to_be_focused()
    expect(dialog).to_have_accessible_name(RU['Map search'] if mobile else 'Map search')
    expect(page.locator('#libInfo')).to_have_role('status')
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()
    activate(opener)
    # Copy the identifier exactly as it appears in the row. A different
    # tier must be an explicit choice and must keep the type and query.
    page.select_option('#kind', 'scene')
    term.fill('#205877')
    expect(page.locator('#libRows article[data-group]')).to_have_count(1)
    expect(page.locator('#libRows .resultMarker svg path')).to_have_count(1)
    assert page.locator('#libRows .resultStock').evaluate(
        script('tests/guide-probes.ts', 'stockLayout')
    )
    other_tier_marker = '#328598'
    term.fill(other_tier_marker)
    expect(page.locator('#libRows article[data-group]')).to_have_count(0)
    expand = page.locator('#libRows .expandSearch')
    expect(expand).to_be_visible()
    expand.focus()
    page.evaluate(script('tests/guide-probes.ts', 'dispatchLoot'))
    expect(expand).to_be_focused()
    activate(expand)
    expect(term).to_be_focused()
    expect(term).to_have_value(other_tier_marker)
    expect(page.locator('#which')).to_have_value('')
    expect(page.locator('#kind')).to_have_value('scene')
    expect(page.locator('#libRows article')).to_have_count(1)
    expect(page.locator('#libRows article')).to_contain_text(other_tier_marker)
    term.fill(other_tier_marker[:-1])
    expect(page.locator('#libRows article[data-group]')).to_have_count(0)
    expect(expand).to_have_count(0)
    term.press('End')
    term.press(other_tier_marker[-1])
    expect(page.locator('#libRows article[data-group]')).to_have_count(1)
    page.select_option('#kind', '')
    page.select_option('#which', '0')
    term.fill('')
    rows = page.locator('#libRows article[data-group]')
    first = rows.first.element_handle()
    term.fill('205877')
    page.evaluate(script('tests/guide-probes.ts', 'dispatchLoot'))
    expect(page.locator('#libInfo')).to_contain_text(
        '1 ' + (RU[' of '].strip() if mobile else 'of') + f' {TIER_I_LIBRARY_ROWS}'
    )
    term.fill('')
    assert first.evaluate(script('tests/guide-probes.ts', 'firstResult'))
    term.fill('2')
    expect(rows).to_have_count(TIER_I_SEARCH_COUNTS['2'])
    term.fill('20')
    expect(rows).to_have_count(TIER_I_SEARCH_COUNTS['20'])
    term.press('Enter')
    expect(term).to_be_focused()
    term.fill('205877')
    result = page.locator('#libRows article > button')
    expect(result).to_have_count(1)
    if mobile:
        # A reduced viewport approximates the space above a software keyboard.
        for width, height in [(320, 280), (390, 260), (568, 320), (640, 320)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert result.evaluate(script('tests/guide-probes.ts', 'searchAction')), (
                width,
                height,
                'search action clipped',
            )
    else:
        for state in [{'isComposing': True}, {'keyCode': 229}, {'repeat': True}]:
            term.dispatch_event('keydown', {'key': 'Enter', **state})
            expect(term).to_be_focused()
    title = page.locator('#libRows article b').first.text_content()
    action = 'Show on map'
    expect(result).to_have_accessible_name(
        (RU[action] if mobile else action)
        + ' · '
        + title
        + ' · '
        + (RU['Tier '] if mobile else 'Tier ')
        + '1 · #205877'
    )
    if mobile:
        result.tap()
        page.set_viewport_size({'width': 390, 'height': 740})
    else:
        term.press('Enter')
        expect(page.locator('#info h3')).to_be_focused()
        page.keyboard.press('Escape')
        expect(opener).to_be_focused()
        activate(opener)
        term.fill('205877')
        result.press('Enter')
        expect(page.locator('#info h3')).to_be_focused()
    expect(dialog).not_to_be_visible()
    expect(page.locator('#info details')).to_contain_text('#205877')
    for selector, content in [
        ('#openRelief', '#read3'),
        ('#explore3', '#exCard'),
        ('#exPlan', '#info'),
    ]:
        activate(page.locator(selector))
        panel = page.locator(content)
        expect(panel).to_be_visible(timeout=30000)
        expect(panel.locator('.inventory [role="listitem"]')).to_have_count(2)
        expect(panel.locator('.inventory strong')).to_have_text('×5')
    expect(page.locator('#info details')).to_contain_text('#205877')
    assert not errors, errors
    print(
        'Touch' if mobile else 'Keyboard',
        'chest 205877 retained through 2D, relief, 3D and 2D',
        flush=True,
    )


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for mobile in [True, False]:
            page = browser.new_page(
                viewport={'width': 390 if mobile else 1280, 'height': 740 if mobile else 720},
                has_touch=mobile,
                is_mobile=mobile,
                service_workers='block',
            )
            check(page, f'http://127.0.0.1:{server.server_port}{PREFIX}', mobile)
            page.close()
        browser.close()


if __name__ == '__main__':
    main()
