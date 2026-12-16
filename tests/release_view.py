"""Verify guide navigation and grouped inventory against the shipped catalogs."""

import json
import os
import threading
from collections import Counter

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import NAMES, PREFIX, ROOT, RU, TIER_I_SEARCH_COUNTS, ProjectHandler, ProjectServer


def check_contents(page, lang):
    prefills = json.loads((ROOT / 'data/v0.4/prefills.json').read_text())
    unknown = RU['Unidentified item'] if lang == 'ru' else 'Unidentified item'
    expected = {
        point: [[NAMES[lang][key] if key else unknown, count] for key, count in Counter(keys).items()]
        for tier in prefills
        for point, keys in tier.items()
    }
    page.select_option('#kind', 'scene')
    page.select_option('#which', value='')
    rows = page.locator('#libRows article')
    expect(rows).to_have_count(len(expected))
    actual = rows.evaluate_all(script('tests/scene-probes.ts', 'inventoryRows'))
    assert actual == expected
    possible = RU['Possible loot'] if lang == 'ru' else 'Possible loot'
    scene = RU['Scene items'] if lang == 'ru' else 'Scene items'
    expect(rows.filter(has_text='#324474').locator('.inventorySource')).to_contain_text(
        f'{possible} (9)'
    )
    expect(rows.locator('.inventorySource').filter(has_text=scene)).to_have_count(75)
    check_item_search(page, prefills)
    page.select_option('#which', value='0')
    page.select_option('#kind', value='')


def check_item_search(page, prefills):
    by_item = {}
    for tier in prefills:
        for point, keys in tier.items():
            for key in set(keys):
                by_item.setdefault(key, []).append(point)
    queries = [
        [locale, key, pack[key], ids] for locale, pack in NAMES.items() for key, ids in by_item.items()
    ]
    # Search also matches substrings, so other boxes can be legitimate results.
    missing = page.locator('#term').evaluate(
        script('tests/scene-probes.ts', 'missingQueries'),
        queries,
    )
    assert not missing, missing[:3]
    page.fill('#term', '')


def check_choices(page, lang):
    page.click('#directory')
    page.select_option('#kind', 'scene')
    page.select_option('#which', '')
    page.fill('#term', 'legendary_crossbow')
    page.locator('#libRows article button').click()
    note = 'Depending on your character, the game may remove some items from this list.'
    for selector, button in [
        ('#info', '#openRelief'),
        ('#read3', '#explore3'),
        ('#exCard', '#exPlan'),
    ]:
        card = page.locator(selector)
        items = card.locator('.inventoryItem')
        expect(items).to_have_count(9)
        assert items.evaluate_all(script('tests/scene-probes.ts', 'inventoryFits'))
        explanation = card.locator('.inventoryNote')
        expect(explanation).to_have_text(RU[note] if lang == 'ru' else note)
        explanation.scroll_into_view_if_needed()
        expect(explanation).to_be_in_viewport()
        page.click(button)
    page.click('#close')


