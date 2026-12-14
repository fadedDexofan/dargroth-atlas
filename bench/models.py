"""Measure main-thread stalls while preparing all selectable 3D containers."""

import argparse
import functools
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


PROBE = """async ([tier, fallback]) => {
 const {installArt}=await import('./src/art.js');
 const {localModels}=await import('./src/local-models.js');
 const {buildIndex}=await import('./src/scene-index.js');
 const {createRoomLoader}=await import('./src/room-worker.js');
 const rows=await (await fetch('./data/v0.4/containers-'+tier+'.json')).json();
 const ids=new Set(rows.map(row=>row[0]));
 installArt({models:true,world:true,keys:{},sprites:[]});
 const stop=new AbortController();
 const loader=createRoomLoader(tier,stop.signal);
 const times=[];
 const observer=new PerformanceObserver(list=>times.push(...list.getEntries()));
 observer.observe({type:'longtask'});
 const start=performance.now();
 const result=await localModels(tier,ids,stop.signal,true,fallback?undefined:loader.models);
 for(const b of result.batches)b.spatial??=buildIndex(b.xyz,b.indices);
 const elapsed=performance.now()-start;
 stop.abort();
 observer.takeRecords().forEach(e=>times.push(e));
 await new Promise(resolve=>setTimeout(resolve,60));
 observer.disconnect();
 const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',x))).join('.');
 const hashes=await Promise.all(result.batches.map(async b=>[
   b.texture,b.kind,...await Promise.all([b.xyz,b.st,b.owners,b.indices,
     b.spatial.nodes,b.spatial.bounds,b.spatial.faces].map(hash))
 ]));
 const summary=[...result.found,...result.furniture,result.textures,hashes];
 const digest=await hash(new TextEncoder().encode(JSON.stringify(summary)));
 if(ids.size!==result.found.size)throw Error('Missing containers');
 return {tier, count:ids.size, batches:hashes.length,digest,elapsed:Math.round(elapsed),
   longest: Math.max(0,...times.map(t=>t.duration))};
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Site, directory=args.docs)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}/icon.svg')
        for tier in range(1, 5):
            previous = None
            for i in range(args.runs + int(args.verify)):
                fallback = i == args.runs
                result = page.evaluate(PROBE, [tier, fallback])
                if previous:
                    assert previous == result['digest']
                previous = result['digest']
                print(json.dumps(dict(result, fallback=fallback)), flush=True)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
