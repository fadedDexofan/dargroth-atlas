"""Check worker startup and cancellation when closing or jumping to another room."""

import os
import threading
from pathlib import Path

import smoke
from playwright.sync_api import sync_playwright

PROBE = """async () => {
 const {createRoomLoader}=await import('./src/room-worker.js');
 const stop=new AbortController();
 const loader=createRoomLoader(1,stop.signal);
 const tick=ms=>new Promise(resolve=>setTimeout(()=>resolve('timeout'),ms));
 try {
   const pending=loader.decode(new ArrayBuffer(0)).then(()=> 'accepted', e=>e.message);
   const answer=await Promise.race([pending,tick(7000)]);
   if(answer!=='Invalid room') throw Error('First request: '+answer);
   const next=await loader.section([],0);
   if(next.length!==1||next[0].indices.length!==0)throw Error('Unexpected section');
 } finally {stop.abort();}
 const cancel=new AbortController();
 const second=createRoomLoader(1,cancel.signal);
 const job=second.section([],0).then(()=>false,()=>true);
 cancel.abort();
 if(await Promise.race([job,tick(1000)])!==true)throw Error('Lost cancellation');
}"""


# All three network slots are occupied. The destination must start streaming
# without waiting for a response from a room left behind.
TILE_PROBE = """async () => {
 const {installArt}=await import('./src/art.js');
 const {dungeon}=await import('./src/dungeon.js');
 installArt({models:true, world:true, sprites:[], keys:{}});
 const requests=[], cancelled=[], states=[];
 const tiles=[0,16,32,192,288].map((x,i)=>[String(i).repeat(64),x,0,1,16,0]);
 const fetch=window.fetch;
 window.fetch=(url, options)=>{
   if(url.pathname?.endsWith('/world/index.json'))
     return Promise.resolve(Response.json({version:1,tiers:[tiles],surfaces:{}}));
   if(!url.pathname?.includes('/world/'))return fetch(url,options);
   const key=url.pathname.split('/').pop()[0];
   requests.push(key);
   if(key==='3'){
     // A valid tier I tile with no meshes, decoded by the actual worker.
     const header=new Uint8Array([65,84,87,49,1,0,0,0]);
     return Promise.resolve(new Response(new Response(header).body.pipeThrough(new CompressionStream('gzip'))));
   }
   if(key==='4') return Promise.resolve(new Response(null,{status:404}));
   return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>{
     cancelled.push(key);
     reject(options.signal.reason);
   },{once:true}));
 };
 const canvas=document.querySelector('canvas');
 const scene=dungeon(canvas,1,{},()=>{},s=>states.push(s),()=>0,[],null);
 const draw=async x=>{
   scene.draw([x,1,8],0,0,70,false,false,false);
   await new Promise(resolve=>setTimeout(resolve,0));
 };
 try {
   await scene.start();
   await draw(8);
   await draw(14);
   if(requests.join()!=='0,1,2'||cancelled.length)throw Error('Nearby requests changed');
   await draw(200);
   if(requests.join()!=='0,1,2,3')throw Error('Destination blocked by stale downloads: '+requests);
   const deadline=performance.now()+7000;
   while(states.at(-1)==='loading' && performance.now()<deadline){
     await new Promise(requestAnimationFrame);
     await draw(200);
   }
   if(states.at(-1)!=='ready'||states.includes('missing'))throw Error('Destination failed: '+states);
   await draw(288);
   if(states.at(-1)!=='missing')throw Error('Missing tile was not reported');
   await draw(8);
   if(requests.join()!=='0,1,2,3,4,0,1,2')throw Error('Revisit blocked: '+requests);
   if(states.at(-1)!=='loading')throw Error('Stale status: '+states);
 } finally {scene.dispose();window.fetch=fetch;}
 if(cancelled.join()!=='0,1,2,0,1,2')throw Error('Unreleased downloads: '+cancelled);
}"""


def main():
    if os.environ.get('ATLAS_WEB'):
        smoke.ROOT = Path(os.environ['ATLAS_WEB'])
    with smoke.ProjectServer(('127.0.0.1', 0), smoke.ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        page = browser.new_page(service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}{smoke.PREFIX}icon.svg')

        # Hold module evaluation only inside the worker, never on the page.
        def delay(route):
            r = route.fetch()
            route.fulfill(
                response=r,
                body="if(typeof document==='undefined')await new Promise(r=>setTimeout(r,500));\n"
                + r.text(),
            )

        page.route('**/src/core.js', delay)
        page.evaluate(PROBE)
        page.unroute('**/src/core.js', delay)
        page.route(
            '**/test-room.html',
            lambda route: route.fulfill(
                content_type='text/html', body='<canvas width="96" height="64"></canvas>'
            ),
        )
        page.goto(f'http://127.0.0.1:{server.server_port}{smoke.PREFIX}test-room.html')
        page.evaluate(TILE_PROBE)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
