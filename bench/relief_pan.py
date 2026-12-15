"""Check marker stability, immediate hit testing and WebGL pan reuse on a real page."""

import argparse
import functools
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from relief import Handler, set_notes

PAN = """async (gpu) => {
 const {reliefHit}=await import('./src/interiors.js');
 const c=document.querySelector('#terrain'), frame=()=>new Promise(requestAnimationFrame);
 const ground=document.querySelector('#reliefGround'), r=c.getBoundingClientRect();
 const gl=ground?.getContext('webgl2');
 if (!!gl!==gpu) throw Error('Unexpected terrain renderer');
 let renders=0, reads=0, reused=0, last=null, jumps=0, wrong=0, covered=0;
 const history=[];
 if(gl){
   for(const name of ['drawArrays','readPixels']){
     const orig=gl[name].bind(gl);
     gl[name]=(...args)=>{
       if(name==='readPixels')reads++;
       else if(args[2]===3)renders++;
       return orig(...args);
     };
   }
 }
 const key=t=>JSON.stringify(t.items.map(i=>i.note?i.title:[i.step,i.group,i.id]));
 const check=(dx)=>{
    const targets=readTargets(), now=new Map();
    for(const t of targets){
      if(reliefHit(targets,t.x,t.y)!==t) wrong++;
      if(document.elementFromPoint(t.x+r.left,t.y+r.top)!==c)covered++;
      if(!t.items[0].note)continue;
      const k=key(t),prev=last?.get(k);
      now.set(k,[t.x,t.y]);
      if(!prev)continue;
      const x=prev[0]+dx,y=prev[1];
      // Only count jumps where the previous spot is still free, including
      // space for the ruler and controls. Restrict this to the open interior.
      if(x>46&&x<r.width-46&&y>88&&y<r.height-88&&Math.hypot(t.x-x,t.y-y)>5&&
         !targets.some(b=>b!==t&&Math.hypot(b.x-x,b.y-y)<31)) jumps++;
    }
    last=now;
    const points=targets.filter(t=>!t.items[0].note).map(t=>[key(t),t.x,t.y]);
    // A note can change groups at an edge. Its unique fixture title must
    // still occur exactly once in the frame whenever its anchor is visible.
    const notes=targets.filter(t=>t.items[0].note).flatMap(t=>t.items.map(i=>i.title)).sort();
    if(new Set(notes).size!==notes.length)throw Error('Duplicate note');
    history.push({points,notes});
 };
 const ev=(d)=>({offsetX:180+d,offsetY:350,pointerId:1,button:0,buttons:1,shiftKey:true});
 check(0);
 c.onpointerdown(ev(0));
 let prior=0, rect=ground?.getBoundingClientRect();
 for(const d of [7,14,21,28,35,42,49,56,49,42,35,28,21,14,7,0]){
   const before=renders;
   c.onpointermove(ev(d));
   await frame();
   check(d-prior);
   if(gl){
     const next=ground.getBoundingClientRect();
     if(next.left>r.left+1||next.right<r.right-1||next.top>r.top+1||next.bottom<r.bottom-1)
       throw Error('Terrain no longer covers viewport');
     if(renders===before){
       if(Math.abs(next.left-rect.left-d+prior)>.05)throw Error('Stale terrain');
       reused++;
     }
     rect=next;
   }
   prior=d;
 }
 c.onpointerup(ev(0));
 if(reads)throw Error('GPU readback while moving');
 const target=readTargets().find(t=>t.items[0].note)??readTargets().find(t=>t.items[0].step!=null);
 if(!target)throw Error('No test target');
 const tap={offsetX:target.x,offsetY:target.y,pointerId:1,button:0};
 c.onpointerdown(tap);c.onpointerup(tap);
 if(document.querySelector('#object3').textContent!==target.items[0].title)wrong++;
 await new Promise(r=>setTimeout(r,350));await frame();
 check(0);
 if(gl&&ground.width<r.width) throw Error('Preview remained after settling');
 for(const name of ['drawArrays','readPixels'])if(gl)delete gl[name];
 return {wrong,covered,jumps,reused,history};
}"""


CUTOFF = """async()=>{
 const slider=document.querySelector('#cut');
 const markers=()=>readTargets().flatMap(t=>t.items.filter(i=>i.row));
 const change=async value=>{
   slider.value=value;
   slider.dispatchEvent(new Event('input'));
   await new Promise(requestAnimationFrame);
 };
 const original=slider.value, ids=markers().map(i=>i.id).sort();
 if(!ids.length)throw Error('Expected game markers');
 await change(-16);
 if(markers().some(i=>i.h>-16))throw Error('Stale marker above cut');
 await change(original);
 if(JSON.stringify(ids)!==JSON.stringify(markers().map(i=>i.id).sort()))
   throw Error('Markers missing after restoring height');
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument(
        '--compare', type=Path, help='Compare game groups and note membership with a previous run'
    )
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'],
        )
        for width, height, lang, renderer in [(390, 844, 'ru', 'wasm'), (1280, 800, 'en', 'webgl2')]:
            handler = functools.partial(Handler, directory=str(args.docs), backend=renderer)
            with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                page = browser.new_page(
                    viewport=dict(width=width, height=height),
                    has_touch=width < 500,
                    is_mobile=width < 500,
                    service_workers='block',
                )
                page.goto(f'http://127.0.0.1:{server.server_port}/?lang={lang}')
                page.wait_for_selector('#steps button', state='attached')
                for tier in [3, 0, 1, 2]:
                    page.select_option('#tier', index=tier)
                    for count in [500, 100, 0]:
                        name = f'{lang}-{tier + 1}-{count}'
                        set_notes(page, tier, count, True)
                        page.click('#openRelief')
                        page.click('#home3')
                        page.wait_for_timeout(380)
                        result = page.evaluate(PAN, renderer == 'webgl2')
                        history = result.pop('history')
                        (args.output / f'{name}.json').write_text(json.dumps(history))
                        if args.compare:
                            old = json.loads((args.compare / f'{name}.json').read_text())
                            assert old == history, f'Group, position or note changed in {name}'
                        page.screenshot(path=args.output / f'{name}.png')
                        print(name, result, flush=True)
                        if (
                            result['wrong']
                            or result['covered']
                            or result['jumps']
                            or (renderer == 'webgl2' and result['reused'] < 12)
                        ):
                            errors.append(name)
                        if count == 0:
                            page.evaluate(CUTOFF)
                        page.click('#reliefClose')
                page.close()
                server.shutdown()
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
