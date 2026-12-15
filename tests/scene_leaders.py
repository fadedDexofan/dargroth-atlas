"""A simulated Live hero reaches the route target. Its leader must stay behind the step."""

import os
import threading
from pathlib import Path

from explorer import open_scene
from playwright.sync_api import sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


# Set the hero at the route label's anchor using the projection heights in explore.ts.
def coincide(route):
    response = route.fetch()
    source = response.text()
    hook = 'const live = hero(),'
    assert source.count(hook) == 1
    route.fulfill(
        response=response,
        body=source.replace(
            hook,
            'const live=' + script('tests/scene-probes.ts', 'heroAtGoal') + '(goal),',
        ),
    )


def main():
    errors = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for lang, w, h in [('en', 960, 600), ('ru', 390, 710)]:
            page = browser.new_page(
                viewport=dict(width=w, height=h),
                is_mobile=w < 500,
                has_touch=w < 500,
                service_workers='block',
            )
            page.route('**/explore.js', coincide)
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.evaluate(script('tests/scene-probes.ts', 'traceLabels'))
            open_scene(page)
            page.click('#exOrbit')
            page.wait_for_function(script('tests/scene-probes.ts', 'hasPair'))
            if out := os.getenv('SCENE_SHOTS'):
                Path(out).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=Path(out) / f'{lang}.png')
            if page.evaluate(script('tests/scene-probes.ts', 'hasCrossing')):
                errors.append(lang)
            page.close()
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
