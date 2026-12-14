"""WebGL journeys via Chromium and SwiftShader. Run from the repository root."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def open_scene(page):
    page.locator('#steps button').first.wait_for(state='attached')
    page.click('#reliefBtn')
    expect(page.locator('#exFly')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#explorer')).to_have_attribute('data-state', 'ready', timeout=35000)
    expect(page.locator('#exCoords')).to_contain_text('Y ')


def check_motion(page, key):
    # The click schedules a camera change. Wait for its frame before measuring
    # the key press so a new heading or a snap to the floor cannot pass the test.
    origin = page.locator('#exCoords').evaluate("""async output => {
        await new Promise(requestAnimationFrame);
        return output.value.slice(output.value.indexOf('X '));
    }""")
    assert origin.startswith('X ') and ' Y ' in origin, origin
    page.keyboard.down(key)
    try:
        expect(page.locator('#exCoords')).not_to_contain_text(origin)
        expect(page.locator('#exCoords')).to_contain_text('Y ')
    finally:
        page.keyboard.up(key)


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
        page = browser.new_page(viewport={'width': 900, 'height': 560})
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on(
            'console',
            lambda msg: errors.append(msg.text) if 'Shader Error' in msg.text else None,
        )
        page.set_default_timeout(14000)
        page.goto(url + '?lang=en')
        page.evaluate('navigator.serviceWorker.ready')
        for tier in range(4):
            page.select_option('#tier', index=tier)
            open_scene(page)
            expect(page.locator('#exWalk')).to_have_text('Walk')
            expect(page.locator('#exOrbit')).to_have_text('Orbit')
            if tier == 0:
                page.click('#exOptions')
                page.click('#exSpeed')
                expect(page.locator('#exSpeed strong')).to_have_text('3×')
                page.click('#exHide')
                page.keyboard.press('l')
                # Chromium can set pointerLockElement before the app receives
                # pointerlockchange. Wait for the crosshair before turning.
                page.wait_for_function(
                    'document.pointerLockElement === document.querySelector("#exScene")'
                    ' && document.querySelector("#explorer").classList.contains("locked")'
                )
                # A real headless mouse move can report zero movement. Dispatch
                # the delta on the locked canvas and verify the event as delivered.
                heading, delta = page.eval_on_selector(
                    '#exScene',
                    """async canvas => {
                        // Let pointer lock settle, then read the heading and send the
                        // turn in the same task so another frame cannot intervene.
                        await new Promise(requestAnimationFrame);
                        const heading = document.getElementById('exCoords').innerText;
                        let dx;
                        canvas.addEventListener('mousemove', event => {
                            if (document.pointerLockElement === canvas) dx = event.movementX;
                        }, {once: true});
                        canvas.dispatchEvent(new MouseEvent('mousemove', {
                            bubbles: true, movementX: 600, movementY: 0
                        }));
                        await new Promise(requestAnimationFrame);
                        return [heading, dx];
                    }""",
                )
                assert delta == 600, delta
                expect(page.locator('#exCoords')).not_to_have_text(heading)
                page.keyboard.press('l')
                page.wait_for_function(
                    '!document.pointerLockElement && !document.querySelector("#explorer.locked")'
                )
                page.click('#exGoal')
            check_motion(page, 'w')
            page.click('#exOrbit')
            page.eval_on_selector(
                '#exScene',
                """canvas=>{
                for(let i=0;i<15;i++) canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:520}))
            }""",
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
            page.check('#exSlice')
            page.locator('#exHeight').press('ArrowRight')
            expect(page.locator('#exLevel')).to_contain_text('3.3')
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
        badge = page.wait_for_function("""() => {
          const c=document.querySelector('#exLabels'),g=c.getContext('2d');
          const x=Math.round(c.width/2), y=Math.round(c.height/2);
          const line=g.getImageData(x,0,1,y).data;
          for(let j=y-1;j>0;j--) if(line[4*j+3]>0)
            return j*c.clientHeight/c.height-18;
        }""").json_value()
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
            assert mobile.evaluate("""() => {
              const top=document.querySelector('#exScene').getBoundingClientRect().top;
              const buttons=[...document.querySelectorAll('.cameraBar button')].filter(b=>b.clientWidth);
              return buttons.length>=9 && buttons.every(b=>{
                const r=b.getBoundingClientRect();
                return r.left>=0 && r.right<=innerWidth+.1 && r.bottom<=top+.1 &&
                  b.scrollWidth<=b.clientWidth+1 && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
              })
            }"""), width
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
            'old=>document.querySelector("#exCoords").value.split(" X")[0]!==old',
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
