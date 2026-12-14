"""Read back real WebGL frames after abrupt turns. Pass --root for an A/B checkout."""

from __future__ import annotations

import argparse
import functools
import os
import statistics
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

PROBE = r"""async () => {
 const {draw,clear,canvas}=window.probe;
 const gl=canvas.getContext('webgl2');
 const eye=[109.3653091157451,9.328127673849126,243.6028707601955];
 // Warm up and time the actual marker visibility query. No GPU readbacks here.
 const rays=[];
 for(let run=0;run<8;run++){
   const start=performance.now();
   for(let i=0;i<10;i++)clear(eye,{x:105+i*3,y:0,z:244+i});
   if(run)rays.push(performance.now()-start);
 }
 let triangles=0;
 for(const name of ['drawElements','drawArrays']){
   const drawCall=gl[name].bind(gl);
   gl[name]=(...args)=>{
     if(args[0]===gl.TRIANGLES)triangles+=(name==='drawElements'?args[1]:args[2])/3;
     return drawCall(...args);
   };
 }
 function capture(turn,torch,moving){
   draw(eye,.32+turn,-.88,2.9500000059604643,torch,false,moving,true);
   const pixels=new Uint8Array(canvas.width*canvas.height*4);
   gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   if(gl.getError()!==gl.NO_ERROR)throw Error('Readback failed');
   return pixels;
 }
 function delta(p,q){
   if(p.length!==q.length)throw Error('Use the same drawing resolution');
   let sum=0;
   for(let i=0;i<p.length;i++)sum+=Math.abs(p[i]-q[i]);
   return sum/(p.length*.75);
 }
 const results=[];
 let previous=capture(0,true,false);
 for(const angle of [Math.PI,2*Math.PI,-Math.PI/2,Math.PI/2]){
   await new Promise(resolve=>requestAnimationFrame(resolve));
   triangles=0;
   const first=capture(angle,true,true);
   const submitted=triangles;
   const still=capture(angle,true,false);
   const dark=capture(angle,false,false);
   results.push({submitted,turn:delta(previous,first),drift:delta(first,still),effect:delta(still,dark)});
   previous=still;
 }
 // Submit both cuts before the worker has a chance to answer either one.
 const height=document.querySelector('#exHeight');
 if(!document.querySelector('#exSlice').checked)document.querySelector('#exSlice').click();
 for(const cut of [1.25,2.50]){
   height.value=cut;
   height.dispatchEvent(new Event('input'));
   draw(eye,.32,-.88,cut,true,false,true,true);
   const state=window.probe.section();
   if(state.cut!==cut||(state.visible && state.cap!==cut))throw Error('Stale section: '+JSON.stringify(state));
 }
 return {rays,results};
}"""


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.name != 'dungeon.js':
            return super().do_GET()
        # Expose closures only in this loopback test server.
        source = path.read_text()
        marker = '  return {\n    get modelCount()'
        assert source.count(marker) == 1
        source = source.replace(
            '    lastCut = cut;',
            '    if (u.cut.value !== cut) window.staleCap = true; lastCut = cut;',
        )
        # Force two independent renders even for identical poses. The 3D
        # camera uses the aerial light above four metres in flight.
        expose = """window.probe={draw:(...args)=>{lastView=undefined;draw(...args)},clear,canvas,section:()=>({
          cut:u.cut.value,visible:lid?.visible,cap:lastCut
        })};
"""
        data = source.replace(marker, expose + marker).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--software', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.root / 'docs'))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] if args.software else [],
        )
        page = browser.new_page(viewport={'width': 640, 'height': 460}, service_workers='block')
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(120000)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_selector('#steps button', state='attached')
        page.click('#reliefBtn')
        page.wait_for_selector('#explorer[data-state=ready]')
        report = page.evaluate(PROBE)
        page.wait_for_function("""() => {
            const state=window.probe.section();
            return state.visible && state.cut===2.5 && state.cap===state.cut;
        }""")
        assert not page.evaluate('window.staleCap'), 'A superseded cap was committed'
        browser.close()
        server.shutdown()
        assert not errors, errors
        print('Median ms for ten visibility queries', statistics.median(report['rays']))
        for sample in report['results']:
            print(sample)
            assert sample['submitted'] > 0
            assert sample['turn'] > 1 and sample['effect'] > 1
            assert sample['drift'] < 0.1


if __name__ == '__main__':
    main()
