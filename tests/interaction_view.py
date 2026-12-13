"""Check clickable 3D wall geometry, return links and the encounter layer."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer

# Locate a pixel on the highlighted wall contour, outside the marker's hit radius.
EDGE = """() => {
  const canvas = document.getElementById('exLabels');
  const g = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const { width, height } = canvas;
  const pixels = g.getImageData(0, 0, width, height).data;
  for (let x = width / 2 - 36; x < width / 2 + 36; x++) {
    for (let y = Math.floor(height/2 - 120); y < height/2 - 38; y++) {
      const k = (y*width+Math.floor(x))*4;
      if (pixels[k]===207 && pixels[k+1]===154 && pixels[k+2]===255 && pixels[k+3]>240) {
        return [rect.left+x,rect.top+y+6];
      }
    }
  }
  return null;
}"""


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
        )
        p = b.new_page(viewport={'width': 1024, 'height': 700})
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(90000)
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.click('#directory')
        p.fill('#term', '181506')
        p.locator('#libRows button').first.click()
        expect(p.locator('#info')).to_contain_text('Face the wall')
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        # Await presentation before sampling the overlay. The scene streams
        # independently of the canvas used for picking.
        p.screenshot()
        edge = p.evaluate(EDGE)
        assert edge, p.inner_text('#exCoords')
        p.mouse.click(*edge)
        expect(p.locator('#exCard b')).to_have_text('Secret door')
        expect(p.locator('#exLinks button')).to_contain_text('Opens together')
        p.click('#exLinks button')
        p.click('#exLocate')
        assert '#182403' in p.locator('#info details').text_content()
        p.click('#info .pointLinks button')
        assert '#181506' in p.locator('#info details').text_content()
        print('Wall contour and paired door round trip')
        p.click('#close')
        p.click('#directory')
        p.fill('#term', '178790')
        p.locator('#libRows button').first.click()
        expect(p.locator('#info')).to_contain_text('Can call')
        p.locator('#info .pointLinks button').first.click()
        expect(p.locator('#info')).to_contain_text('Scene placement')
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        p.click('#exOptions')
        expect(p.locator('#exEnemies')).to_be_checked()
        p.uncheck('#exEnemies')
        p.click('#exHide')
        p.click('#exExit')
        expect(p.locator('#isoEnemies')).not_to_be_checked()
        b.close()
        assert not errors, errors
        print('Creature call zone, possible placement and layer toggle')


if __name__ == '__main__':
    main()
