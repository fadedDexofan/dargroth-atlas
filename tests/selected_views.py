"""Probe matching IDs, keyboard focus and real touch switches as scenes load or after ready."""

import argparse
import os
import threading
from pathlib import Path

import smoke
from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def observe(route):
    response = route.fetch()
    body = response.text()
    assert body.count('d.showModal();') == 1
    if route.request.url.endswith('/relief.js'):
        hook = 'window.reliefID=()=>selection?.id;'
    else:
        hook = 'window.cameraID=()=>!card.hidden && selected ? selected.id : focusPoint === origin ? start?.id : null;'
    route.fulfill(response=response, body=body.replace('d.showModal();', hook + 'd.showModal();'))


def run(page, tier, item, lang, mobile, args):
    def activate(selector):
        if mobile:
            page.locator(selector).first.tap()
        else:
            page.locator(selector).first.press('Enter')

    def record(stage, focus):
        state = page.evaluate(
            """async stage=>{
          const {atlasState:s}=await import('./src/ui.js');
          const el=document.activeElement;
          const target=stage==='relief'?window.reliefID():stage==='camera'?window.cameraID():s.inspected?.[9];
          return [s.tier,target,s.step,el.id||el.tagName];
        }""",
            stage,
        )
        assert state[:2] == [tier, item], (lang, mobile, stage, state, item)
        if not mobile:
            assert state[-1] == focus, (lang, stage, state, focus)
        if args.shots:
            page.screenshot(
                path=args.shots / f'{lang}-{page.viewport_size["width"]}-{tier + 1}-{stage}.png'
            )
        return state

    page.select_option('#tier', index=tier)
    activate('#directory')
    page.select_option('#kind', '7')
    page.fill('#term', str(item))
    activate('#libRows button')
    expect(page.locator('#info details')).to_contain_text(str(item))
    states = [record('search', 'H3')]
    activate('#openRelief')
    page.wait_for_selector('#relief[open]')
    page.wait_for_selector('#terrain[data-renderer]')
    states.append(record('relief', 'reliefClose'))
    activate('#explore3')
    page.wait_for_selector(
        '#explorer[open][data-state=' + ('loading' if args.pending else 'ready') + ']'
    )
    states.append(record('camera', 'exScene'))
    activate('#exPlan')
    page.wait_for_selector('#explorer[open]', state='detached')
    expect(page.locator('#info details')).to_contain_text(str(item))
    states.append(record('back', 'openRelief'))
    assert len({s[2] for s in states}) == 1, states
    print(lang, 'touch' if mobile else 'keyboard', states, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('web', type=Path)
    parser.add_argument(
        '--pending', action='store_true', help='Pause dungeon module before initialization'
    )
    parser.add_argument('--shots', type=Path)
    parser.add_argument('--sample', action='store_true', help='One viewport and language per tier')
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    smoke.ROOT = args.web.resolve()
    errors = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for index, (lang, mobile) in enumerate(
            [('en', False), ('ru', True), ('ru', False), ('en', True)]
        ):
            page = browser.new_page(
                viewport={'width': 390, 'height': 844} if mobile else {'width': 1280, 'height': 800},
                is_mobile=mobile,
                has_touch=mobile,
                service_workers='block',
            )
            page.set_default_timeout(60000)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('**/relief.js', observe)
            page.route('**/explore.js', observe)
            if args.pending:
                page.route(
                    '**/dungeon.js',
                    lambda route: route.fulfill(
                        content_type='text/javascript', body='await new Promise(()=>{});'
                    ),
                )
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            for tier, item in enumerate([337590, 453813, 328587, 360446]):
                if not args.sample or tier == index:
                    run(page, tier, item, lang, mobile, args)
            page.close()
            assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
