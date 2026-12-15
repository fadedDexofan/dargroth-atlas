"""Review every creature and open the matching map results on a Pages URL."""

import json
import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ROOT, RU, ProjectHandler, ProjectServer


def check(browser, url, lang):
    page = browser.new_page(viewport={'width': 1280, 'height': 760}, service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url + '?lang=' + lang)
    page.wait_for_selector('header:not([inert])')
    page.locator('#journalBtn').press('Enter')
    page.locator('#libSections button').nth(2).click()
    cards = page.locator('#libRows .beast')
    expect(cards).to_have_count(18)
    expect(cards.locator('img.atlasSprite')).to_have_count(18)
    labels = RU if lang == 'ru' else {}
    for key, name, hp, _, *flags in json.loads((ROOT / 'data/v0.4/collections.json').read_text())[
        'creatures'
    ]:
        card = page.locator(f'[data-creature="{key}"]')
        expect(card.locator('h3')).to_have_text(labels.get(name, name))
        expect(card.locator('dd').first).to_have_text(str(hp))
        if not any(flags):
            expect(card.locator('dd').last).to_have_text(labels.get('None listed', 'None listed'))
        expect(card.locator('.beastPlaces')).to_have_count(int(key != 'creature_skeleton'))
    missing = 'No verified map location.'
    expect(cards.locator('.beastFoot')).to_have_count(18)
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
    locations = {}
    for tier in json.loads((ROOT / 'data/v0.4/interactions.json').read_text()):
        for group, x, z, _, name, _, active, _, _, point_id, *_ in tier['points']:
            if group == 22:
                flag = 'Possible location' if active else 'May be absent'
                locations.setdefault(name, []).append((x, z, point_id, labels.get(flag, flag)))
    for name, count in [
        ('Spider', 452),
        ('Niss', 149),
        ('Undead', 123),
        ('Cruel', 87),
        ('Observer', 10),
        ('Grue', 1),
        ('Bloodguzzler', 28),
        ('Kort', 46),
        ('Rat', 15),
        ('Prisoner', 28),
    ]:
        target = page.locator('.beastPlaces').filter(has_text=labels.get(name, name) + ' · ').first
        target.press('Enter')
        expect(page.locator('#kind')).to_have_value('22')
        results = page.locator('#libRows [data-group="22"]')
        expect(results).to_have_count(count)
        for text, (x, z, point_id, flag) in zip(
            results.locator('small').all_text_contents(), locations[name], strict=True
        ):
            # Keep axis labels attached to their numbers on narrow result cards.
            assert f'X\u00a0{x:g} · Z\u00a0{z:g}' in text and f'#{point_id}' in text, text
            assert (
                text.count(flag) == 1
                and labels.get('Creature locations', 'Creature locations') not in text
            ), text
        page.locator('#library .dialogHead button:not(.dismiss)').click()
        expect(target).to_be_focused()
    page.fill('#term', 'Bile Matriarch')
    expect(cards).to_have_count(1)
    cards.locator('.beastPlaces').click()
    page.select_option('#which', '0')
    page.locator('#libRows article > button').first.press('Enter')
    expect(page.locator('#info h3')).to_contain_text(labels.get('Spider', 'Spider'))
    page.click('#close')
    page.locator('#show').press('Enter')
    page.check('#veil')
    page.click('#closeLayers')
    page.locator('#journalBtn').press('Enter')
    page.locator('#libSections button').nth(2).click()
    expect(cards).to_have_count(18)
    expect(page.locator('.beastPlaces')).to_have_count(0)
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
        lang, '18 illustrated entries, all 939 locations by group, keyboard, spoilers and mobile layout'
    )


with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    for lang in ['en', 'ru']:
        check(browser, f'http://127.0.0.1:{server.server_port}{PREFIX}', lang)
    browser.close()
