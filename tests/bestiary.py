"""Review every creature and open the matching map results on a Pages URL."""

import json
import os
import threading
from collections import Counter

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ROOT, RU, ProjectHandler, ProjectServer


def check_locations(page, labels, creatures):
    tiers = json.loads((ROOT / 'data/v0.4/interactions.json').read_text())
    variants = json.loads((ROOT / 'data/v0.4/guides.json').read_text())['creatures']
    names = {key: labels.get(name, name) for key, name, *_ in creatures}
    locations = {}
    totals = Counter()
    for tier, (scene, groups) in enumerate(zip(tiers, variants, strict=True), 1):
        lookup = {number: key for key, ids in groups.items() for number in ids}
        assert len(lookup) == sum(map(len, groups.values()))
        for group, x, z, _, name, _, active, _, _, number, *_ in scene['points']:
            if group != 22:
                continue
            totals[name] += 1
            if name in ('Rat', 'Prisoner'):
                key = name
                names[key] = labels.get(name, name)
            else:
                key = lookup.pop(number)
            flag = 'Possible location' if active else 'Initially inactive'
            locations.setdefault(key, []).append((tier, x, z, number, labels.get(flag, flag)))
        assert not lookup, lookup
    assert totals == {
        'Spider': 452,
        'Niss': 149,
        'Undead': 123,
        'Cruel': 87,
        'Observer': 10,
        'Grue': 1,
        'Bloodguzzler': 28,
        'Kort': 46,
        'Rat': 15,
        'Prisoner': 28,
    }
    assert set(locations) == names.keys() - {'creature_skeleton'}
    expect(page.locator('.otherCreatures .beastPlaces')).to_have_count(2)
    listing = page.locator('#libRows')
    results = listing.locator('article[data-group="22"]')
    back = page.locator('#library .dialogHead button:not(.dismiss)')
    for key, points in locations.items():
        name = names[key]
        if key in ('Rat', 'Prisoner'):
            target = page.locator('.otherCreatures .beastPlaces').filter(has_text=name)
        else:
            target = page.locator(f'[data-creature="{key}"] .beastPlaces')
        target.focus()
        scroll = listing.evaluate(script('tests/guide-probes.ts', 'scrollTop'))
        target.press('Enter')
        expect(page.locator('#kind')).to_have_value('22')
        expect(page.locator('#which')).to_have_value('')
        expect(page.locator('#term')).to_have_value(name)
        expect(results).to_have_count(len(points))
        expect(page.locator('#libInfo')).to_have_text(
            labels.get('Possible locations', 'Possible locations') + f' · {len(points)}'
        )
        possible = labels.get('Possible location', 'Possible location')
        for heading, text, action, (tier, x, z, number, flag) in zip(
            results.locator('b').all_text_contents(),
            results.locator('small').all_text_contents(),
            results.locator('button').all(),
            points,
            strict=True,
        ):
            # The name belongs to the list and each accessible action. The
            # distinguishing information for sighted readers is the location.
            level = labels.get('Tier ', 'Tier ') + str(tier)
            assert heading.startswith(level) and name not in heading, (key, heading)
            assert f'X\u00a0{x:g} · Z\u00a0{z:g}' in text and f'#{number}' in text, text
            assert text.count(flag) == int(flag != possible), text
            assert labels.get('Creature locations', 'Creature locations') not in text, text
            action_name = action.get_attribute('aria-label')
            assert name in action_name and level in action_name and f'#{number}' in action_name
            if flag != possible:
                assert flag in action_name
        back.press('Enter')
        expect(target).to_be_focused()
        assert listing.evaluate(script('tests/guide-probes.ts', 'scrollTop')) == scroll, key
    return names


