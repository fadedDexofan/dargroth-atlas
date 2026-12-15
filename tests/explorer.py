"""WebGL journeys via Chromium and SwiftShader. Run from the repository root."""

import os
import re
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def open_scene(page, opener='#reliefBtn'):
    page.locator('#steps button').first.wait_for(state='attached')
    page.click(opener)
    expect(page.locator('#exFly')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=35000)
    expect(page.locator('#exCoords')).to_contain_text('Y ')


def open_landmark(page):
    """IV contains both a named landmark and a numbered objective for the Beacon."""
    page.click('#directory')
    page.select_option('#which', '')
    page.fill('#term', 'BEACON')
    expect(page.locator('.placeMatch[data-entry="landmark:3:7"]')).to_contain_text('Awaken the Beacon')
    page.locator('.placeMatch[data-entry="landmark:3:Beacon"]').click()
    expect(page.locator('#info')).to_be_hidden()
    page.click('#openRelief')
    expect(page.locator('#object3')).to_have_text('Beacon')
    expect(page.locator('#read3')).to_contain_text('X 151.0 · Z 156.0')
    expect(page.locator('#locate3')).to_be_enabled()
    page.click('#settings3')
    page.uncheck('#points3')
    expect(page.locator('#object3')).to_have_text('Beacon')
    page.check('#points3')
    page.click('#closeSettings3')
    open_scene(page, '#explore3')
    expect(page.locator('#exName')).to_have_text('4 · Beacon')
    expect(page.locator('#exCard')).to_be_hidden()
    expect(page.locator('#exGoal span')).to_have_text('Blocked descent')
    page.click('#exOrbit')
    expect(page.locator('#exOrbit')).to_have_attribute('aria-pressed', 'true')
    # Orbit reports its centre in the next frame, after the pressed state changes.
    page.locator('#exCoords').evaluate(script('tests/map-probes.ts', 'readCoords'))
    expect(page.locator('#exCoords')).to_contain_text('X 151.0 Z 156.0')
    page.click('#exFly')


def check_motion(page, key):
    # The click schedules a camera change. Wait for its frame before measuring
    # the key press so a new heading or a snap to the floor cannot pass the test.
    origin = page.locator('#exCoords').evaluate(script('tests/map-probes.ts', 'readCoords'))
    assert origin.startswith('X ') and ' Y ' in origin, origin
    page.keyboard.down(key)
    try:
        expect(page.locator('#exCoords')).not_to_contain_text(origin)
        expect(page.locator('#exCoords')).to_contain_text('Y ')
    finally:
        page.keyboard.up(key)


def check_collider_floor(page):
    """Step 10 once opened on a floating label with no pickable room in 3D."""
    step = page.locator('#steps button').nth(9)
    expect(step).to_contain_text('Astral Collider')
    step.click()
    page.click('#openRelief')
    expect(page.locator('#object3')).to_have_text('Astral Collider')
    page.click('#goal3')
    expect(page.locator('#object3')).to_have_text('Astral Collider')
    page.click('#explore3')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=35000)
    page.click('#exOrbit')
    page.click('#exGoal')
    page.click('#exExit')
    expect(page.locator('#object3')).to_have_text('Astral Collider')
    page.click('#explore3')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=35000)
    page.click('#exOrbit')
    page.click('#exOptions')
    page.uncheck('#exPins')
    page.click('#exHide')
    coords = page.locator('#exCoords')
    expect(coords).to_contain_text('X 45.5 Z 20.5')
    scene = page.locator('#exScene')
    box = scene.bounding_box()
    # Click bare floor west of the capsule. An empty background cannot move Orbit.
    scene.click(position={'x': box['width'] / 2 - box['height'] / 4, 'y': box['height'] / 2})
    expect(coords).not_to_contain_text('X 45.5 Z 20.5')
    x, z, y = map(float, re.findall(r'[XZY] (-?[0-9.]+)', coords.inner_text()))
    assert 40 < x < 43 and 17 < z < 21 and abs(y) < 0.2, (x, z, y)
    print('Astral Collider floor picked', x, z, y, flush=True)


def check_box_height(page):
    """A close-up rotates around the jewelry box centre, 9 cm above its base."""
    page.click('#directory')
    page.fill('#term', '#306701')
    page.locator('#libRows button').first.click()
    expect(page.locator('#info')).to_contain_text('#306701')
    page.click('#openRelief')
    page.click('#explore3')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=35000)
    page.click('#exOrbit')
    coords = page.locator('#exCoords')
    expect(coords).to_contain_text('X 62.1 Z 39.2 Y 0.1')
    before = coords.inner_text()
    box = page.locator('#exScene').bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 180, y)
    page.mouse.up()
    expect(coords).not_to_have_text(before)
    expect(coords).to_contain_text('X 62.1 Z 39.2 Y 0.1')
    # A new floor pick must clear the model's height.
    page.mouse.click(x - 40, y + 110)
    expect(coords).to_contain_text('Y 0.0')
    print('Orbit preserves the jewelry box centre height', flush=True)


