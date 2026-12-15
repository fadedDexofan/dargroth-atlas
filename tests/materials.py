"""Render the production shader on material samples with a controlled lamp."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from probes import script

PROBE = script('tests/map-probes.ts', 'materialTest')


if __name__ == '__main__':
    shader = (Path(__file__).resolve().parents[1] / 'web/src/dungeon.js').read_text()
    fragment = shader.split('const fragmentShader = `')[1].split('`;')[0]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        )
        report = browser.new_page().evaluate(PROBE, fragment)
        samples = report['stats']
        browser.close()
        print('Material, responds to unlit lamp, responds to lit lamp', samples)
        print('Shadow boundaries', report['cone'], report['range'], report['interior'])
        for key in ('cone', 'range'):
            inside, outside = report[key]
            assert max(abs(a - b) for a, b in zip(inside, outside, strict=True)) <= 1, report
        assert report['cone'][1][0] - report['interior'][0] > 10, 'Lost interior shadow'
        assert all(lit for _, _, lit in samples)
        assert not any(off for _, off, _ in samples), 'Moving an unlit lamp changes the material'
