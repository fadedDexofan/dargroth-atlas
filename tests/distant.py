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
