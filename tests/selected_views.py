"""Probe matching IDs, keyboard focus and real touch switches as scenes load or after ready."""

import argparse
import os
import threading
from pathlib import Path

import smoke
from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def observe(route):
    response = route.fetch()
    body = response.text()
    assert body.count('d.showModal();') == 1
    probe = 'observeRelief' if route.request.url.endswith('/relief.js') else 'observeCamera'
    hook = script('tests/scene-probes.ts', probe) + '();'
    route.fulfill(response=response, body=body.replace('d.showModal();', hook + 'd.showModal();'))


def run(page, tier, item, lang, mobile, args):
    def activate(selector):
        if mobile:
            page.locator(selector).first.tap()
        else:
            page.locator(selector).first.press('Enter')

    def record(stage, focus):
        state = page.evaluate(
            script('tests/scene-probes.ts', 'selectionState'),
            stage,
        )
        assert state[:2] == [tier, item], (lang, mobile, stage, state, item)
        if not mobile:
            assert state[-1] == focus, (lang, stage, state, focus)
        if args.shots:
            page.screenshot(
                path=args.shots / f'{lang}-{page.viewport_size["width"]}-{tier + 1}-{stage}.png'
            )
        return state

    page.select_option('#tier', index=tier)
    activate('#directory')
    page.select_option('#kind', '7')
    page.fill('#term', str(item))
    activate('#libRows button')
    expect(page.locator('#info details')).to_contain_text(str(item))
    states = [record('search', 'H3')]
    activate('#openRelief')
    page.wait_for_selector('#relief[open]')
    page.wait_for_selector('#terrain[data-renderer]')
    states.append(record('relief', 'reliefClose'))
    activate('#explore3')
    page.wait_for_selector(
        '#explorer[open][data-state=' + ('loading' if args.pending else 'ready') + ']'
    )
    states.append(record('camera', 'exScene'))
    activate('#exPlan')
    page.wait_for_selector('#explorer[open]', state='detached')
    expect(page.locator('#info details')).to_contain_text(str(item))
    states.append(record('back', 'openRelief'))
    assert len({s[2] for s in states}) == 1, states
    print(lang, 'touch' if mobile else 'keyboard', states, flush=True)


def visit_from_bestiary(page, camera):
    """An unrelated checkbox must leave the selected creature and return path intact."""
    page.click('#journalBtn')
    page.locator('#libSections button').nth(2).click()
    page.locator('[data-creature="creature_niss"] .beastPlaces').click()
    page.select_option('#which', '1')
    result = page.locator('[data-entry="place:1:467035"]')
    result.click()
    back = page.locator('#info .itemReturn')
    expect(back).to_be_visible()
    if camera:
        page.click('#reliefBtn')
        page.click('#exOptions')
        page.click('#exTraps')
        page.click('#exHide')
        page.click('#exPlan')
    else:
        page.click('#openRelief')
        page.click('#settings3')
        page.click('#scenePanel .areaOptions summary')
        page.click('#scenePanel [data-area="water"]')
        page.click('#closeSettings3')
        page.click('#reliefClose')
    expect(page.locator('#info details')).to_contain_text('#467035')
    expect(back).to_be_visible()
    back.click()
    expect(result).to_be_focused()
    expect(page.locator('#which')).to_have_value('1')
    # Hiding the selected layer itself still ends this visit.
    result.click()
    page.click('#openRelief')
    page.click('#settings3')
    page.click('#scenePanel .sceneLayers summary')
    page.uncheck('#isoGroups [data-layer="22"]')
    page.click('#closeSettings3')
    page.click('#reliefClose')
    expect(page.locator('#info')).to_be_hidden()


def hidden_marker_target(page, lang):
    """Keep the requested landmark visible without restoring other markers."""
    name = 'Great hall' if lang == 'en' else smoke.RU['Great hall']
    page.click('#directory')
    page.select_option('#which', '0')
    page.fill('#term', name)
    page.locator('.placeMatch').filter(has_text=name).click()
    page.click('#reliefBtn')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=60000)
    expect(page.locator('#exName')).to_contain_text(name)
    page.click('#exOptions')
    page.uncheck('#exPins')
    page.click('#exHide')
    page.wait_for_function(script('tests/scene-probes.ts', 'onlySelectionRing'), arg=True, timeout=8000)
    expect(page.locator('#exPins')).not_to_be_checked()
    # The height cutoff still applies to a search destination.
    page.click('#exOptions')
    page.select_option('#exSlice', 'manual')
    page.press('#exHeight', 'Home')
    page.click('#exHide')
    page.wait_for_function(
        script('tests/scene-probes.ts', 'onlySelectionRing'), arg=False, timeout=8000
    )
    page.click('#exPlan')
    expect(page.locator('#mapPins')).not_to_be_checked()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('web', type=Path)
    parser.add_argument(
        '--input', choices=('keyboard', 'touch'), help='Run one input method in both languages'
    )
    parser.add_argument(
        '--pending', action='store_true', help='Pause dungeon module before initialization'
    )
    parser.add_argument('--shots', type=Path)
    parser.add_argument('--sample', action='store_true', help='One viewport and language per tier')
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    smoke.ROOT = args.web.resolve()
    errors = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for index, (lang, method) in enumerate(
            [('en', 'keyboard'), ('ru', 'touch'), ('ru', 'keyboard'), ('en', 'touch')]
        ):
            if args.input and args.input != method:
                continue
            mobile = method == 'touch'
            page = browser.new_page(
                viewport={'width': 390, 'height': 844} if mobile else {'width': 1280, 'height': 800},
                is_mobile=mobile,
                has_touch=mobile,
                service_workers='block',
            )
            page.set_default_timeout(60000)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('**/relief.js', observe)
            page.route('**/explore.js', observe)
            if args.pending:
                page.route(
                    '**/dungeon.js',
                    lambda route: route.fulfill(
                        content_type='text/javascript',
                        body='await ' + script('tests/scene-probes.ts', 'pendingDungeon') + '();',
                    ),
                )
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            # Loading is injected the same way on every tier. Cover each tier
            # once across input/locale pairs; keep the ready matrix exhaustive.
            sample_tier = args.sample or args.pending
            for tier, item in enumerate([337590, 453829, 328598, 360164]):
                if not sample_tier or tier == index:
                    run(page, tier, item, lang, mobile, args)
            if not args.sample or index == 0:
                visit_from_bestiary(page, args.pending)
                if not args.pending:
                    hidden_marker_target(page, lang)
            page.close()
            assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
