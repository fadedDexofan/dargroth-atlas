"""3D input timing, nested dialogs and idle rendering on desktop."""

import os
import threading

from explorer import open_scene
from playwright.sync_api import sync_playwright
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
        result = page.evaluate("""async () => {
          // Queue a redraw as a room upload would. A pending native frame
          // must run before the test advances its own clock, or schedule()
          // will coalesce the first key press into a callback we never step.
          const nativeFrame=window.requestAnimationFrame.bind(window);
          document.getElementById("exLabels").dispatchEvent(new Event("atlas-stats"));
          let queue=[], id=0;
          window.requestAnimationFrame=fn=>{queue.push(fn);return ++id;};
          await new Promise(nativeFrame);
          let now=performance.now()+1000;
          const coords=()=>document.getElementById('exCoords').value;
          const altitude=()=>Number(coords().split('Y ')[1]);
          const press=(type, code, repeat=false)=>document.activeElement.dispatchEvent(
            new KeyboardEvent(type,{bubbles:true,code,repeat,cancelable:true}));
          const click=selector=>document.getElementById(selector).click();
          const step=ms=>{
            now+=ms;
            const batch=queue;
            queue=[];
            for(const fn of batch) fn(now);
          };
          performance.now=()=>now;
          document.getElementById('exScene').focus();
          const y=altitude();
          press('keydown','KeyE');
          step(16);
          const first=altitude()-y;
          press('keydown','KeyE',true);
          step(48);
          const held=altitude()-y;
          press('keyup','KeyE');
          step(16);
          const tapStart=altitude();
          press('keydown','KeyE');
          now+=24;
          press('keyup','KeyE');
          step(16);
          const tap=altitude()-tapStart;
          click('exOptions');
          document.getElementById('cameraHelp').focus();
          press('keydown','KeyW');
          step(32);
          click('cameraHelp');
          if(!document.getElementById('helpDialog').open) throw Error('Help did not open');
          const before=coords();
          step(64);
          const during=coords();
          press('keyup','KeyW');
          click('closeHelp');
          step(64);
          const after=coords();
          click('exHide');
          click('exWalk');
          if(document.getElementById('exWalk').getAttribute('aria-pressed')!=='true')
            throw Error('Walk mode did not start');
          step(16);
          step(16);
          press('keydown','KeyE');
          step(16);
          step(16);
          const loops=queue.some(fn=>fn.name==='frame');
          return {first,held,tap,before,during,after,loops};
        }""")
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
