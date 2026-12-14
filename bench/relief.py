"""Exercise real relief input at four tier goals. Record RAF intervals, paint times and settled views."""

import argparse
import functools
import hashlib
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, backend, badges=False, **kwargs):
        self.badges = badges
        self.backend = backend
        super().__init__(*args, **kwargs)

    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.name != 'relief.js':
            return super().do_GET()
        source = path.read_text()
        hook = 'function render(model, frameTime) {'
        if source.count(hook) != 1:
            raise ValueError('Check the relief render probe')
        source = source.replace(
            hook,
            """window.readTargets=()=>targets;
        window.pose=()=>[ox,oy,scale,yaw,pitch];
        function render(model, frameTime) {
          const t=performance.now();
          paintView(model, frameTime);
          window.sample=[performance.now()-t,targets?.length];
          window.firstPaint ??= window.sample[0];
        }
        function paintView(model, frameTime) {""",
        )
        if self.badges:
            start = 'for (const row of atlasState.notes) {'
            end = '\n    }\n    const live = atlasState.live;'
            if source.count(start) != 1 or end not in source[source.index(start) :]:
                raise ValueError('Check the note timing probe')
            prefix, loop = source.split(start)
            source = (
                prefix
                + 'const noteStart = performance.now();'
                + start
                + loop.replace(
                    end,
                    '(window.noteCosts ??= []).push(performance.now() - noteStart);' + end,
                    1,
                )
            )
        if self.backend != 'auto':
            setup = 'createReliefGPU(lost, true)' if self.backend == 'webgl2' else 'null'
            source = source.replace('createReliefGPU(lost)', setup)
        body = source.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


SCRIPT = """async (arg)=>{
const {frames,overview}=typeof arg==="number"?{frames:arg}:arg;
const c=document.querySelector('#terrain'), tick=()=>new Promise(r=>requestAnimationFrame(r));
const out={}, startX=c.clientWidth<450?180:450;
for(const part of ['turn','pan','zoom']){
 const stats=[];
 if(overview) {
   document.querySelector('#home3').click();
   await tick();
   await new Promise(r=>setTimeout(r,250));
 }
 await tick();
 let prev=performance.now();
 c.setPointerCapture=()=>{};
 c.onpointerdown({pointerId:1,button:0,offsetX:startX,offsetY:350});
 for(let j=1;j<=frames;j++){
  window.sample=null;
  // Keep the camera in the room on long traces and reverse before saturating zoom.
  const wave=overview?8:16, i=frames<=16?j:wave-Math.abs(j%(2*wave)-wave);
  if(part==='zoom') c.onwheel({preventDefault(){},deltaY:(frames<=16?j<=frames/2:(j-1)%(wave*2)<wave)?-45:45,offsetX:startX+20,offsetY:310});
  else c.onpointermove({pointerId:1,buttons:1,shiftKey:part==='pan',offsetX:startX+i*7,offsetY:350+i*2});
  await tick();
  const now=performance.now();
  if(!window.sample)throw Error('frame not painted');
  stats.push([...window.sample,now-prev,...window.pose()]);
  prev=now;
 }
 c.onpointercancel({pointerId:1});
 out[part]=stats;
}
return out;
}
"""


def set_notes(page, tier, count, all_layers=False):
    page.evaluate(
        """async ([tier, count, allLayers]) => {
           const {atlasState, enabled}=await import('./src/ui.js');
           const {poi}=await import('./src/catalog.js');
           if (allLayers) {
             // Groups 19 and 20 require a running game.
             for (let j=0;j<24;j++) if (j!==19 && j!==20) enabled.add(j);
             document.getElementById('groups').dispatchEvent(new Event('change'));
           }
           atlasState.notes=Array.from({length:count},(_,i)=>{
             const row=poi[tier][Math.floor(i*poi[tier].length/count)];
             return [tier,row[1],row[2],'Mark '+i];
           });
        }""",
        [tier, count, all_layers],
    )


