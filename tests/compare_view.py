"""Exercise direct relief without WebGL and return from a linked point."""

import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_custom_markers(page):
    """Click the actual projected glyphs, including the moving hero."""
    page.evaluate("""async () => {
      const {atlasState:s}=await import('./src/ui.js');
      const {routes}=await import('./src/catalog.js');
      const [x,z]=routes[0][0];
      s.notes=[[0,x+2,z,'Test marker']];
      s.live={id:77, tier:1, point:[x-2,z], y:0};
      window.marks={};
      const ctx=document.querySelector('#terrain').getContext('2d');
      const draw=ctx.fillText.bind(ctx);
      ctx.fillText=(key,x,y,...rest)=>{
        if(key==='✦'||key==='●')window.marks[key]=[x,y];
        return draw(key,x,y,...rest)
      }
    }""")
    page.click('#goal3')
    page.wait_for_function("()=>window.marks['✦'] && window.marks['●']")
    for key, title in [('✦', 'Test marker'), ('●', 'Hero')]:
        x, y = page.evaluate('k=>window.marks[k]', key)
        box = page.locator('#terrain').bounding_box()
        page.mouse.click(box['x'] + x, box['y'] + y)
        expect(page.locator('#object3')).to_have_text(title)
        expect(page.locator('#read3')).not_to_contain_text('Y ')
    page.evaluate("""async () => {
      const {atlasState:s}=await import('./src/ui.js');
      s.live=null;s.notes=[];
      window.dispatchEvent(new Event('atlas-position'))
    }""")
    expect(page.locator('#object3')).not_to_have_text('Hero')


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        errors = []
        for width, height, locale in [
            (1080, 740, 'en'),
            (1080, 740, 'ru'),
            (320, 568, 'en'),
            (320, 420, 'ru'),
            (480, 320, 'en'),
            (700, 380, 'ru'),
        ]:
            page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=width < 800)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.add_init_script("""const original=HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext=function(type,...a){
              if(type==='webgl2')throw Error('Unexpected WebGL context');
              return original.call(this,type,...a);
            }""")
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={locale}')
            page.wait_for_selector('#steps button', state='attached')
            page.click('#openRelief')
            expect(page.locator('#relief')).to_be_visible()
            expect(page.locator('#explorer')).to_be_hidden()
            if width == 1080 and locale == 'en':
                check_custom_markers(page)
            page.click('#reliefClose')
            page.click('#directory')
            page.fill('#term', '181506')
            page.locator('#libRows button').first.click()
            expect(page.locator('#info .pointLinks')).to_contain_text('34.2')
            if os.getenv('CAPTURES'):
                page.screenshot(path=str(Path(os.environ['CAPTURES']) / f'map-{width}.png'))
            page.click('.comparePair')
            expect(page.locator('#read3')).to_contain_text('34.2')
            expect(page.locator('#pair3')).to_have_value('0')
            expect(page.locator('#pair3 option').last).to_contain_text('182403')
            assert page.evaluate("""()=>['pairBar','relief'].every(id=>{
              const el=document.getElementById(id);
              return el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1
            })""")
            page.wait_for_function("""()=>{
               const t=document.getElementById('terrain');
               if(t.width<320 || t.height<100)return false;
               const p=t.getContext('2d').getImageData(0,0,t.width,t.height).data;
               let a=0,b=0;
               for(let i=0;i<p.length;i+=4) {
                 if(p[i]===255&&p[i+1]===212&&p[i+2]===136)a++;
                 if(p[i]===124&&p[i+1]===231&&p[i+2]===207)b++;
               }
               return a>150 && b>150;
            }""")
            if os.getenv('CAPTURES'):
                page.screenshot(path=str(Path(os.environ['CAPTURES']) / f'pair-{width}.png'))
            # The movement toolbar must never steal taps from the camera button.
            for control in ('.scenePreset button', '.sceneRail button'):
                for button in page.locator(control).all():
                    button.click(trial=True, timeout=2000)
            page.click('#top3')
            page.click('#iso3')
            page.click('#target3')
            page.click('#locate3')
            expect(page.locator('#info details')).to_contain_text('182403')
            page.click('#close')
            page.click('#show')
            page.check('#veil')
            page.click('#closeLayers')
            page.click('#openRelief')
            expect(page.locator('#pairBar')).to_be_hidden()
            page.close()
            print(width, height, locale, 'passed')
        browser.close()
        assert not errors, errors


if __name__ == '__main__':
    main()
