"""Check the actual streamed floor and camera pick at the repaired passages."""

import argparse
import math
import os
import threading
from pathlib import Path

import smoke
from distant import flight_page
from orbit_distance import exposure
from playwright.sync_api import sync_playwright
from probes import script
from smoke import ProjectHandler, ProjectServer

# X and Z where the sight line is 3 m below the eye, then eye height and
# expected surface height. Keep the Fly pose independent of the floor.
FLOORS = {
    1: [
        ('camp', 111.57, 236.95, 3, 0.017219),
        ('trail', 109.36, 243.6, 3, -0.035),
        ('bell-rim', 129.8, 234, 3, 0),
        ('bell', 129.5, 242.5, 3, 1.892633),
        ('secret', 162.375, 251.375, 3.683, 0.658877),
        ('cave', 63.875, 202.875, 2.773, -0.243329),
        ('eggs', 63.9, 209.1, 2.822, -0.249504),
    ],
    2: [('lair', 126.875, 82.375, 2.975, -0.032485)],
    3: [
        ('spider', 187.125, 89.375, 2.289, -0.450551),
        ('chest', 116.125, 130.625, 2.366, -0.564341),
    ],
    4: [
        ('south', 143.125, 311.625, 2.7, -0.299823),
        ('north', 143.375, 302.875, 2.7, -0.299823),
        ('rope', 147.1018, 348.8363, 2.972, 0),
    ],
}

# Inspect the same world points at different canvas sizes. Check the diary's
# surroundings and both sides of the shaft, then the exposed props and ground.
DETAILS = {
    # Keep the sword and parquet clear of terrain around the diary.
    'camp': [(110.044752, 0.114424, 235.390713), (112.186739, 0, 236.915438)],
    'trail': [(110.314657, -0.035, 242.608694), (111.866918, -0.085, 243.872347)],
    'bell-rim': [(132.527346, -5.606605, 229.869835)],
    'bell': [
        (127.782403, -5.460002, 242.015338),
        (131.235002, -5.439572, 242.017022),
        (129.516583, -10.174744, 244.288789),
    ],
    'secret': [(162.378979, 0.656801, 250.060719)],
    'cave': [(62.630412, -0.181895, 202.477557)],
    'eggs': [(63.078154, -0.249504, 210.164096), (64.299118, -0.249504, 210.401989)],
    'lair': [(125.369232, 0.072351, 80.741089)],
    'spider': [
        (185.92458, -0.572878, 88.143635),
        (184.539854, -0.547151, 89.642539),
        (189.018317, -0.307896, 90.256907),
        (189.328127, -0.211328, 90.522508),
    ],
    # Two overhangs, the chest (#253529), the cabinet, then gaps along the walls.
    'chest': [
        (115.986742, -0.297498, 129.017581),
        (116.67176, -0.400033, 131.644779),
        (115.61144, 0.302869, 130.06338),
        (117.07073, -0.270404, 131.6645),
        (114.52831, -0.117339, 131.682509),
        (115.707899, -0.272373, 129.108065),
        (114.858377, -0.152647, 130.370101),
    ],
    'south': [(143.128661, -0.187751, 311.893536), (143.702709, -0.299823, 312.196602)],
    'north': [(143.985949, -0.250364, 302.539942), (144.209826, -0.299823, 302.655176)],
}


def cameras(tier, shots):
    for name, x, z, eye, y in shots:
        # The Fly camera stores a position 1.53 m below eye level.
        pitch = -1.5
        camera_z = z - 3 / math.tan(pitch)
        target = (x, y, camera_z + (eye - y) / math.tan(pitch))
        yield name, target, [pitch, 0, eye - 1.53, True, x, camera_z]
    if tier == 3:
        # Below the detail threshold the same line of sight hits the cabinet.
        # When the small model disappears, the terrain below must remain visible.
        slope = -math.atan2(1, 0.65)
        yield 'cabinet', (117.03, -0.296, 131.4769), [slope, math.pi, 11.97, True, 117.03, 122.5095]
        yield 'ledge', (117.03, -0.330796, 131.499517), [slope, math.pi, 17.97, True, 117.03, 118.6095]
        yield (
            'overview',
            (117.03, -0.342658, 131.392658),
            [-math.pi / 4, math.pi, 23.47, True, 117.03, 106.05],
        )


def capture(page, pose, name):
    actual = page.evaluate(script('tests/map-probes.ts', 'setFlight'), pose)
    pitch, yaw, height, _, x, z = pose
    assert actual == [x, height, z, pitch, yaw], actual
    page.wait_for_selector('#explorer[data-state=ready]')
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    assert not page.locator('#exStatus').is_visible()
    hit = page.evaluate(script('tests/map-probes.ts', 'flightState'))['hits'][0]
    view = page.locator('#exScene').bounding_box()
    png = page.screenshot(clip=view)
    if name == 'bell':
        # The middle looks down the open shaft. Check both stone rims separately.
        half = view['width'] / 2
        light = [
            exposure(page, page.screenshot(clip={**view, 'x': view['x'] + dx, 'width': half}))
            for dx in (0, half)
        ]
    else:
        light = [exposure(page, png)]
    return hit, light, png


def check_details(page, name):
    targets = DETAILS[name]
    hits = page.evaluate(script('tests/map-probes.ts', 'inspectFlight'), targets)
    for point, hit in zip(targets, hits, strict=True):
        assert hit and math.dist(hit['point'], point) < 0.003, (point, hit)
    if name == 'chest':
        assert hits[2]['id'] == 253529, hits[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    smoke.ROOT = args.web.resolve()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    errors = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for tier, shots in FLOORS.items():
            page, _ = flight_page(browser, server.server_port, 960, 640, tier)
            page.on('pageerror', lambda error: errors.append(str(error)))
            for name, target, pose in cameras(tier, shots):
                hit, samples, png = capture(page, pose, name)
                if name in DETAILS:
                    try:
                        check_details(page, name)
                    except AssertionError as error:
                        errors.append((tier, name, 'details', str(error)))
                print(tier, name, hit, samples, flush=True)
                if args.output:
                    (args.output / f'{tier}-{name}.png').write_bytes(png)
                if not hit or math.dist(hit, target) > 0.003:
                    errors.append((tier, name, hit))
                for bright, white, mean in samples:
                    if bright >= 0.1 or white >= 0.005 or mean < 38:
                        errors.append((tier, name, 'exposure', (bright, white, mean)))
            page.close()
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
