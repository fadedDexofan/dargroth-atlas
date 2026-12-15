"""Exercise actual zoom limits, scene coverage, picking and return to the room."""

import math
import os
import re
import threading
from pathlib import Path

import smoke
from orbit_distance import exposure, probe
from playwright.sync_api import sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def coords(page):
    return tuple(map(float, re.findall(r'[XZ] (-?[0-9.]+)', page.locator('#exCoords').inner_text())))


def cold_zoom(page, x, y, pending):
    for _ in range(4):
        page.mouse.wheel(0, 250)
        page.evaluate(script('tests/map-probes.ts', 'settledZoom'))
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    assert len(pending) == 1
    origin = coords(page)
    for _ in range(5):
        page.mouse.wheel(0, 250)
        page.evaluate(script('tests/map-probes.ts', 'settledZoom'))
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    assert coords(page) == origin, (origin, coords(page))
    page.mouse.down(button='right')
    page.mouse.move(x + 40, y)
    page.mouse.up(button='right')
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    moved = coords(page)
    assert 2 < math.dist(origin, moved) < 4, (origin, moved)
    pending[0].continue_()
    page.wait_for_selector('#explorer[data-state=ready]', timeout=90000)
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    assert moved == coords(page), (moved, coords(page))
    page.mouse.move(x, y)
    print('Delayed overview preserved the pan', origin, moved, flush=True)


def early_zoom(browser, port):
    """Opening Orbit before the terrain arrives must not lock in a floorless tier."""
    page = browser.new_page(viewport={'width': 640, 'height': 460}, service_workers='block')
    pending, requests = [], []
    page.route('**/src/explore.js', probe)
    page.route('**/terrain-1.bin', lambda route: pending.append(route))
    page.on('request', lambda req: requests.append(req.url) if 'overview-1.bin' in req.url else None)
    page.goto(f'http://127.0.0.1:{port}{PREFIX}?lang=en')
    page.locator('#steps button').first.wait_for(state='attached')
    with page.expect_request('**/terrain-1.bin'):
        page.click('#reliefBtn')
    page.click('#exOrbit')
    page.wait_for_function(script('tests/map-probes.ts', 'orbitReady'))
    page.mouse.move(320, 220)
    for _ in range(4):
        page.locator('#exScene').dispatch_event(
            'wheel', {'deltaY': 250, 'clientX': 320, 'clientY': 220}
        )
        page.evaluate(script('tests/map-probes.ts', 'settledZoom'))
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    assert page.evaluate(script('tests/map-probes.ts', 'orbitZoom')) >= 13, page.evaluate(
        script('tests/map-probes.ts', 'orbitPose')
    )
    assert not requests, 'Overview started before its terrain was available'
    with page.expect_request('**/overview-1.bin', timeout=90000):
        pending[0].continue_()
    page.wait_for_selector('#explorer[data-state=ready]', timeout=90000)
    assert len(requests) == 1
    page.close()
    print('Early Orbit includes the terrain', flush=True)


def flight_page(browser, port, width, height, tier=1):
    def expose(route):
        response = route.fetch()
        source = response.text()
        hook = 'ready = true;'
        assert source.count(hook) == 1
        expose_pose = script('tests/map-probes.ts', 'exposeFlight')
        route.fulfill(response=response, body=source.replace(hook, hook + expose_pose + '();'))

    page = browser.new_page(viewport={'width': width, 'height': height}, service_workers='block')
    page.set_default_timeout(90000)
    page.route('**/src/explore.js', expose)
    page.goto(f'http://127.0.0.1:{port}{PREFIX}?lang=en')
    page.locator('#steps button').first.wait_for(state='attached')
    if tier != 1:
        page.select_option('#tier', index=tier - 1)
    page.click('#reliefBtn')
    page.wait_for_selector('#explorer[data-state=ready]')
    page.click('#exOptions')
    page.uncheck('#exPins')
    page.click('#exHide')
    box = page.locator('#exScene').bounding_box()
    # Sample below the horizon, clear of controls and labels in every frame.
    lower = {**box, 'y': box['y'] + box['height'] * 0.5, 'height': box['height'] * 0.5}
    return page, lower