def check_camera_fallback(page, url):
    # The tier must remain identifiable even when the local room is missing.
    page.route('**/world/*.bin', lambda route: route.fulfill(status=404))
    page.goto(url + '?lang=ru')
    page.locator('#steps button').first.wait_for(state='attached')
    page.evaluate(script('tests/map-probes.ts', 'disablePointerLock'))
    page.click('#reliefBtn')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'missing', timeout=35000)
    page.click('#exOptions')
    expect(page.locator('#exLock')).to_be_hidden()
    page.click('#exHide')
    expect(page.locator('#exTip')).to_contain_text('WASD')
    expect(page.locator('#exTip')).not_to_contain_text('L')
    page.click('#exOrbit')
    page.set_viewport_size({'width': 320, 'height': 568})
    label = page.locator('#exName')
    expect(label).to_have_text('1 · ' + RU['Simplified geometry'])
    assert label.evaluate(script('tests/guide-probes.ts', 'fits'))


def main():
    errors = []
    with (
        ProjectServer(('127.0.0.1', 0), ProjectHandler) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-dev-shm-usage',
            ],
        )
        collider = browser.new_page(viewport={'width': 900, 'height': 560}, service_workers='block')
        collider.on('pageerror', lambda e: errors.append(str(e)))
        collider.goto(url + '?lang=en')
        check_collider_floor(collider)
        collider.click('#exPlan')
        check_box_height(collider)
        check_camera_fallback(collider, url)
        collider.close()
        page = browser.new_page(viewport={'width': 900, 'height': 560})
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on(
            'console',
            lambda msg: errors.append(msg.text) if 'Shader Error' in msg.text else None,
        )
        page.set_default_timeout(14000)
        page.goto(url + '?lang=en')
        page.evaluate(script('tests/map-probes.ts', 'workerReady'))
        for tier in range(4):
            page.select_option('#tier', index=tier)
            if tier == 3:
                open_landmark(page)
            else:
                open_scene(page)
            expect(page.locator('#exWalk')).to_have_text('Walk')
            expect(page.locator('#exOrbit')).to_have_text('Orbit')
            if tier == 0:
                page.click('#exOptions')
                page.click('#exSpeed')
                expect(page.locator('#exSpeed strong')).to_have_text('3×')
                page.click('#exHide')
                expect(page.locator('#exTip')).to_contain_text('L to capture mouse')
                page.keyboard.press('l')
                # Chromium can set pointerLockElement before the app receives
                # pointerlockchange. Wait for the crosshair before turning.
                page.wait_for_function(script('tests/map-probes.ts', 'locked'))
                expect(page.locator('#exTip')).to_have_text('Esc to release the mouse')
                # A real headless mouse move can report zero movement. Dispatch
                # the delta on the locked canvas and verify the event as delivered.
                heading, delta = page.eval_on_selector(
                    '#exScene',
                    script('tests/map-probes.ts', 'moveLocked'),
                )
                assert delta == 600, delta
                expect(page.locator('#exCoords')).not_to_have_text(heading)
                page.keyboard.press('l')
                page.wait_for_function(script('tests/map-probes.ts', 'unlocked'))
                expect(page.locator('#exTip')).to_contain_text('L to capture mouse')
                page.click('#exGoal')
            check_motion(page, 'w')
            if tier == 3:
                expect(page.locator('#exName')).to_have_text('4 · Great Librarium')
            page.click('#exOrbit')
            page.eval_on_selector(
                '#exScene',
                script('tests/map-probes.ts', 'zoomOut'),
            )
            expect(page.locator('#exOrbit')).to_have_attribute('aria-pressed', 'true')
            expect(page.locator('#exFit')).to_have_count(0)
            expect(page.locator('#exLamp')).to_be_enabled()
            if tier == 0:
                page.click('#exOptions')
                page.uncheck('#exPins')
                page.click('#exHide')
                page.click('#exScene')
                expect(page.locator('#exCard')).not_to_be_visible()
                page.click('#exOptions')
                page.check('#exPins')
                page.click('#exHide')
            page.click('#exGoal')
            expect(page.locator('#exLamp')).to_be_enabled()
            page.click('#exWalk')
            check_motion(page, 'w')
            page.click('#exFly')
            check_motion(page, 'e')
            page.click('#exOrbit')
            page.click('#exGoal')
            expect(page.locator('#exOrbit')).to_have_attribute('aria-pressed', 'true')
            page.click('#exOptions')
            mode = page.locator('#exSlice')
            height = page.locator('#exHeight')
            level = page.locator('#exLevel')
            expect(mode).to_have_value('auto')
            expect(height).to_be_hidden()
            expect(level).to_have_text(re.compile(r'-?\d+\.\d{2} m'))
            automatic = level.text_content()
            mode.select_option('manual')
            expect(height).to_be_visible()
            expect(level).to_have_text(automatic)
            start = float(height.input_value())
            assert abs(float(automatic.split()[0]) - start) <= 0.03
            height.press('ArrowRight')
            adjusted = f'{start + 0.05:.2f} m'
            expect(level).to_have_text(adjusted)
            mode.select_option('off')
            expect(height).to_be_hidden()
            expect(height).to_be_disabled()
            expect(level).to_have_text('')
            mode.select_option('manual')
            expect(level).to_have_text(adjusted)
            mode.select_option('auto')
            expect(level).to_have_text(automatic)
            page.click('#exHide')
            page.click('#exLamp')
            page.click('#exWalk')
            page.click('#exExit')
            expect(page.locator('#relief')).to_be_visible()
            page.click('#reliefClose')
            print('walk, fly, orbit, height, return', tier + 1, flush=True)
        page.select_option('#tier', index=0)
        page.click('#directory')
        page.select_option('#which', '')
        page.fill('#term', '181008')
        page.locator('#libRows button').first.click()
        open_scene(page)
        page.click('#exOrbit')
        page.click('#exOptions')
        page.check('#exPins')
        page.click('#exHide')
        # Projected marker for a known container must reopen its original card.
        badge = page.wait_for_function(script('tests/map-probes.ts', 'labelCenter')).json_value()
        box = page.locator('#exScene').bounding_box()
        assert 0 < badge < box['height'] / 2
        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + badge)
        expect(page.locator('#exCard b')).to_have_text('Chest')
        expect(page.locator('#exMeta')).to_contain_text('Chests and crates')
        expect(page.locator('#exMeta')).not_to_contain_text('Y 0.0')
        page.click('#exDismiss')
        page.click('#exOptions')
        page.uncheck('#exPins')
        page.click('#exHide')
        expect(page.locator('#exCard')).to_be_hidden()
        # Selecting the mesh itself must work independently of overlay labels.
        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        expect(page.locator('#exCard')).to_be_visible()
        print('card', page.inner_text('#exCard'), flush=True)
        page.click('#exLocate')
        expect(page.locator('#info details')).to_contain_text('#181008')
        expect(page.locator('#mapPins')).not_to_be_checked()
        expect(page.locator('#info')).to_be_visible()
        print('container round-trip', flush=True)
        page.click('#close')
        # Revisit a previously loaded mesh with no HTTP origin.
        server.offline = True
        page.reload()
        open_scene(page)
        origin = page.inner_text('#exCoords')
        mini = page.locator('#exMini canvas').bounding_box()
        page.mouse.click(mini['x'] + mini['width'] * 0.76, mini['y'] + mini['height'] * 0.5)
        expect(page.locator('#exCoords')).not_to_have_text(origin)
        expect(page.locator('#explorer')).to_be_visible()
        page.click('#exPlan')
        expect(page.locator('#relief')).not_to_be_visible()
        server.offline = False
        print('cached walk and mini-map', flush=True)
        page.close()
        mobile = browser.new_page(
            viewport={'width': 375, 'height': 667}, has_touch=True, is_mobile=True
        )
        mobile.on('pageerror', lambda e: errors.append(str(e)))
        mobile.goto(url + '?lang=ru')
        open_scene(mobile)
        expect(mobile.locator('#exPad')).to_be_visible()
        expect(mobile.locator('#exWalk')).to_have_text(RU['Walk'])
        for width, height in [
            (320, 568),
            (375, 667),
            (430, 932),
            (844, 390),
            (768, 1024),
            (1366, 768),
            (1920, 1080),
        ]:
            mobile.set_viewport_size({'width': width, 'height': height})
            assert mobile.evaluate(script('tests/map-probes.ts', 'cameraButtons')), width
        mobile.set_viewport_size({'width': 375, 'height': 667})
        m = mobile.locator('#exMini canvas').bounding_box()
        before = mobile.inner_text('#exCoords')
        mobile.touchscreen.tap(m['x'] + m['width'] * 0.7, m['y'] + m['height'] * 0.5)
        expect(mobile.locator('#exCoords')).not_to_have_text(before)
        mobile.tap('#exFly')
        expect(mobile.locator('#exUp')).to_be_visible()
        coord = mobile.inner_text('#exCoords')
        rect = mobile.locator('#exPad').bounding_box()
        cdp = mobile.context.new_cdp_session(mobile)
        touch = {'x': rect['x'] + rect['width'] / 2, 'y': rect['y'] + 10}
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [touch]})
        expect(mobile.locator('#exCoords')).not_to_have_text(coord)
        # Keep moving with one thumb while turning with the other.
        heading = mobile.inner_text('#exCoords').split(' X')[0]
        for action, x in [('touchStart', 170), ('touchMove', 335)]:
            cdp.send(
                'Input.dispatchTouchEvent',
                {
                    'type': action,
                    'touchPoints': [{**touch, 'id': 0}, {'x': x, 'y': 245, 'id': 1}],
                },
            )
        mobile.wait_for_function(
            script('tests/map-probes.ts', 'headingChanged'),
            arg=heading,
            timeout=5000,
        )
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        mobile.tap('#exExit')
        mobile.tap('#reliefClose')
        print('touch controls and widths', flush=True)
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
