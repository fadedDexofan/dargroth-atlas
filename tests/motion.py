"""Compare the same camera pose during interaction and at rest on a desktop display."""

import argparse
import functools
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from lamp import Handler
from playwright.sync_api import sync_playwright

LAMP = """() => {
  const {draw,canvas}=window.probe;
  const gl=canvas.getContext('webgl2');
  const sample=(moving)=>{
    draw([109.3653091157451,9.328127673849126,243.6028707601955],.32,-.88,2.9500000059604643,true,false,moving,false,true);
    const {width,height}=canvas;
    const data=new Uint8Array(width*height*4);
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
    if(gl.getError()!==gl.NO_ERROR)throw Error('Invalid readback');
    let sum=0;
    for(let i=0;i<data.length;i+=4)sum+=data[i]+data[i+1]+data[i+2];
    return {width,height,rgb:sum/(width*height*3),data};
  };
  sample(false);
  const a=sample(true),b=sample(false);
  const equal=a.width===b.width && a.height===b.height && a.data.every((v,i)=>v===b.data[i]);
  return {moving:[a.width,a.height,a.rgb],still:[b.width,b.height,b.rgb],equal};
}"""
RELIEF = """async () => {
  const el=document.getElementById('terrain');
  const ctx=el.getContext('2d');
  // Let the dialog finish sizing before exercising the very first zoom frame.
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const shot=()=>{
    const ground=document.getElementById('reliefGround');
    const {width,height}=el;
    const p=ctx.getImageData(0,0,width,height).data;
    if(!ground)return {width,height,p};
    const surface=document.createElement('canvas');
    surface.width=width;surface.height=height;
    const copy=surface.getContext('2d');
    copy.drawImage(ground,0,0,width,height);
    const terrain=copy.getImageData(0,0,width,height).data;
    const layers=new Uint8Array(p.length+terrain.length);
    layers.set(p);layers.set(terrain,p.length);
    return {width,height,p:layers};
  };
  el.dispatchEvent(new WheelEvent('wheel',{deltaY:-170,clientX:700,clientY:450,cancelable:true}));
  await new Promise(requestAnimationFrame);
  const a=shot();
  await new Promise(resolve=>setTimeout(resolve,300));
  await new Promise(requestAnimationFrame);
  const b=shot();
  return {moving:[a.width,a.height],still:[b.width,b.height],equal:a.width===b.width &&
    a.height===b.height && a.p.every((v,i)=>v===b.p[i]) && a.p.some(v=>v)};
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--software', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.root / 'docs'))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            # Match the software 2D benchmark. SwiftShader's accelerated 2D canvas
            # can round channels differently on two reads of the same frame.
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-dev-shm-usage',
                '--disable-accelerated-2d-canvas',
            ]
            if args.software
            else [],
        )
        p = b.new_page(viewport={'width': 1440, 'height': 960}, service_workers='block')
        p.set_default_timeout(150000)
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        p.wait_for_selector('#steps button', state='attached')
        layout = p.evaluate("""() => {
          const box=q=>document.querySelector(q).getBoundingClientRect();
          return [box('header').height,box('#map').top-box('#tier').bottom,box('#map').top-box('.toolset').bottom];
        }""")
        print('Header and gaps', layout, flush=True)
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        p.wait_for_function('window.probe.section().visible')
        light = p.evaluate(LAMP)
        print('Lamp', light, flush=True)
        p.click('#exExit')
        p.wait_for_function("document.querySelector('#terrain').width>300")
        scheme = p.evaluate(RELIEF)
        print('Relief', scheme, flush=True)
        b.close()
        server.shutdown()
        assert not errors, errors
        assert light['equal'] and light['still'][2] > 10, light
        assert scheme['equal'], scheme
        assert layout[0] <= 56 and min(layout[1:]) >= 8, layout


if __name__ == '__main__':
    main()
