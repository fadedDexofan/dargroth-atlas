"""Make the first request before the module worker finishes loading WebAssembly."""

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


def main():
    if os.environ.get('ATLAS_WEB'):
        smoke.ROOT = Path(os.environ['ATLAS_WEB'])
    with smoke.ProjectServer(('127.0.0.1', 0), smoke.ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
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
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
