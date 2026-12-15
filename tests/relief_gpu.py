"""Exercise real WebGL 2 draws, picking, cache invalidation and context loss on CI."""

import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer

COMPARE = script('tests/scene-probes.ts', 'compareRelief')

INSTRUMENT = script('tests/scene-probes.ts', 'instrumentGPU')

ZOOM_LIMITS = script('tests/scene-probes.ts', 'zoomLimits')


# The player can tap before the high-resolution frame arrives. Check the
# texel sampled by the real depth shader against the visible canvas bounds.
DRAG_PICK = script('tests/scene-probes.ts', 'dragPick')


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        p = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        source = (
            Path('web/src/relief.js')
            .read_text()
            .replace('createReliefGPU(lost)', 'createReliefGPU(lost,true)')
        )
        p.route('**/relief.js', lambda r: r.fulfill(content_type='text/javascript', body=source))
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.wait_for_selector('#steps button', state='attached')
        rows = p.evaluate(COMPARE)
        for row in rows:
            print(row, flush=True)
        assert len(rows) == 16
        assert sum(r['initialBytes'] for r in rows) > 0
        assert all(r['uploaded'] == 0 for r in rows)
        assert all(r['covered'] and r['boundary'] < r['covered'] * 0.01 for r in rows)
        assert all(r['error'] < 3 for r in rows)
        assert all(0 < r['submitted'] <= r['total'] for r in rows)
        assert sum(r['submitted'] for r in rows) < sum(r['total'] for r in rows)
        assert sum(r['samples'] for r in rows) > 100
        assert not any(r['wrong'] for r in rows)

        p.click('#directory')
        p.fill('#term', '205877')
        p.locator('#libRows article button').click()
        p.click('#openRelief')
        surface = p.locator('#terrain')
        expect(surface).to_have_attribute('data-renderer', 'webgl2')
        p.click('#settings3')
        p.check('#scenePanel [data-frame-stats]')
        p.click('#closeSettings3')
        expect(p.locator('.frameStats span')).to_have_text('WebGL 2')
        expect(p.locator('.frameStats small')).to_have_text('Rust/WASM')
        expect(p.locator('.frameStats')).to_have_attribute('data-state', 'paused', timeout=30000)
        p.evaluate(INSTRUMENT)
        p.click('#top3')
        for _ in range(5):
            p.click('#plus3')
        p.wait_for_timeout(500)
        ops = p.evaluate(script('tests/scene-probes.ts', 'readOps'))
        assert ops['drawArrays'] > 0 and ops['bufferData'] == ops['readPixels'] == 0, ops
        p.evaluate(script('tests/scene-probes.ts', 'sendPosition'))
        assert p.evaluate(script('tests/scene-probes.ts', 'readOps')) == ops
        for dx, dy in [(0, 100), (36, 0)]:
            box = surface.bounding_box()
            p.mouse.click(box['x'] + box['width'] / 2 + dx, box['y'] + box['height'] / 2 + dy)
            if dy:
                expect(p.locator('#read3')).not_to_contain_text('×5')
                expect(p.locator('#read3')).not_to_contain_text('Y -0.00')
            else:
                expect(p.locator('#read3')).to_contain_text('×5')
        assert p.evaluate(script('tests/scene-probes.ts', 'readOps'))['readPixels'] == 2
        surface.evaluate(DRAG_PICK)
        expect(p.locator('#read3')).to_contain_text('×5')
        surface.evaluate(ZOOM_LIMITS)
        p.evaluate(script('tests/scene-probes.ts', 'loseContext'))
        expect(surface).to_have_attribute('data-renderer', 'wasm')
        expect(p.locator('.frameStats span')).to_have_text('Rust · WASM')
        expect(p.locator('.frameStats small')).to_have_text('CPU')
        expect(p.locator('#reliefGround')).to_have_count(0)
        p.click('#iso3')
        expect(p.locator('#read3')).to_contain_text('×5')
        p.click('#reliefClose')
        expect(p.locator('#info details')).to_contain_text('205877')
        expect(p.locator('.surface .frameStats span')).to_have_text('Canvas 2D')
        assert not errors, errors
        browser.close()
        print('WebGL relief, Live overlay and context loss passed')


if __name__ == '__main__':
    main()
