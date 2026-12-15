"""Check focus when opening and closing the map panels from their launchers."""

import base64
import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_panel(page, opener, close, following):
    button = page.locator(opener)
    dismiss = page.locator(close)
    for key in ('Escape', 'Enter'):
        button.press('Enter')
        expect(dismiss).to_be_focused()
        page.keyboard.press('Tab')
        expect(page.locator(following)).to_be_focused()
        if key == 'Enter':
            page.keyboard.press('Shift+Tab')
            expect(dismiss).to_be_focused()
        page.keyboard.press(key)
        expect(dismiss).to_be_hidden()
        expect(button).to_be_focused()


def check_panel_corners(page, selector):
    panel = page.locator(selector)
    # Use an opaque track to simulate a classic system scrollbar in headless Chromium.
    style = page.add_style_tag(content=f'{selector} {{ scrollbar-color: #f0f #f0f }}')
    try:
        image = base64.b64encode(panel.screenshot()).decode()
        track = panel.evaluate(script('tests/session-probes.ts', 'panelTrack'), image)
        assert track['top'] < track['height'], ('No visible scrollbar', selector, track)
        assert track['radius'] >= 8, (selector, track)
        assert min(track['top'], track['bottom']) >= 5 and track['right'] >= 3, (selector, track)
    finally:
        style.evaluate(script('tests/guide-probes.ts', 'removeElement'))


def check_layer_scroll(page):
    button = page.locator('#show')
    button.press('Enter')
    # Shift+Tab into a scrolled list must not land behind its sticky header.
    visible = script('tests/guide-probes.ts', 'helpTopic')
    page.locator('#groups [data-layer="7"]').focus()
    for _ in range(16):
        page.keyboard.press('Shift+Tab')
        assert page.locator('aside :focus').evaluate(visible), 'Layer hidden by heading'
    page.locator('#groups input').last.focus()
    page.keyboard.press('Escape')
    button.press('Enter')
    # A sticky heading can hide the first control after a previous scroll.
    stats = page.locator('aside [data-frame-stats]')
    assert stats.evaluate(visible), 'Hidden first layer setting'
    expect(button).to_have_attribute('aria-controls', 'mapLayers')
    expect(button).to_have_attribute('aria-expanded', 'true')
    page.keyboard.press('Escape')
    expect(button).to_have_attribute('aria-expanded', 'false')


def check_toolbar_focus(page):
    controls = page.locator('body > header :is(button, select):enabled:visible').all()
    controls[0].focus()
    for key, sequence in (('Tab', controls[1:]), ('Shift+Tab', controls[-2::-1])):
        for control in sequence:
            page.keyboard.press(key)
            expect(control).to_be_focused()
            expect(control).to_be_in_viewport(ratio=1)


def check_navigation(page, width):
    for selector in ('#runName', '#term'):
        ratio = page.locator(selector).evaluate(
            script('tests/guide-probes.ts', 'contrast'), '::placeholder'
        )
        assert ratio >= 4.5, (selector, ratio)
    layout = script('tests/map-probes.ts', 'mapNavigation')
    header = page.locator('body > header')
    for large in (False, True):
        if large:
            style = page.add_style_tag(
                content='header button, header select {font-size:20px!important}'
            )
        for w, h in ((320, 568), (390, 844), (480, 320), (1024, 768)):
            page.set_viewport_size({'width': w, 'height': h})
            issues = header.evaluate(layout)
            assert not issues, (w, large, issues)
            if large and w in (320, 480):
                check_toolbar_focus(page)
            for control in ('#language', '#sendPlan'):
                button = page.locator(control)
                if large:
                    button.focus()
                expect(button).to_be_in_viewport(ratio=1)
        if large:
            style.evaluate(script('tests/guide-probes.ts', 'removeElement'))
    page.set_viewport_size({'width': width, 'height': 760})


def check_marker_mode(page):
    marker = page.locator('#marker')
    marker.press('Enter')
    contrast = marker.evaluate(script('tests/guide-probes.ts', 'contrast'))
    assert contrast >= 4.5, ('Active marker button', contrast)
    expect(marker).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('Escape')
    expect(marker).to_have_attribute('aria-pressed', 'false')
    marker.click()
    page.once('dialog', lambda prompt: prompt.dismiss())
    page.locator('#map').click(position={'x': 20, 'y': 60})
    expect(marker).to_have_attribute('aria-pressed', 'false')
    expect(page.locator('#hint')).to_be_hidden()


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            ignore_default_args=['--hide-scrollbars'],
            args=[
                '--disable-accelerated-2d-canvas',
                '--disable-features=OverlayScrollbar,FluentOverlayScrollbar',
            ],
        )
        for lang, width in [('ru', 390), ('en', 1220)]:
            page = browser.new_page(viewport={'width': width, 'height': 760}, service_workers='block')
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('header:not([inert])')
            check_navigation(page, width)
            check_marker_mode(page)
            check_layer_scroll(page)
            check_panel(page, '#show', '#closeLayers', 'aside [data-frame-stats]')
            page.locator('#show').press('Enter')
            page.keyboard.press('Shift+Tab')
            expect(page.locator('#language' if width < 850 else '#tier')).to_be_focused()
            page.keyboard.press('Escape')
            page.keyboard.press('Tab')
            expect(page.locator('#marker')).to_be_focused()
            if width < 850:
                for opener in ('#guide', '#brief'):
                    check_panel(page, opener, '#closeRoute', '#locate')
                page.locator('#guide').press('Enter')
                page.locator('#steps button').last.press('Tab')
                expect(page.locator('main :focus')).to_have_count(0)
                page.keyboard.press('Escape')
                page.click('#brief')
                second = page.locator('#steps button').nth(1).inner_text().removeprefix('2').strip()
                page.click('#next')
                expect(page.locator('#closeRoute')).to_be_hidden()
                expect(page.locator('#brief')).to_have_text('2 · ' + second)
            else:
                page.click('#show')
                check_panel_corners(page, '#mapLayers')
                page.click('#closeLayers')
                expect(page.locator('#closeRoute')).to_be_visible()
            page.close()
        browser.close()
        print('Layers and mobile Route focus passed')


if __name__ == '__main__':
    main()