def check_return(page, names, labels):
    listing = page.locator('#libRows')
    term = page.locator('#term')
    which = page.locator('#which')
    scroll_top = script('tests/guide-probes.ts', 'scrollTop')
    for key, query, tier, marker, count in [
        ('spider_Bile_Matriarch', 'Bile Matriarch', '0', '#187497', 1),
        ('creature_corpse_alive', 'Undead', '3', '#545133', 2),
        ('creature_crael', '100', '2', '#332410', 23),
        ('creature_niss', 'Niss', '1', '#467019', 19),
    ]:
        term.fill(query)
        if key == 'spider_Bile_Matriarch':
            expect(listing.locator('.beast')).to_have_count(1)
        which.select_option('0')  # Remaining, not all statuses.
        target = page.locator(f'[data-creature="{key}"] .beastPlaces')
        target.focus()
        card_scroll = listing.evaluate(scroll_top)
        target.press('Enter')
        total = listing.locator('article[data-group="22"]').count()
        which.select_option(tier)
        expect(page.locator('#libInfo')).to_have_text(
            labels.get('Showing ', 'Showing ') + str(count) + labels.get(' of ', ' of ') + str(total)
        )
        results = listing.locator('article[data-group="22"]')
        expect(results).to_have_count(count)
        action = listing.locator('article').filter(has_text=marker).locator('button')
        action.focus()
        result_scroll = listing.evaluate(scroll_top)
        if marker == '#332410':
            assert result_scroll > 0 and card_scroll > 0
        action.press('Enter')
        expect(page.locator('#info h3')).to_contain_text(names[key])
        expect(page.locator('#info details')).to_contain_text(marker)
        if marker == '#545133':
            for text in [
                'Initially inactive',
                'It’s unknown whether the creature appears here during a run.',
            ]:
                expect(page.locator('#info')).to_contain_text(labels.get(text, text))
        page.locator('#info .itemReturn').press('Enter')
        expect(action).to_be_focused()
        expect(results).to_have_count(count)
        expect(page.locator('#kind')).to_have_value('22')
        expect(which).to_have_value(tier)
        expect(term).to_have_value(names[key])
        assert listing.evaluate(scroll_top) == result_scroll, key
        page.locator('#library .dialogHead button:not(.dismiss)').press('Enter')
        expect(target).to_be_focused()
        assert listing.evaluate(scroll_top) == card_scroll, key
        expect(which).to_have_value('0')
        expect(term).to_have_value(query)
    # Leaving the locations dialog and then the marker by keyboard restores
    # the original toolbar button even when focus was on the back action.
    target.press('Enter')
    which.select_option(tier)
    action.press('Enter')
    back = page.locator('#info .itemReturn')
    back.press('Enter')
    page.keyboard.press('Escape')
    expect(back).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#info')).to_be_hidden()
    expect(page.locator('#journalBtn')).to_be_focused()
    page.locator('#journalBtn').press('Enter')
    page.locator('#libSections button').nth(2).click()
    term.fill(query)
    # Editing even the displayed name changes an exact variant query to
    # free text. Cached variant rows must not survive a switch to full search.
    target.press('Enter')
    expect(listing.locator('article[data-group="22"]')).to_have_count(68)
    term.select_text()
    term.press('Backspace')
    term.fill('Niss')
    expect(listing.locator('article[data-group="22"]')).to_have_count(149)
    expect(page.locator('#libTitle')).to_have_text(labels.get('Map search', 'Map search'))
    expect(listing.locator('article[data-group="22"] b').first).not_to_contain_text(
        labels.get('Tier ', 'Tier ')
    )
    page.click('#libClose')
    # A free-text query still includes related species, unlike a card link.
    page.locator('#directory').press('Enter')
    which.select_option('')
    page.select_option('#kind', '22')
    for query, count in [('Spider', 452), ('Niss', 149)]:
        term.fill(query)
        expect(listing.locator('article[data-group="22"]')).to_have_count(count)
    page.click('#libClose')


