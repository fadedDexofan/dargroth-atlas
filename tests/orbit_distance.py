"""Orbit a small container on each tier. Turning must preserve the viewing distance."""

import base64
import os
import threading
from pathlib import Path

from explorer import open_scene
from playwright.sync_api import sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def probe(route):
    response = route.fetch()
    source = response.text()
    hook = 'const drawn = world.draw('
    assert source.count(hook) == 1
    route.fulfill(
        response=response,
        body=source.replace(hook, 'window.orbitProbe = {mode, zoom, yaw};' + hook),
    )


def exposure(page, png):
    """Read a 20% square around the container, below the toolbar, from a real screenshot."""
    return page.evaluate(
        """async encoded=>{
      const bytes = Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
      const w=Math.floor(image.width/5),h=Math.floor(image.height/5);
      const ctx = new OffscreenCanvas(w,h).getContext('2d');
      ctx.drawImage(image,-Math.floor(image.width*.4),-Math.floor(image.height*.45));
      const pixels=ctx.getImageData(0,0,w,h).data;
      let bright=0,white=0,mean=0;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]>=250) bright++;
        if(Math.min(pixels[i],pixels[i+1],pixels[i+2])>=245) white++;
        mean+=(pixels[i]+pixels[i+1]+pixels[i+2])/3;
      }
      return [bright/(w*h),white/(w*h),mean/(w*h)];
    }""",
        base64.b64encode(png).decode(),
    )


def main():
    failures = []
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for tier, item in enumerate([337590, 453813, 328587, 360446]):
            mobile = tier >= 2
            lang = 'ru' if tier % 2 else 'en'
            page = browser.new_page(
                viewport={'width': 390, 'height': 710} if mobile else {'width': 1000, 'height': 640},
                has_touch=mobile,
                is_mobile=mobile,
                service_workers='block',
            )
            page.set_default_timeout(60000)
            page.route('**/explore.js', probe)
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            page.select_option('#tier', index=tier)
            page.click('#directory')
            page.select_option('#kind', '7')
            page.fill('#term', str(item))
            page.locator('#libRows button').first.evaluate('button => button.click()')
            open_scene(page)
            page.click('#exOrbit')
            page.wait_for_function("window.orbitProbe?.mode==='Orbit'")
            initial = page.evaluate('orbitProbe')
            assert 1.4 <= initial['zoom'] < 3, (item, initial)
            scene = page.locator('#exScene')
            box = scene.bounding_box()
            x = box['x'] + box['width'] / 2
            y = box['y'] + box['height'] / 2
            if mobile:
                client = page.context.new_cdp_session(page)
                for event, points in [('touchStart', [x]), ('touchMove', [x + 24]), ('touchEnd', [])]:
                    client.send(
                        'Input.dispatchTouchEvent',
                        {'type': event, 'touchPoints': [{'x': u, 'y': y} for u in points]},
                    )
            else:
                page.mouse.move(x, y)
                page.mouse.down()
                page.mouse.move(x + 24, y)
                page.mouse.up()
            page.wait_for_function('yaw=>orbitProbe.yaw !== yaw', arg=initial['yaw'])
            turned = page.evaluate('orbitProbe.zoom')
            page.wait_for_timeout(550)
            png = page.screenshot()
            if out := os.getenv('ORBIT_CAPTURES'):
                Path(out).mkdir(parents=True, exist_ok=True)
                (Path(out) / f'tier{tier + 1}-{lang}.png').write_bytes(png)
            bright, white, mean = exposure(page, png)
            print(item, 'red >= 250, white >= 245, mean', bright, white, mean, flush=True)
            # These close-ups contain painted wood, metal and stone, with no light source.
            if bright >= 0.1 or white >= 0.005 or mean < 35:
                failures.append((item, 'exposure', bright, white, mean))
            scene.dispatch_event('wheel', {'deltaY': -1, 'clientX': x, 'clientY': y})
            after = page.evaluate(
                'async()=>{await new Promise(requestAnimationFrame);return orbitProbe.zoom}'
            )
            print(item, initial['zoom'], turned, after, flush=True)
            if turned != initial['zoom'] or after > turned:
                failures.append((item, initial['zoom'], turned, after))
            page.close()
        browser.close()
    assert not failures, failures


if __name__ == '__main__':
    main()
