"""Exercise direct and contextual map journeys at touch and desktop widths."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_bar(page, parent, active, canvas):
    root = page.locator(parent)
    expect(root.locator('.viewSwitch button')).to_have_text(['2D', '2.5D', '3D'])
    expect(root.locator('.viewSwitch [aria-current="page"]')).to_have_text(active)
    for width, height in [
        (320, 568),
        (375, 667),
        (393, 656),
        (430, 932),
        (460, 320),
        (480, 320),
        (680, 360),
        (844, 390),
        (900, 560),
        (1280, 800),
    ]:
        page.set_viewport_size({'width': width, 'height': height})
        failures = root.evaluate(
            script('tests/scene-probes.ts', 'checkBar'),
            canvas,
        )
        assert not failures, (parent, width, height, failures)
    page.set_viewport_size({'width': 393, 'height': 656})


def check_settings(page, opener, panel, dismiss):
    button = page.locator(opener)
    close = page.locator(dismiss)
    settings = page.locator(panel)
    stats = settings.locator('[data-frame-stats]')
    button.press('Enter')
    expect(close).to_be_focused()
    expect(button).to_have_attribute('aria-controls', panel[1:])
    expect(button).to_have_attribute('aria-expanded', 'true')
    page.keyboard.press('Tab')
    expect(stats).to_be_focused()
    if panel == '#exTools':
        speed = settings.locator('#exSpeed')
        speed.press('Enter')
        expect(speed).to_be_focused()
        expect(speed.locator('strong')).to_have_text('3×')
    # Expanded layers overflow even on a desktop. The header must stay reachable.
    settings.locator('.sceneLayers > summary').click()
    last = settings.locator('.sceneLayers input').last
    last.focus()
    expect(last).to_be_in_viewport()
    expect(close).to_be_in_viewport(ratio=1)
    page.keyboard.press('Escape')
    expect(button).to_be_focused()
    expect(button).to_have_attribute('aria-expanded', 'false')
    page.keyboard.press('Enter')
    expect(close).to_be_focused()
    expect(stats).to_be_in_viewport(ratio=1)
    page.keyboard.press('Enter')
    expect(settings).to_be_hidden()
    expect(button).to_be_focused()


def check_route_focus(page):
    # Camera centring compensates for elevation even when the route is hidden.
    # Reopening relief must not apply that offset twice.
    page.tap('#guide')
    step = page.locator('#steps button').nth(9)
    title = page.locator('#steps input').nth(9).get_attribute('aria-label')
    assert title
    step.tap()
    for enabled in (False, True):
        page.tap('#show')
        page.locator('#number').set_checked(enabled)
        page.tap('#closeLayers')
        page.tap('#openRelief')
        expect(page.locator('#relief')).to_be_visible()
        name = page.locator('#object3')
        if enabled:
            expect(name).to_have_text(title)
        else:
            expect(name).not_to_have_text(title)
        page.tap('#reliefClose')


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for lang in ('ru', 'en'):
            page = browser.new_page(
                viewport={'width': 393, 'height': 656},
                is_mobile=True,
                has_touch=True,
                service_workers='block',
            )
            page.set_default_timeout(60000)
            errors = []
            page.on('pageerror', lambda e, errors=errors: errors.append(str(e)))
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            check_bar(page, 'main', '2D', '#map')
            check_route_focus(page)
            page.click('#directory')
            page.fill('#term', '181506')
            page.locator('#libRows button').first.click()
            page.click('#openRelief')
            expect(page.locator('#relief')).to_be_visible()
            expect(page.locator('#pair3')).to_have_value('')
            check_bar(page, '#relief', '2.5D', '#terrain')
            check_settings(page, '#settings3', '#scenePanel', '#closeSettings3')
            page.click('#explore3')
            expect(page.locator('#explorer')).to_be_visible()
            # A queued close event from the previous dialog must not tear down the next view.
            page.evaluate(script('tests/scene-probes.ts', 'reopenCamera'))
            page.click('#explore3')
            check_bar(page, '#explorer', '3D', '#exScene')
            check_settings(page, '#exOptions', '#exTools', '#exHide')
            expect(page.locator('#exFit')).to_have_count(0)
            page.click('#exPlan')
            expect(page.locator('#info details')).to_contain_text('181506')
            page.click('#reliefBtn')
            expect(page.locator('#explorer')).to_be_visible()
            page.click('#exExit')
            expect(page.locator('#relief')).to_be_visible()
            page.click('#reliefClose')
            expect(page.locator('#info details')).to_contain_text('181506')
            page.click('.comparePair')
            expect(page.locator('#pair3')).to_have_value('0')
            page.click('#target3')
            page.click('#reliefClose')
            expect(page.locator('#info details')).to_contain_text('182403')
            assert not errors, errors
            page.close()
            print(lang, 'mode switch and position checks passed', flush=True)
        browser.close()


if __name__ == '__main__':
    main()