def check(browser, url, lang):
    page = browser.new_page(viewport={'width': 1280, 'height': 760}, service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    page.goto(url + '?lang=' + lang)
    page.wait_for_selector('header:not([inert])')
    page.locator('#journalBtn').press('Enter')
    page.locator('#libSections button').nth(2).click()
    cards = page.locator('#libRows .beast')
    expect(cards).to_have_count(18)
    expect(cards.locator('img.atlasSprite')).to_have_count(18)
    labels = RU if lang == 'ru' else {}
    creatures = json.loads((ROOT / 'data/v0.4/collections.json').read_text())['creatures']
    for key, name, hp, _, *flags in creatures:
        card = page.locator(f'[data-creature="{key}"]')
        expect(card.locator('h3')).to_have_text(labels.get(name, name))
        expect(card.locator('dd').first).to_have_text(str(hp))
        if not any(flags):
            expect(card.locator('dd').last).to_have_text(labels.get('None listed', 'None listed'))
        expect(card.locator('.beastPlaces')).to_have_count(int(key != 'creature_skeleton'))
    missing = 'No verified map location.'
    expect(cards.locator('.beastFoot')).to_have_count(18)
    message = 'It’s unclear whether this creature appears on tier {tier}.'
    notice = labels.get(message, message).replace('{tier}', '4')
    expect(cards.filter(has_text=notice)).to_have_count(1)
    expect(page.locator('[data-creature="creature_corpse_alive"] .beastFoot')).to_contain_text(notice)
    expect(page.locator('[data-creature="creature_skeleton"] .beastFoot')).to_have_text(
        labels.get(missing, missing)
    )
    for width in [1280, 768, 390, 320]:
        page.set_viewport_size({'width': width, 'height': 720})
        for selector in ['#library', '#libRows']:
            assert page.locator(selector).evaluate(script('tests/guide-probes.ts', 'fits')), (
                lang,
                width,
            )
        page.locator('#libClose').click(timeout=4000, trial=True)
    # The first result and its whole primary action must fit on short phones.
    page.set_viewport_size({'width': 320, 'height': 480})
    page.fill('#term', 'Bile Matriarch')
    first = page.locator('[data-creature="spider_Bile_Matriarch"]')
    expect(first.locator('h3')).to_be_in_viewport(ratio=1)
    expect(first.locator('.beastPlaces')).to_be_in_viewport(ratio=1)
    first.locator('.beastPlaces').press('Enter')
    heights = page.locator('#libRows article b')
    assert heights.evaluate_all(script('tests/guide-probes.ts', 'heightUnitsFit'))
    metadata = page.locator('#libRows article small')
    assert metadata.evaluate_all(script('tests/guide-probes.ts', 'separatorsFit'))
    # Rotating a phone must preserve the space for the full all-tiers label.
    initial_width = page.locator('#which').bounding_box()['width']
    page.set_viewport_size({'width': 568, 'height': 320})
    assert page.locator('#which').bounding_box()['width'] >= initial_width
    page.locator('#libRows article > button').first.press('Enter')
    page.locator('#info details summary').press('Enter')
    details = page.locator('#info details div')
    expect(details).to_be_visible()
    assert details.evaluate_all(script('tests/guide-probes.ts', 'separatorsFit'))
    page.locator('#info .itemReturn').press('Enter')
    page.locator('#library .dialogHead button:not(.dismiss)').press('Enter')
    expect(first.locator('.beastPlaces')).to_be_focused()
    page.fill('#term', '')
    page.set_viewport_size({'width': 320, 'height': 720})
    names = check_locations(page, labels, creatures)
    check_return(page, names, labels)
    page.locator('#show').press('Enter')
    page.check('#veil')
    page.click('#closeLayers')
    page.locator('#journalBtn').press('Enter')
    page.locator('#libSections button').nth(2).click()
    expect(cards).to_have_count(18)
    expect(page.locator('.beastPlaces')).to_have_count(0)
    expect(page.locator('.otherCreatures')).to_have_count(0)
    expect(cards.locator('.beastFoot')).to_have_count(0)
    page.evaluate(script('tests/guide-probes.ts', 'denyWrites'), 'all')
    tabs = page.locator('#libSections button')
    for index in [2, 1, 0]:
        tabs.nth(index).click()
        target = page.locator('#libRows article > button').first
        before = target.inner_text()
        target.press('Enter')
        expect(target).to_have_text(before, timeout=800)
        expect(target).to_be_focused()
        expect(page.locator('#libInfo')).to_contain_text(
            labels.get(
                'Could not save this change. Check your browser storage settings or free up space.',
                'Could not save this change.',
            )
        )
        if index:
            expect(page.locator('#kind')).to_be_hidden()
    expect(page.locator('#kind option')).to_have_count(4)
    page.fill('#term', '#1017')
    expect(page.locator('#libRows article small')).to_contain_text('#1017')
    page.fill('#term', '#999999999')
    expect(page.locator('#libRows')).to_have_text(labels.get('No matches.', 'No matches.'))
    assert not errors, errors
    page.close()
    print(
        lang,
        '18 illustrated entries, 939 placements, round trips, keyboard, spoilers and mobile layout',
    )


with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    for lang in ['en', 'ru']:
        check(browser, f'http://127.0.0.1:{server.server_port}{PREFIX}', lang)
    browser.close()
