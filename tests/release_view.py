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
    page.select_option('#which', value='0')
    page.select_option('#kind', value='')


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
            for n, order in enumerate(places['routeOrder']):
                p.click('#guide')
                p.click('#walkthrough')
                p.select_option('#labBody select', index=n)
                expect(p.locator('.stageMap')).to_have_count(len(order))
                assert p.evaluate("""()=>[...document.querySelectorAll('.stageMap')].every(b=>
                  b.clientHeight>=36 && b.getBoundingClientRect().right<=innerWidth)""")
                p.locator('.stageMap').last.click()
                expect(p.locator('#lab')).not_to_be_visible()
                expect(p.locator('#steps [aria-current=step] span')).to_have_text(str(len(order)))
                expect(p.locator('#steps input:checked')).to_have_count(0)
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
