"""3D input timing, nested dialogs and idle rendering on desktop."""

import os
import threading

from explorer import open_scene
from playwright.sync_api import sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def main():
    errors = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        page = browser.new_page(viewport={'width': 680, 'height': 420}, service_workers='block')
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        open_scene(page)
        # Keep the real scene, camera, controls and browser focus. Drive only
        # the clock and animation callbacks, avoiding host-dependent GPU latency.
        result = page.evaluate(script('tests/map-probes.ts', 'cameraTiming'))
        browser.close()
        server.shutdown()
    print(result, flush=True)
    assert not errors, errors
    # Here flight is set to 7 m/s. The display rounds positions to 0.1 m.
    assert 0.09 < result['first'] < 0.21, result
    assert 0.39 < result['held'] < 0.51, result
    assert 0.09 < result['tap'] < 0.21, result
    assert result['before'] == result['during'] == result['after'], result
    assert not result['loops'], result


if __name__ == '__main__':
    main()
