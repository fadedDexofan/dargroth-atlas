"""Verify guide navigation and grouped inventory against the shipped catalogs."""

import json
import os
import threading
from collections import Counter

from playwright.sync_api import expect, sync_playwright
from smoke import NAMES, PREFIX, ROOT, RU, ProjectHandler, ProjectServer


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
    actual = rows.evaluate_all(r"""rows=>Object.fromEntries(rows.map(row=>[
        row.querySelector('small').textContent.match(/#(\d+)/)[1],
        [...row.querySelectorAll('[role=listitem]')].map(el=>[
           el.querySelector('.itemName').textContent,
           Number(el.querySelector('strong')?.textContent.split('×')[1] || 1)
        ])
    ]))""")
    assert actual == expected
    possible = RU['Possible loot'] if lang == 'ru' else 'Possible loot'
    scene = RU['Scene items'] if lang == 'ru' else 'Scene items'
    expect(rows.filter(has_text='#324458').locator('.inventorySource')).to_contain_text(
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
        r"""(input, queries) => queries.filter(([, , term, ids]) => {
            input.value = term;
            input.dispatchEvent(new Event('input', {bubbles:true}));
            const rows = document.querySelectorAll('#libRows article[data-group="7"] small:first-of-type');
            const found = new Set(Array.from(rows, row => row.textContent.match(/#(\d+)/)?.[1]));
            return !ids.every(id => found.has(id));
        })""",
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
        assert items.evaluate_all('rows=>rows.every(el=>el.scrollWidth<=el.clientWidth+1)')
        explanation = card.locator('.inventoryNote')
        expect(explanation).to_have_text(RU[note] if lang == 'ru' else note)
        explanation.scroll_into_view_if_needed()
        expect(explanation).to_be_in_viewport()
        page.click(button)
    page.click('#close')


def check_camera(page):
    for width, height in [(390, 844), (844, 390), (568, 320), (320, 568)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert page.evaluate("""()=>{
          const rect=id=>document.getElementById(id).getBoundingClientRect();
          const card=rect('exCard'),scene=rect('exScene');
          const x=scene.left+scene.width/2,y=scene.top+scene.height/2;
          if(card.left<x && card.right>x && card.top<y && card.bottom>y) return false;
          return ['exVisit','exLocate','exDismiss'].every(id=>{
            const b=rect(id);
            return document.getElementById(id).contains(document.elementFromPoint(
              b.x+b.width/2,b.y+b.height/2));
          });
        }"""), (width, height)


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
            assert link.evaluate("""el=>
              el.clientHeight>=36 && el.getBoundingClientRect().right<=innerWidth""")
            link.tap()
            expect(page.locator('#lab')).not_to_be_visible()
            expect(page.locator('#brief')).to_have_text(f'{step + 1} · {title}')
            expect(page.locator('#steps [aria-current=step] span')).to_have_text(str(step + 1))
            expect(page.locator('#steps input:checked')).to_have_count(0)
            assert page.evaluate(
                """async ([tier,u,v])=>{
              const {project}=await import('./src/map.js');
              const plan=document.getElementById('map');
              const [x,y]=project(u,v);
              return document.getElementById('tier').selectedIndex===tier &&
                     Math.abs(x-plan.clientWidth/2)<1 && Math.abs(y-plan.clientHeight/2)<1;
            }""",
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
            for term, count in [('2', 712), ('20', 279), ('205877', 1), ('20', 279), ('205877', 1)]:
                p.fill('#term', term)
                expect(p.locator('#libRows article')).to_have_count(count)
            result = p.locator('#libRows article').first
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
                assert items.evaluate_all('rows=>rows.every(el=>el.scrollWidth<=el.clientWidth+1)')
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
            expect(p.locator('#info details')).to_contain_text('#328587')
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
            p.evaluate('localStorage.clear()')
            print(lang, 'guide, notes, requirements and inventory passed')
        b.close()
        assert not errors, errors


if __name__ == '__main__':
    main()
