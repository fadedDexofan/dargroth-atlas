"""Find named landmarks and route steps without revealing hidden destinations."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def check(page, url, language):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url + '?lang=' + language)
    page.wait_for_selector('header:not([inert])')

    def tr(text):
        return RU[text] if language == 'ru' else text

    opener = page.locator('#directory')
    term = page.locator('#term')
    matches = page.locator('#libRows .placeMatch')
    heading = page.locator('#libRows .placeResults h3')
    summary = page.locator('#libInfo')
    tier = page.locator('#which')
    kind = page.locator('#kind')
    expand = page.locator('#libRows .expandSearch')
    pins = page.locator('#libRows article[data-group]')
    brief = page.locator('#brief')

    def result(title, level, step=None):
        name = tr(title)
        detail = f'{tr("Step")} {step}' if step else tr('Place')
        subtitle = f'{tr("Tier ")}{level} · {detail}'
        expect(heading).to_have_text(tr('Places and route'))
        button = matches.filter(has=page.get_by_text(name, exact=True), has_text=subtitle)
        expect(button.locator('small')).to_have_text(subtitle)
        expect(button).to_have_accessible_name(' · '.join([tr('Show on map'), name, subtitle]))
        return button

    def landed():
        expect(page.locator('#library')).to_be_hidden()
        expect(page.locator('#info')).to_be_hidden()
        page.evaluate(script('tests/guide-probes.ts', 'settledFrame'))

    def step(title, level, number, x, z):
        landed()
        assert page.evaluate(
            script('tests/guide-probes.ts', 'destination'),
            [level - 1, number, f'{number} · {tr(title)}', x, z],
        ), (language, title, brief.text_content())
        marks = page.evaluate(script('tests/guide-probes.ts', 'routeLabels'))
        assert number in marks['labels'] and number not in marks['covered'], marks

    def place(title, x, z):
        term.fill(tr(title))
        expect(matches.locator('b')).to_have_text([tr(title)])
        button = result(title, 1)
        before = brief.text_content()
        # In English, Armory also matches one marker. Enter must count both sections.
        mixed = title == 'Armory' and language == 'en'
        expect(pins).to_have_count(1 if mixed else 0)
        expect(summary).to_have_text(tr('Found ') + ('2' if mixed else '1'))
        term.press('Enter')
        if mixed:
            expect(term).to_be_focused()
            button.press('Enter')
        landed()
        expect(brief).to_have_text(before)
        reason = page.evaluate(script('tests/place-probes.ts', 'placeTarget'), [0, x, z, tr(title)])
        assert not reason, (language, title, reason)

    opener.click()
    place('Great hall', 129, 107)

    # At this size the surrounding weapon and item badges occupy the nearby label slots.
    viewport = page.viewport_size
    page.set_viewport_size({'width': 320, 'height': 568})
    opener.click()
    place('Armory', 163, 206)
    page.set_viewport_size(viewport)

    # Shared names prefer the numbered objective. A broad search should not auto-open.
    opener.click()
    term.fill(tr('Wounded warrior'))
    expect(matches).to_have_count(1)
    result('Wounded warrior', 1, 3)
    term.fill(tr('Collider'))
    expect(matches).to_have_count(5)
    expect(summary).to_have_text(tr('Found ') + str(pins.count() + 5))
    term.press('Enter')
    expect(term).to_be_focused()
    more = page.locator('#libRows .expandPlaces')
    expect(more).to_have_text(tr('Show {count} more').format(count=2))
    more.click()
    expect(matches.nth(3)).to_be_focused()
    assert matches.nth(3).evaluate(script('tests/place-probes.ts', 'keepsPlaceFocus'))
    expect(more).to_have_count(0)
    expect(matches.nth(4)).to_be_visible()
    result('Collider · prison', 1, 9).press('Enter')
    step('Collider · prison', 1, 9, 224.78, 302.82)

    # A place leaves the current objective alone, including with hidden map layers.
    page.click('#show')
    page.uncheck('#names')
    page.uncheck('#mapPins')
    page.select_option('#heightFilter', index=2)
    page.click('#closeLayers')
    opener.click()
    place('Great hall', 129, 107)
    expect(page.locator('#names')).not_to_be_checked()
    expect(page.locator('#mapPins')).not_to_be_checked()
    page.click('#show')
    page.check('#mapPins')
    page.check('#veil')
    page.click('#closeLayers')
    opener.click()
    for title in ('Great hall', 'The Hall of Heroes', 'Crimson Swords camp'):
        term.fill(tr(title))
        expect(heading).to_have_count(0)
        expect(matches).to_have_count(0)
        expect(expand).to_have_count(0)
    page.click('#libClose')
    page.click('#show')
    page.uncheck('#veil')
    page.click('#closeLayers')

    # Moving a step must update both the result and the jump target.
    page.click('#showTracker')
    page.locator('#tabsLive button').nth(6).click()
    page.locator('[data-move="0-0"]').last.click()
    page.click('#closeTracker')
    opener.click()
    term.fill(tr('Crimson Swords camp'))
    result('Crimson Swords camp', 1, 2)
    term.press('Enter')
    step('Crimson Swords camp', 1, 2, 111.57, 236.95)

    opener.click()
    term.fill(tr('Workshop'))
    tier.select_option('')
    result('Workshop', 1)
    result('Workshop', 2)
    kind.select_option('1')
    expect(heading).to_have_count(0)
    kind.select_option('')
    tier.select_option('0')
    term.fill(tr('The Hall of Heroes'))
    expand.click()
    expect(term).to_have_value(tr('The Hall of Heroes'))
    expect(matches).to_have_count(1)
    result('The Hall of Heroes', 2, 2).click()
    step('The Hall of Heroes', 2, 2, 65.77, 149.69)

    # Both languages must fit a 320 px screen, including a multi-line title.
    page.set_viewport_size({'width': 320, 'height': 640})
    opener.click()
    tier.select_option('')
    title = 'Doors Beneath the Heart of Dargroth'
    term.fill(tr(title))
    button = result(title, 4, 12)
    assert button.evaluate(script('tests/place-probes.ts', 'placeAction')), (language, title)
    if language == 'ru':
        button.tap()
    else:
        button.press('Enter')
    step(title, 4, 12, 206.35, 46.88)
    assert not errors, errors
    print(language, 'landmarks, route numbering and cross-tier destinations passed', flush=True)


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        for language, mobile in [('ru', True), ('en', False)]:
            page = browser.new_page(
                viewport={'width': 320 if mobile else 1280, 'height': 720},
                has_touch=mobile,
                is_mobile=mobile,
                service_workers='block',
            )
            check(page, f'http://127.0.0.1:{server.server_port}{PREFIX}', language)
            page.close()
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
