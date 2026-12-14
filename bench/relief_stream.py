"""Compare WebGL index traffic while sharing all other modules and scene data."""

import argparse
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'web'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


JS = """async name => {
  const {data,terrainMask,surveys,interiors,containers,loadBacking,routes}=await import('./src/catalog.js');
  const {schematic}=await import('./src/surface.js');
  const {createReliefGPU}=await import('./src/'+name+'.js');
  const gpu=createReliefGPU(()=>{},true);
  if(!gpu) throw Error('WebGL 2 unavailable');
  const gl=gpu.canvas.getContext('webgl2');
  let stats;
  for(const op of ['drawArrays','drawElements','bufferSubData']) {
    const method=gl[op].bind(gl);
    gl[op]=(...args)=>{
      if(op==='bufferSubData') {
        if (args[0]===gl.ELEMENT_ARRAY_BUFFER) {
          stats.uploads++;
          stats.bytes+=(args[4]||args[2].length-(args[3]||0))*args[2].BYTES_PER_ELEMENT;
        }
      } else if(op==='drawElements') {
        stats.indexed++; stats.tris+=args[1]/3;
      } else if(gl.isEnabled(gl.DEPTH_TEST)) {
        stats.direct++; stats.tris+=args[2]/3;
      }
      return method(...args);
    };
  }
  const outcomes=[];
  const pixels=new Uint8Array(384*240*4);
  for(let i=0;i<4;i++) {
    const model=schematic(data[i],terrainMask[i],surveys[i],interiors[i].props,containers[i],await loadBacking(i));
    const [x0,y0]=routes[i][0];
    for(const mode of ['pan','rotate','layers','idle','zoom']){
      stats={tier:i+1,mode,tris:0,uploads:0,bytes:0,indexed:0,direct:0,hash:[],hits:[]};
      for(let f=0;f<12;f++){
        const yaw=-.72+(mode==='rotate'? f*.03:0),pitch=.8;
        const view={X:192,Y:120,ox:x0+(mode==='idle'?0:f*.31),oy:y0+(mode==='idle'?0:f*.2),scale:mode==='zoom'? 2*Math.pow(1.4,f):11,stretch:1.5,cos:Math.cos(yaw),sin:Math.sin(yaw),tilt:Math.sin(pitch),rise:Math.cos(pitch)};
        const pick=gpu.draw(model,view,mode==='layers' && f>=6 ? 0 : 10,mode!=='layers',true);
        gl.readPixels(0,0,384,240,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let h=0;
        for (let j=0;j<pixels.length;j++)h=Math.imul(h^pixels[j],16777619);
        stats.hash.push(h);
        const x=65+f*22,y=48+f*9;
        stats.hits.push([pick(x,y),pick.container(x,y)]);
        if(gl.getError())throw Error('GL error');
      }
      outcomes.push(stats);
    }
  }
  gpu.release();
  return outcomes;
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Built relief-gpu.js from the reference revision')
    args = parser.parse_args()
    with (
        ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=ROOT)) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        page.route(
            '**/src/reference.js',
            lambda route: route.fulfill(content_type='text/javascript', path=args.reference),
        )
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=en')
        page.wait_for_selector('#steps button', state='attached')
        before = page.evaluate(JS, 'reference')
        after = page.evaluate(JS, 'relief-gpu')
        browser.close()
        server.shutdown()
    assert len(before) == len(after) == 20
    for a, b in zip(before, after, strict=True):
        for key in ('tier', 'mode', 'hash', 'hits'):
            assert a[key] == b[key], (a['tier'], a['mode'], key)
    print('240 matching frames and pick pairs')
    for name, rows in [('reference', before), ('current', after)]:
        for mode in ['pan', 'rotate', 'layers', 'idle', 'zoom', 'total']:
            part = [row for row in rows if mode == 'total' or row['mode'] == mode]
            print(
                name,
                mode,
                {k: sum(a[k] for a in part) for k in ['tris', 'uploads', 'bytes', 'direct', 'indexed']},
            )


if __name__ == '__main__':
    main()
