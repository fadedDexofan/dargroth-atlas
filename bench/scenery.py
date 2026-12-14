"""Count main-thread scene work and sample the same 3D camera on every tier."""

import argparse
import functools
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from models import Site
from playwright.sync_api import sync_playwright

PROBE = """async tier => {
 const {installArt}=await import('./src/art.js');
 const {dungeon}=await import('./src/dungeon.js');
 const {Mesh,BufferGeometry}=await import('./src/three.js');
 const rows=await (await fetch('./data/v0.4/containers-'+tier+'.json')).json();
 const ids=new Set(rows.map(row=>row[0]));
 const matrix=rows[0][2];
 const eye=[matrix[3]/1000, matrix[7]/1000+1.6, matrix[11]/1000+2];
 installArt({models:true,world:true,keys:{},sprites:[]});
 let status, vertices=0, updates=0;
 const sphere=BufferGeometry.prototype.computeBoundingSphere;
 BufferGeometry.prototype.computeBoundingSphere=function(){
   vertices+=this.attributes.position?.count??0;
   sphere.call(this);
 };
 const update=Mesh.prototype.updateMatrixWorld;
 Mesh.prototype.updateMatrixWorld=function(force){
   if(this.geometry.attributes.kind) updates++;
   update.call(this, force);
 };
 const canvas=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');
 canvas.width=320;
 canvas.height=200;
 document.documentElement.replaceWith(canvas);
 const world=dungeon(canvas,tier,{},()=>{},s=>status=s,null,[],ids);
 await world.start();
 if(world.modelCount!==ids.size || world.worldStatus!==1)throw Error('Missing models');
 const draw=(yaw)=>world.draw(eye,yaw,-0.48,50,true,false,false,false,true);
 // Avoid rasterising incomplete streaming frames under software WebGL.
 // Force a new shadow map at the first measured camera angle.
 const gl=canvas.getContext('webgl2');
 const elements=gl.drawElements, arrays=gl.drawArrays;
 gl.drawElements=gl.drawArrays=()=>{};
 const deadline=performance.now()+120000;
 do {
   await new Promise(resolve=>setTimeout(resolve,100));
   draw(-0.001);
   if(status==='missing'||performance.now()>deadline) throw Error('Scene load: '+status);
 } while(status!=='ready'||world.streaming);
 gl.drawElements=elements;
 gl.drawArrays=arrays;
 const pixels=new Uint8Array(canvas.width*canvas.height*4);
 const views=[];
 updates=0;
 for(const yaw of [0,0.05,-0.05,0]){
   draw(yaw);
   gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   if(gl.getError()||new Set(pixels).size<16) throw Error('Invalid frame');

   const hits=[];
   for(let i=-4;i<=4;i++)for(let j=-3;j<=3;j++)hits.push(world.inspect(i/5,j/4));
   const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
     .map(n=>n.toString(16).padStart(2,'0')).join('');
   views.push({pixels:await hash(pixels),hits:await hash(new TextEncoder().encode(JSON.stringify(hits)))});
 }
 world.dispose();
 return {tier,vertices,updates,views};
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--compare', type=Path, help='JSON lines from the same browser and world files')
    args = parser.parse_args()
    expected = None
    if args.compare:
        expected = [json.loads(line) for line in args.compare.read_text().splitlines()]
        assert [item['tier'] for item in expected] == [1, 2, 3, 4]
    handler = functools.partial(Site, directory=args.docs)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for tier in range(1, 5):
            page = browser.new_page(service_workers='block')
            page.goto(f'http://127.0.0.1:{server.server_port}/icon.svg')
            result = page.evaluate(PROBE, tier)
            print(json.dumps(result), flush=True)
            if expected:
                for index, view in enumerate(result['views']):
                    for field in ('pixels', 'hits'):
                        assert view[field] == expected[tier - 1]['views'][index][field], (
                            tier,
                            index,
                            field,
                        )
            page.close()
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