def check_badges(page, tier):
    """Record all hit targets, including order, row data, callouts and personal notes."""
    set_notes(page, tier, 500, all_layers=True)
    page.evaluate('() => {window.noteCosts = [];}')
    page.click('#openRelief')
    for control in ['goal3', 'home3', 'top3']:
        page.click('#' + control)
        page.wait_for_timeout(450)
        targets = page.evaluate('() => window.readTargets()')
        assert targets and any(t['items'][0].get('note') for t in targets)
        digest = hashlib.sha256(json.dumps(targets, sort_keys=True).encode()).hexdigest()
        image = page.locator('#terrain').evaluate('canvas => canvas.toDataURL()')
        pixels = hashlib.sha256(image.encode()).hexdigest()
        print(tier + 1, control, len(targets), digest, pixels, flush=True)
    page.click('#home3')
    page.wait_for_timeout(450)
    first = page.evaluate('() => {const first=window.noteCosts[0];window.noteCosts=[];return first;}')
    samples = page.evaluate(SCRIPT, 8)
    costs = page.evaluate('() => window.noteCosts')
    assert len(costs) >= 24
    print(
        tier + 1,
        'notes first',
        round(first, 1),
        'moving p50',
        round(sorted(costs[:24])[11], 1),
        flush=True,
    )
    for column, metric in [(0, 'paint'), (2, 'interval')]:
        values = sorted(row[column] for gesture in samples.values() for row in gesture)
        print(
            tier + 1,
            'overview',
            metric,
            'p50',
            round(values[11], 1),
            'p95',
            round(values[22], 1),
            flush=True,
        )
    page.click('#reliefClose')


def run_matrix(page, tier, count, output):
    set_notes(page, tier, count, all_layers=True)
    page.click('#openRelief')
    shots = []
    for run in range(-1, 5):
        page.click('#iso3')
        page.click('#goal3')
        page.wait_for_timeout(240)
        result = page.evaluate(SCRIPT, 8)
        page.wait_for_timeout(245)
        if run >= 0:
            shots.append(result)
    prefix = output / f'stress-{tier}-{count}'
    page.locator('#terrain').screenshot(path=prefix.with_suffix('.png'))
    prefix.with_suffix('.json').write_text(json.dumps(shots))
    samples = [row for run in shots for part in run.values() for row in part]
    # Nearest-rank percentiles over 5 x 3 x 8 samples for this tier and note count.
    for col, metric in [(0, 'paint'), (2, 'interval')]:
        values = sorted(row[col] for row in samples)
        print(
            tier + 1,
            count,
            metric,
            'p50',
            round(values[59], 1),
            'p95',
            round(values[113], 1),
            flush=True,
        )
    page.click('#reliefClose')


