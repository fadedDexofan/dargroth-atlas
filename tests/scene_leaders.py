"""A simulated Live hero reaches the route target. Its leader must stay behind the step."""

import os
import threading
from pathlib import Path

from explorer import open_scene
from playwright.sync_api import sync_playwright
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
            """
    const live={x:goal.x,y:goal.y+1.1-0.48,z:goal.z,title:'Hero',hero:true,color:'#86ffcf',text:'●'},""",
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
            page.evaluate("""()=>{
              const ctx=document.querySelector('#exLabels').getContext('2d');
              let glyphs=[],end;
              for(const op of ['fillText','clearRect','lineTo','stroke']){
                const original=ctx[op].bind(ctx);
                ctx[op]=(...args)=>{
                  if(op==='clearRect'){glyphs=[];window.crossed=false;window.pair=false;}
                  if(op==='lineTo')end=args;
                  if(op==='stroke'&&Math.abs(ctx.lineWidth-1.4)<0.001&&end&&glyphs.some(([,x,y])=>Math.hypot(x-end[0],y-end[1])<10))window.crossed=true;
                  if(op==='fillText'){
                    glyphs.push(args);
                    if(glyphs.some(a=>a[0]==='●')&&glyphs.some(a=>String(a[0])==='1'))window.pair=true;
                  }
                  return original(...args);
                };
              }
            }""")
            open_scene(page)
            page.click('#exOrbit')
            page.wait_for_function('window.pair')
            if out := os.getenv('SCENE_SHOTS'):
                Path(out).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=Path(out) / f'{lang}.png')
            if page.evaluate('window.crossed'):
                errors.append(lang)
            page.close()
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
