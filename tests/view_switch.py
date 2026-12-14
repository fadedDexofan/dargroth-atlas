"""Exercise direct and contextual map journeys at touch and desktop widths."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_bar(page, parent, active, canvas):
    root = page.locator(parent)
    expect(root.locator('.viewSwitch button')).to_have_text(['2D', '2.5D', '3D'])
    expect(root.locator('.viewSwitch [aria-current="page"]')).to_have_text(active)
    for width, height in [
        (320, 568),
        (375, 667),
        (393, 656),
        (430, 932),
        (480, 320),
        (680, 360),
        (844, 390),
        (900, 560),
        (1280, 800),
    ]:
        page.set_viewport_size({'width': width, 'height': height})
        failures = root.evaluate(
            """(root,canvas)=>{
            const {top,height}=root.querySelector(canvas).getBoundingClientRect();
            if(innerWidth>=460 && innerHeight<=390 && height < 145) return ['canvas too short'];
            const list=root.querySelectorAll('.mapTools button,.mapTools select,.sceneTop button,#pairBar select,#pairBar button,.cameraBar button');
            return [...list].filter(el=>{
              const r=el.getBoundingClientRect();
              if(!r.width) return false;
              const overlaps = r.bottom>top+.5 && (!el.closest('#pairBar') || r.top<top+height);
              return r.left<0 || r.right>innerWidth+0.5 || overlaps ||
              (el.closest('.cameraBar') && el.scrollWidth>el.clientWidth+1) ||
              !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
            }).map(el=>el.id||el.innerText)
          }""",
            canvas,
        )
        assert not failures, (parent, width, height, failures)
    page.set_viewport_size({'width': 393, 'height': 656})


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for lang in ('ru', 'en'):
            page = browser.new_page(
                viewport={'width': 393, 'height': 656},
                is_mobile=True,
                has_touch=True,
                service_workers='block',
            )
            page.set_default_timeout(60000)
            errors = []
            page.on('pageerror', lambda e, errors=errors: errors.append(str(e)))
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            check_bar(page, 'main', '2D', '#map')
            page.click('#directory')
            page.fill('#term', '181506')
            page.locator('#libRows button').first.click()
            page.click('#openRelief')
            expect(page.locator('#relief')).to_be_visible()
            expect(page.locator('#pair3')).to_have_value('')
            check_bar(page, '#relief', '2.5D', '#terrain')
            page.click('#explore3')
            expect(page.locator('#explorer')).to_be_visible()
            # A queued close event from the previous dialog must not tear down the next view.
            page.evaluate("""async () => {
              const dialog = document.getElementById('explorer');
              const closed = new Promise(resolve => dialog.addEventListener('close', resolve, {once:true}));
              document.getElementById('exExit').click();
              document.getElementById('explore3').click();
              await closed;
              await new Promise(resolve => setTimeout(resolve, 0));
              if (!dialog.open) throw Error('Failed to reopen the camera');
              document.getElementById('exExit').click();
              if (dialog.open) throw Error('Reopened camera lost its controls');
            }""")
            page.click('#explore3')
            check_bar(page, '#explorer', '3D', '#exScene')
            expect(page.locator('#exFit')).to_have_count(0)
            page.click('#exPlan')
            expect(page.locator('#info details')).to_contain_text('181506')
            page.click('#reliefBtn')
            expect(page.locator('#explorer')).to_be_visible()
            page.click('#exExit')
            expect(page.locator('#relief')).to_be_visible()
            page.click('#reliefClose')
            expect(page.locator('#info details')).to_contain_text('181506')
            page.click('.comparePair')
            expect(page.locator('#pair3')).to_have_value('0')
            page.click('#target3')
            page.click('#reliefClose')
            expect(page.locator('#info details')).to_contain_text('182403')
            assert not errors, errors
            page.close()
            print(lang, 'mode switch and position checks passed', flush=True)
        browser.close()


if __name__ == '__main__':
    main()