def overview(page, tier, output, frames):
    set_notes(page, tier, 500, all_layers=True)
    page.evaluate('window.firstPaint=null')
    page.click('#openRelief')
    page.wait_for_function('window.firstPaint!=null')
    first = page.evaluate('window.firstPaint')
    page.evaluate(SCRIPT, dict(frames=8, overview=True))
    results = page.evaluate(SCRIPT, dict(frames=frames, overview=True))
    limits = page.evaluate("""async()=>{
      const c=document.querySelector('#terrain'), tick=()=>new Promise(requestAnimationFrame);
      for (const dir of [1,-1]){
        const wheel=async deltaY=>{
          window.sample=null;
          c.onwheel({preventDefault(){},deltaY,offsetX:190,offsetY:250});
          await tick();
          return window.pose()[2];
        };
        const limit=await wheel(dir*15000);
        await new Promise(r=>setTimeout(r,300));
        if(limit!==(dir===1?0.22:160)||await wheel(dir*12)!==limit||window.sample) return false;
        if(await wheel(-dir*12)===limit||!window.sample) return false;
      }
      return true;
    }""")
    assert limits, 'Zoom limit or direction reversal'
    renderer = page.evaluate("""()=>{
      const gl=document.querySelector('#reliefGround')?.getContext('webgl2');
      if (!gl) return 'wasm';
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
    }""")
    print('Renderer', renderer, flush=True)
    print('First paint', first, flush=True)
    for name, samples in results.items():
        for column, metric in [(0, 'paint'), (2, 'interval')]:
            values = sorted(row[column] for row in samples)
            print(
                name,
                metric,
                'p50',
                round(values[(frames - 1) // 2], 2),
                'p95',
                round(values[(frames * 95 - 1) // 100], 2),
                flush=True,
            )
    (output / f'overview-{tier + 1}.json').write_text(
        json.dumps(dict(first=first, renderer=renderer, samples=results))
    )
    page.click('#reliefClose')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path, default=Path('bench-results/relief'))
    parser.add_argument(
        '--headed', action='store_true', help='Use a visible browser window on a desktop'
    )
    parser.add_argument('--frames', type=int, default=16)
    parser.add_argument(
        '--backend',
        choices=('auto', 'wasm', 'webgl2'),
        default='auto',
        help='Force a renderer, allowing software GL only for explicit WebGL runs',
    )
    parser.add_argument(
        '--phone', action='store_true', help='390 x 844 touch viewport with a 3x display scale'
    )
    parser.add_argument('--badges', action='store_true', help='Compare hit targets with 500 notes')
    parser.add_argument('--tiers', default='1234')
    parser.add_argument(
        '--notes', type=int, default=0, help='Place test notes at catalog points per tier'
    )
    parser.add_argument(
        '--matrix',
        action='store_true',
        help='Use all static layers and 0/100/500 notes, with five repeats of eight inputs per gesture',
    )
    parser.add_argument(
        '--overview',
        action='store_true',
        help='Warm up and reset the full tier for each gesture with 500 notes',
    )
    args = parser.parse_args()
    if args.overview and (args.badges or args.matrix or args.notes or args.frames < 2):
        parser.error('--overview uses its own note count and needs at least two frames')
    if args.badges and (args.matrix or args.notes or args.frames != 16):
        parser.error('--badges uses fixed views and note counts')
    if args.matrix and (args.frames != 16 or args.notes):
        parser.error('--matrix has fixed frame and note counts')
    args.output.mkdir(parents=True, exist_ok=True)
    with (
        ThreadingHTTPServer(
            ('127.0.0.1', 0),
            functools.partial(
                Handler, directory=str(args.docs), backend=args.backend, badges=args.badges
            ),
        ) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            headless=not args.headed,
            args=['--enable-unsafe-swiftshader']
            if args.backend == 'webgl2'
            else (
                ['--disable-accelerated-2d-canvas'] if args.badges and args.backend == 'wasm' else []
            ),
        )
        page = browser.new_page(
            viewport={'width': 390, 'height': 844} if args.phone else {'width': 1280, 'height': 800},
            is_mobile=args.phone,
            has_touch=args.phone,
            device_scale_factor=3 if args.phone else 1,
            service_workers='block',
        )
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        page.wait_for_selector('#steps button', state='attached')

        def check_backend():
            selected = page.locator('#terrain').get_attribute('data-renderer') or 'wasm'
            print('Backend', selected, flush=True)
            if args.backend != 'auto':
                assert selected == args.backend, selected

        print('Chromium', browser.version, page.viewport_size, flush=True)
        for n in args.tiers:
            page.select_option('#tier', index=int(n) - 1)
            if args.overview:
                overview(page, int(n) - 1, args.output, args.frames)
                check_backend()
                continue
            if args.badges:
                check_badges(page, int(n) - 1)
                check_backend()
                continue
            if args.matrix:
                for count in (0, 100, 500):
                    run_matrix(page, int(n) - 1, count, args.output)
                    check_backend()
                continue
            if args.notes:
                set_notes(page, int(n) - 1, args.notes)
            page.click('#openRelief')
            page.click('#goal3')
            page.wait_for_timeout(550)
            results = page.evaluate(SCRIPT, args.frames)
            check_backend()
            page.wait_for_timeout(450)
            page.locator('#terrain').screenshot(path=args.output / f'{n}.png')
            page.click('#reliefClose')
            for name, stats in results.items():
                print(
                    n,
                    name,
                    [
                        [
                            round(sorted(r[k] for r in stats)[int((len(stats) - 1) * p)], 1)
                            for p in (0.5, 0.95)
                        ]
                        for k in (0, 2)
                    ],
                    flush=True,
                )
            (args.output / f'{n}.json').write_text(json.dumps(results))
        browser.close()
        server.shutdown()
        assert not errors, errors


if __name__ == '__main__':
    main()
