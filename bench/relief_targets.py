"""Check the full-tier overlay against mouse and touch hits on all four tiers."""

import argparse
import functools
import hashlib
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from relief import Handler, set_notes

# A canvas leader must never be painted on top of a glyph. Observe the real
# draw order, independent of the array used for pointer hit testing.
TRACE = """()=>{
 const c=document.querySelector('#terrain').getContext('2d');
 for(const op of ['stroke','clearRect','fillText','drawImage']){
   const original=c[op].bind(c);
   c[op]=(...args)=>{
     if(op==='clearRect')window.order={icons:false,crossed:false};
     if(op==='fillText'||(op==='drawImage'&&args.length===9))window.order.icons=true;
     if(op==='stroke'&&['#f2d299','#ffe4a5'].includes(c.strokeStyle)&&window.order.icons)
        window.order.crossed=true;
     return original(...args);
   };
 }
}"""

CHECK = """async()=>{
 const {reliefHit}=await import('./src/interiors.js');
 const t=window.readTargets(), c=document.querySelector('#terrain').getBoundingClientRect();
 const missed=t.filter(a=>reliefHit(t,a.x,a.y)!==a).length;
 const blocked=t.filter(a=>['scale3','pitch3'].some(id=>{
   const box=document.getElementById(id).getBoundingClientRect();
   const x=a.x+c.left,y=a.y+c.top;
   return box.width && Math.hypot(Math.max(box.left-x,0,x-box.right),Math.max(box.top-y,0,y-box.bottom))<12;
 })).length;
 const notes=t.filter(a=>a.items[0].note);
 const names=notes.flatMap(a=>a.items.map(p=>p.title)).sort();
 const points=t.filter(a=>!a.items[0].note);
 const overlaps=notes.filter(a=>t.some(b=>b!==a&&Math.hypot(a.x-b.x,a.y-b.y)<24)).length;
 const target=notes.reduce((a,b)=>a.items.length>=b.items.length?a:b);
 return {points,names,missed,overlaps,blocked,order:window.order,
    click:[target.x+c.left,target.y+c.top],titles:target.items.map(a=>a.title)};
}"""


# After a real click or tap on the largest group, replay handler input for
# all other stacks in the same rendered frame. No selection state is injected.
CYCLE = """()=>{
 const canvas=document.getElementById('terrain');
 const more=document.getElementById('more3'), title=document.getElementById('object3');
 for (const {x,y,items} of window.readTargets()){
   if(!items[0].note || items.length<2) continue;
   const event={offsetX:x,offsetY:y,pointerId:1,button:0};
   canvas.onpointerdown(event);
   canvas.onpointerup(event);
   for(const item of items){
     if(title.textContent!==item.title || more.hidden) throw Error('Cannot reach '+item.title);
     more.click();
   }
   if(title.textContent!==items[0].title) throw Error('Counter did not wrap');
 }
}"""


def run(page, tier, output, label):
    page.select_option('#tier', index=tier)
    set_notes(page, tier, 500, all_layers=True)
    page.click('#openRelief')
    page.click('#home3')
    page.wait_for_function('window.readTargets().some(t=>t.items[0].note)')
    page.wait_for_timeout(380)
    data = page.evaluate(CHECK)
    page.screenshot(path=output / f'{label}.png')
    (output / f'{label}.json').write_text(json.dumps(data, sort_keys=True))
    tap = page.touchscreen.tap if page.viewport_size['width'] < 900 else page.mouse.click
    tap(*data['click'])
    actual = page.evaluate(
        """count=>{
      const more=document.getElementById('more3');
      return Array.from({length:count},(_,index)=>{
        if(index) {
          if(more.hidden) throw Error('Cannot reach next marker');
          more.click();
        }
        return document.getElementById('object3').textContent;
      })
    }""",
        len(data['titles']),
    )
    assert actual == data['titles'], (label, actual)
    page.evaluate(CYCLE)
    page.click('#reliefClose')
    digest = hashlib.sha256(json.dumps(data['points'], sort_keys=True).encode()).hexdigest()
    errors = [data['missed'], data['blocked'], data['overlaps'], data['order']['crossed']]
    print(label, len(data['points']), digest, len(data['names']), errors, flush=True)
    assert len(data['names']) == len(set(data['names']))
    errors.append(len({f'Mark {i}' for i in range(500)}.symmetric_difference(data['names'])))
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    serve = functools.partial(Handler, directory=str(args.docs), backend='wasm')
    with ThreadingHTTPServer(('127.0.0.1', 0), serve) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        failures = []
        for w, h in [(1280, 800), (390, 844)]:
            for lang in ['en', 'ru']:
                page = browser.new_page(
                    viewport={'width': w, 'height': h},
                    is_mobile=w < 900,
                    has_touch=w < 900,
                    service_workers='block',
                )
                page.goto(f'http://127.0.0.1:{server.server_port}/?lang={lang}')
                page.wait_for_selector('#steps button', state='attached')
                page.evaluate(TRACE)
                for tier in [3, 0, 1, 2]:
                    label = f'{lang}-{w}-{tier + 1}'
                    errors = run(page, tier, args.output, label)
                    if any(errors):
                        failures.append((label, errors))
                page.close()
        browser.close()
        server.shutdown()
        assert not failures, failures


if __name__ == '__main__':
    main()
