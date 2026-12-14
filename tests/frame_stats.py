"""Check touch controls, persistence and actual paints without an idle animation loop."""

import os
import re
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            # Use software Canvas 2D as in the motion test. WebGL still uses SwiftShader.
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-accelerated-2d-canvas',
            ],
        )
        p = browser.new_page(
            viewport={'width': 390, 'height': 844},
            is_mobile=True,
            has_touch=True,
            service_workers='block',
        )
        p.set_default_timeout(90000)
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=ru')
        p.wait_for_selector('#steps button', state='attached')
        badge = p.locator('.frameStats')
        expect(badge).to_have_count(0)
        p.tap('#show')
        label = RU['Show FPS and renderer']
        p.get_by_label(label, exact=True).filter(visible=True).check()
        p.tap('#closeLayers')
        expect(badge).to_contain_text('Canvas 2D')
        p.reload()
        expect(p.locator('.surface .frameStats')).to_be_visible()
        assert p.locator('[data-frame-stats]:checked').count() == 3
        # Keep painting until the assertion observes a report. A fixed one-second
        # burst can end on the first frame of a cold software-rendered map.
        p.evaluate("""async () => {
          const {draw}=await import('./src/map.js');
          const move=()=>{
            draw();
            window.nextPaint=requestAnimationFrame(move);
          };
          move();
        }""")
        fps = badge.locator('strong')
        expect(fps).to_have_text(re.compile(r'[1-9]\d* FPS'))
        p.evaluate('cancelAnimationFrame(window.nextPaint)')
        print('Map', badge.inner_text(), flush=True)
        expect(fps).to_have_text('— FPS', timeout=3500)
        p.tap('#openRelief')
        expect(p.locator('#sceneFrame .frameStats')).to_be_visible()
        expect(badge.locator('span')).to_have_text(re.compile(r'Rust · WASM|WebGL 2'))
        p.tap('#settings3')
        p.uncheck('#scenePanel [data-frame-stats]')
        expect(badge).to_have_count(0)
        p.check('#scenePanel [data-frame-stats]')
        p.tap('#closeSettings3')
        p.tap('#explore3')
        expect(p.locator('.exView .frameStats span')).to_have_text('WebGL 2', timeout=60000)
        for width, height in [(320, 568), (844, 390), (390, 844)]:
            p.set_viewport_size({'width': width, 'height': height})
            assert badge.evaluate("""el=>{
              const b=el.getBoundingClientRect(), c=el.parentElement.getBoundingClientRect();
              return b.top>=c.top && b.left>=c.left && b.right<=c.right && b.bottom<c.bottom &&
                getComputedStyle(el).pointerEvents==='none'
            }""")
        p.tap('#exOptions')
        p.uncheck('#exTools [data-frame-stats]')
        expect(badge).to_have_count(0)
        assert p.locator('[data-frame-stats]:checked').count() == 0
        p.reload()
        p.wait_for_selector('#steps button', state='attached')
        expect(badge).to_have_count(0)
        assert not errors, errors
        browser.close()
        print('Touch controls, renderer labels, idle and reload passed')


if __name__ == '__main__':
    main()