def high_flight(browser, port, output):
    """Cross the former pitch boundary at the reported camp view, facing east."""

    page, lower = flight_page(browser, port, 2008, 1247)
    levels = []
    for i, pitch in enumerate((-0.2, -0.249, -0.251, -0.255)):
        pose = [pitch, math.pi / 2 + i * 0.003]
        actual = page.evaluate(script('tests/map-probes.ts', 'setFlight'), pose)
        assert actual == [78.2, 30, 222.4, *pose], actual
        page.wait_for_selector('#explorer[data-state=ready]')
        page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
        assert 'X 78.2 Z 222.4 Y 31.5' in page.inner_text('#exCoords')
        if output:
            Path(output).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=Path(output) / f'fly-{i}.png')
        levels.append(exposure(page, page.screenshot(clip=lower))[2])
        print('High flight', pitch, levels[-1], flush=True)
    page.close()
    assert min(levels) > 38, levels
    assert abs(levels[1] - levels[2]) < 12, levels


def preview(browser, port, output, *, tier):
    """Check the temporary floor plan and either recover or exit via 2.5D."""
    page, lower = flight_page(browser, port, 780, 440, tier=tier)
    pending = []
    url = f'**/overview-{tier}.bin'
    page.route(url, lambda route: pending.append(route))
    page.click('#exOptions')
    page.select_option('#exSlice', 'off')
    page.click('#exHide')
    with page.expect_request(url):
        page.evaluate(script('tests/map-probes.ts', 'setFlight'), [-0.249, math.pi / 2])

    def visible(state, message):
        page.wait_for_selector(f'#explorer[data-state={state}]')
        page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
        status = page.locator('#exStatus.preview')
        if message:
            assert status.is_visible() and status.inner_text() == message
        else:
            assert not status.count() and page.locator('#exStatus').is_hidden()
        mean = exposure(page, page.screenshot(clip=lower))[2]
        if output:
            Path(output).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=Path(output) / f'overview-{tier}-{state}.png')
        print('High Fly', tier, state, mean, flush=True)
        assert mean > 38, (tier, state, mean)

    visible('loading', 'Floor plan · Loading 3D…')
    assert len(pending) == 1
    if tier == 1:
        pending[0].fulfill(status=404, body='unavailable')
        visible('missing', 'Showing the floor plan. Reopen 3D to retry.')
        page.click('#exExit')
        page.wait_for_selector('#relief[open]')
        assert page.locator('#explorer').is_hidden()
    else:
        probe = script('tests/map-probes.ts', 'flightState')
        shown = page.evaluate(probe, True)['hits']
        assert shown[-1] and shown[-1][1] > 0.5, shown
        pending[0].continue_()
        visible('ready', None)
        frame = page.evaluate(probe)
        print('Overview handoff', shown[-1], frame['delivered'][-1], frame['hits'][-1], flush=True)
        assert frame['delivered'] == shown, (shown, frame)
        assert frame['hits'] != shown, (shown, frame)
        orbit_targets(page, output)
    page.close()


def orbit_targets(page, output):
    """Tier IV, facing east. The centre ray leaves the map, but the floor is visible below."""

    def handoff(angle, *, height=30, free=True, capture=None):
        page.click('#exFly')
        page.evaluate(script('tests/map-probes.ts', 'setFlight'), [angle, math.pi / 2, height, free])
        state = page.evaluate(script('tests/map-probes.ts', 'flightState'))
        page.click('#exOrbit')
        page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
        assert page.get_attribute('#exOrbit', 'aria-pressed') == 'true'
        target = page.evaluate(script('tests/map-probes.ts', 'flightState'))['foot']
        if capture:
            page.wait_for_selector('#explorer[data-state=ready]')
            png = page.screenshot(clip=page.locator('#exScene').bounding_box())
            if output:
                (Path(output) / f'orbit-{capture}.png').write_bytes(png)
            mean = exposure(page, png)[2]
            print('Orbit', capture, target, mean, flush=True)
            assert mean > 38, (capture, target, mean)
        return state, target

    state, target = handoff(-0.249, free=False)
    assert state['focus'] and target == state['focus']
    # The first lower ray now reaches the exposed rock at X 161.34.
    # Pitch up to hit the same ledge with the second lower ray alone.
    for name, pitch, index in [
        ('off', -0.249, 1),
        ('auto', -0.249, 1),
        ('rock', -0.1, 1),
        ('lower', 0.078, 2),
    ]:
        if name == 'auto':
            page.click('#exOptions')
            page.select_option('#exSlice', 'auto')
            page.click('#exHide')
        state, target = handoff(pitch, capture=name)
        assert not any(state['hits'][:index]) and target == state['hits'][index], (name, state, target)
        if name in ('rock', 'lower'):
            x = 161.340275 if name == 'rock' else 161.441272
            assert math.dist(target, [x, -0.099615, 222.4]) < 0.003, (name, target)

    state, target = handoff(-0.5)
    assert target == state['hits'][0]
    state, target = handoff(1.28, capture='sky')
    assert not any(state['hits']) and math.dist(target, [106.18, 0.02, 228.22]) < 0.01
    state, target = handoff(1.28, height=1)
    assert not state['hits'][0] and target == state['foot']