def check_camera(page):
    for width, height in [(390, 844), (844, 390), (568, 320), (320, 568)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert page.evaluate(script('tests/scene-probes.ts', 'cameraVisible')), (width, height)


def check_walkthrough(page, lang, places):
    visited = 0
    for tier, order in enumerate(places['routeOrder']):
        rows = {row[6]: row for row in places['routes'][tier]}
        for step, key in enumerate(order):
            u, v, name = rows[key][:3]
            title = RU[name] if lang == 'ru' else name
            page.tap('#guide')
            page.tap('#walkthrough')
            page.select_option('#labBody select', index=tier)
            expect(page.locator('.stageMap')).to_have_count(len(order))
            link = page.locator(f'[data-stage="{tier}_{step}"] .stageMap')
            expect(link).to_have_accessible_name(
                (RU['Show on map'] if lang == 'ru' else 'Show on map') + ' · ' + title
            )
            assert link.evaluate(script('tests/scene-probes.ts', 'linkVisible'))
            link.tap()
            expect(page.locator('#lab')).not_to_be_visible()
            expect(page.locator('#brief')).to_have_text(f'{step + 1} · {title}')
            expect(page.locator('#steps [aria-current=step] span')).to_have_text(str(step + 1))
            expect(page.locator('#steps input:checked')).to_have_count(0)
            assert page.evaluate(
                script('tests/scene-probes.ts', 'visitedStage'),
                [tier, u, v],
            ), (lang, tier, key)
            visited += 1
        print(lang, 'tier', tier + 1, 'verified destinations', len(order), flush=True)
    assert visited == 47


def main():
    places = json.loads((ROOT / 'data/v0.4/places.json').read_text())
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        p = b.new_page(
            viewport={'width': 320, 'height': 568},
            has_touch=True,
            is_mobile=True,
            service_workers='block',
        )
        errors = []
        p.on('pageerror', lambda err: errors.append(str(err)))
        for lang in ('ru', 'en'):
            p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            p.click('#directory')
            check_contents(p, lang)
            for term in ('2', '20', '205877', '20', '205877'):
                p.fill('#term', term)
                expect(p.locator('#libRows article')).to_have_count(TIER_I_SEARCH_COUNTS[term])
            result = p.locator('#libRows article').first
            expect(result.locator('small')).to_contain_text('#205877')
            expect(result.locator('[role=listitem]')).to_have_count(2)
            result.locator('button').click()
            for selector, button in [
                ('#info', '#openRelief'),
                ('#read3', '#explore3'),
                ('#exCard', '#exPlan'),
            ]:
                items = p.locator(selector + ' .inventory [role=listitem]')
                expect(items).to_have_count(2)
                expect(items.locator('strong')).to_have_text('×5')
                assert items.evaluate_all(script('tests/scene-probes.ts', 'inventoryFits'))
                if selector == '#exCard':
                    check_camera(p)
                p.click(button)
            p.click('#close')
            check_choices(p, lang)
            check_walkthrough(p, lang, places)
            p.click('#guide')
            p.click('#walkthrough')
            p.select_option('#labBody select', '0')
            p.click('[data-stage="0_1"] summary')
            p.click('[data-stage="0_1"] .noteMap')
            expect(p.locator('#info details')).to_contain_text('#320914')
            p.click('#close')
            p.click('#guide')
            p.click('#walkthrough')
            p.click('[data-stage="0_9"] summary')
            p.locator('[data-stage="0_9"] .requiredStep').first.click()
            expect(p.locator('#steps [aria-current=step] span')).to_have_text('7')
            p.click('#showTracker')
            p.locator('#tabsLive button').nth(6).click()
            expect(p.locator('.routeMap')).to_have_count(47)
            p.locator('[data-move="0-0"]').last.click()
            p.click('[data-location="0_0"]')
            expect(p.locator('#steps [aria-current=step] span')).to_have_text('2')
            expect(p.locator('#steps input:checked')).to_have_count(0)
            p.click('#labButton')
            p.locator('#labTabs button').nth(2).click()
            p.select_option('#labBody select', 'ring')
            p.click('.itemMap')
            expect(p.locator('#info details')).to_contain_text('#328598')
            p.click('#close')
            p.click('#show')
            p.check('#veil')
            p.click('#closeLayers')
            p.click('#directory')
            p.fill('#term', '205877')
            expect(p.locator('#libRows .inventory')).to_have_count(0)
            p.click('#libClose')
            p.click('#guide')
            p.click('#walkthrough')
            p.select_option('#labBody select', index=0)
            expect(p.locator('.stageMap')).to_have_count(1)
            expect(p.locator('.noteMap, .requiredStep')).to_have_count(0)
            p.click('.stageHelp summary')
            expect(p.locator('.stageHelp p').first).to_be_visible()
            p.click('#labClose')
            p.evaluate(script('tests/scene-probes.ts', 'clearStorage'))
            print(lang, 'guide, notes, requirements and inventory passed')
        b.close()
        assert not errors, errors


if __name__ == '__main__':
    main()
