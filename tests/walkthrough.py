"""Follow all 47 objectives with a keyboard and with a narrow touch screen."""

import json
import os
import threading

from playwright.sync_api import sync_playwright
from smoke import PREFIX, ROOT, RU, ProjectHandler, ProjectServer


def check(page, url, mobile, lang, places):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(url + '?lang=' + lang)
    page.set_default_timeout(8000)

    def label(text):
        return RU[text] if lang == 'ru' else text

    def activate(control):
        if mobile:
            control.tap()
        else:
            control.press('Enter')

    def walkthrough():
        if mobile:
            activate(page.locator('#guide'))
        activate(page.locator('#walkthrough'))

    walkthrough()
    # Marking a later entry must leave the keyboard on the same action,
    # even though the recommendation and prerequisite buttons can change.
    late = page.locator('[data-stage="0_11"]')
    activate(late.locator(':scope > details > summary'))
    mark = late.locator(':scope > details > .labRow:last-child button')
    for text in ('Mark incomplete', 'Mark'):
        mark.press('Enter')
        assert mark.inner_text() == label(text)
        assert mark.evaluate('el => el === document.activeElement'), (lang, text, 'lost focus')
    page.locator('#labClose').click()
    if mobile:
        page.tap('#guide')

    visited = 0
    for tier, order in enumerate(places['routeOrder']):
        rows = {r[6]: r for r in places['routes'][tier]}
        for step, key in enumerate(order):
            x, z, name, _, instruction = rows[key][:5]
            walkthrough()
            if page.locator('#labBody select').input_value() != str(tier):
                page.select_option('#labBody select', index=tier)
            current = page.locator(f'[data-stage="{tier}_{step}"]')
            summary = current.locator(':scope > details > summary')
            if not current.locator(':scope > details').evaluate('details=>details.open'):
                activate(summary)
            title = f'{step + 1} · {label(name)}'
            assert summary.inner_text().endswith(title), (lang, tier, key)
            assert current.locator(':scope > details > p').first.text_content() == label(instruction)
            link = current.locator('.stageMap')
            assert link.get_attribute('aria-label') == label('Show on map') + ' · ' + label(name)
            link.scroll_into_view_if_needed()
            assert current.evaluate("""stage=>{
                const link=stage.querySelector('.stageMap'), box=link.getBoundingClientRect();
                const summary=stage.querySelector('summary').getBoundingClientRect();
                return stage.scrollWidth<=stage.clientWidth+1 && box.left>=summary.right &&
                  box.height>=36 && box.right<=innerWidth &&
                  document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===link;
            }"""), (lang, tier, key, 'overlap or clipped')
            activate(link)
            assert page.evaluate(
                """async ([tier, number, title, x, z])=>{
                const {project}=await import('./src/map.js');
                const [u,v]=project(x,z), map=document.querySelector('#map');
                return !document.querySelector('#lab').open &&
                  document.querySelector('#tier').selectedIndex===tier &&
                  document.querySelector('#brief').textContent===title &&
                  document.querySelector('#steps [aria-current=step] span').textContent===String(number) &&
                  !document.querySelector('#steps input:checked') &&
                  Math.abs(u-map.clientWidth/2)<1 && Math.abs(v-map.clientHeight/2)<1;
            }""",
                [tier, step + 1, title, x, z],
            ), (lang, tier, key, 'destination')
            visited += 1
        print(
            lang,
            'tier',
            tier + 1,
            'verified',
            len(order),
            'objective cards and destinations',
            flush=True,
        )
    assert visited == 47 and not errors, errors
    walkthrough()
    assert page.locator('[data-stage="3_15"] > details > summary').evaluate(
        'el=>el===document.activeElement'
    )


def main():
    places = json.loads((ROOT / 'data/v0.4/places.json').read_text())
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for mobile, lang in [(False, 'en'), (True, 'ru')]:
            page = browser.new_page(
                viewport={'width': 320 if mobile else 1280, 'height': 568 if mobile else 720},
                has_touch=mobile,
                is_mobile=mobile,
                service_workers='block',
            )
            check(page, f'http://127.0.0.1:{server.server_port}{PREFIX}', mobile, lang, places)
            page.close()
        browser.close()


if __name__ == '__main__':
    main()