def main():
    if root := os.getenv('DISTANT_ROOT'):
        smoke.ROOT = Path(root)
    output = os.getenv('DISTANT_CAPTURES')
    errors = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        high_flight(browser, server.server_port, output)
        for tier in (1, 4):
            preview(browser, server.server_port, output, tier=tier)
        early_zoom(browser, server.server_port)
        for tier in os.getenv('DISTANT_TIERS', '1'):
            page = browser.new_page(viewport={'width': 920, 'height': 620}, service_workers='block')
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text[:500]) if m.type == 'error' else None)
            page.route('**/src/explore.js', probe)
            pending = []
            if os.getenv('DISTANT_DELAY'):
                page.route(
                    '**/overview-*.bin',
                    lambda route, _request, requests=pending: requests.append(route),
                )
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
            page.locator('#steps button').first.wait_for(state='attached')
            page.select_option('#tier', index=int(tier) - 1)
            page.click('#reliefBtn')
            page.wait_for_selector('#explorer[data-state=ready]', timeout=150000)
            page.click('#exOrbit')
            page.wait_for_function(script('tests/map-probes.ts', 'orbitReady'))
            page.click('#exOptions')
            page.uncheck('#exPins')
            page.click('#exOptions')
            box = page.locator('#exScene').bounding_box()
            x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
            page.mouse.move(x, y)
            if os.getenv('DISTANT_DELAY'):
                cold_zoom(page, x, y, pending)
            for i in range(10):
                page.mouse.wheel(0, 250)
                page.evaluate(script('tests/map-probes.ts', 'settledZoom'))
                if i in (2, 4, 6, 9):
                    page.wait_for_selector('#explorer[data-state=ready]', timeout=60000)
                    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
                    png = page.screenshot()
                    zoom = page.evaluate(script('tests/map-probes.ts', 'orbitZoom'))
                    light = exposure(page, png)[2]
                    print(tier, i, zoom, light, errors, flush=True)
                    if output:
                        Path(output).mkdir(parents=True, exist_ok=True)
                        (Path(output) / f'{tier}-{i}.png').write_bytes(png)
                    assert light > 30, (tier, i, light)
            assert zoom > 150, zoom
            page.mouse.click(x, y)
            for _ in range(9):
                page.mouse.wheel(0, -250)
                page.evaluate(script('tests/map-probes.ts', 'settledZoom'))
            page.wait_for_selector('#explorer[data-state=ready]', timeout=60000)
            assert page.evaluate(script('tests/map-probes.ts', 'orbitZoom')) < 15
            for _ in range(11):
                page.mouse.wheel(0, 250)
                page.evaluate(script('tests/map-probes.ts', 'settledZoom'))

            before = coords(page)
            assert len(before) == 2 and page.evaluate(script('tests/map-probes.ts', 'orbitZoom')) > 150
            page.click('#exFly')
            page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
            assert page.evaluate(script('tests/map-probes.ts', 'orbitPose'))['mode'] == 'Fly'
            assert math.dist(before, coords(page)) <= 15
            page.click('#exOrbit')
            page.wait_for_function(script('tests/map-probes.ts', 'orbitReady'))
            assert page.evaluate(script('tests/map-probes.ts', 'orbitZoom')) < 15
            page.close()
        browser.close()
        assert not errors, errors


if __name__ == '__main__':
    main()
