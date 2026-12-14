"""Run the same Chromium workload against a checkout or a Precise directory."""

from __future__ import annotations

import argparse
import functools
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
STAGES = {
    'markers.js': ['visible', 'dots'],
    'interiors.js': ['paintPoints'],
    'floor.js': ['paintInteriors'],
    'map.js': ['paint', 'paintFloor'],
    'dungeon.js': ['draw'],
    'explore.js': ['frame'],
}


def instrument(source: str, filename: str) -> str:
    for name in STAGES.get(filename, []):
        prefix = f'function {name}('
        if source.count(prefix) != 1:
            raise ValueError(f'Check probe for {filename} {name}')
        source = source.replace(
            prefix,
            f"""function {name}(...args) {{
          const start=performance.now();
          try {{return timed_{name}(...args)}} finally {{
            const log=globalThis.bench;
            if(log)log['{name}']=(log['{name}']||0)+performance.now()-start;
          }}
        }}
        function timed_{name}(""",
        )
    return source


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.name not in STAGES:
            return super().do_GET()
        content = instrument(path.read_text(), path.name).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('2d', '3d'))
    parser.add_argument('--root', type=Path, default=HERE.parent)
    parser.add_argument('--output', type=Path, default=Path('bench-results'))
    parser.add_argument('--tiers', default='1234')
    parser.add_argument('--size', default='1920x1080')
    parser.add_argument('--runs', type=int, default=5)
    parser.add_argument('--frames', type=int, default=120)
    parser.add_argument('--software', action='store_true')
    parser.add_argument('--headed', action='store_true')
    parser.add_argument('--trace', action='store_true')
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--extra-layers', action='store_true')
    args = parser.parse_args()
    if args.live and (args.trace or len(args.tiers) != 1):
        parser.error('Select a single --tiers value and disable traces for Live runs')
    if args.runs < 1 or args.frames < 1 or not args.tiers or not set(args.tiers) <= set('1234'):
        parser.error('Use positive sample sizes and tiers from 1 to 4')
    width, height = map(int, args.size.split('x'))
    output = args.output
    output.mkdir(parents=True, exist_ok=True)
    for name in STAGES:
        if name == 'floor.js' and not (args.root / 'web/src/floor.js').exists():
            continue
        instrument((args.root / 'web/src' / name).read_text(), name)
    handler = functools.partial(Handler, directory=str(args.root / 'web'))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            headless=not args.headed,
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                *(['--disable-accelerated-2d-canvas'] if args.mode == '2d' else []),
            ]
            if args.software
            else [],
        )
        mode = args.mode
        for n in args.tiers:
            path = output / f'{mode}-{n}'
            context = browser.new_context(
                viewport={'width': width, 'height': height}, service_workers='block'
            )
            page = context.new_page()
            page.set_default_timeout(180000)
            errors = []
            page.on('pageerror', lambda e, log=errors: log.append(str(e)))
            page.add_init_script(path=HERE / 'probe.js')
            if args.trace:
                browser.start_tracing(page=page, path=str(path) + '.trace.json', screenshots=False)
            page.goto(
                'http://127.0.0.1:19747/' if args.live else f'http://127.0.0.1:{server.server_port}/'
            )
            page.wait_for_selector('#steps button', state='attached')
            page.select_option('#tier', index=int(n) - 1)
            options = [mode, int(n) - 1, args.runs, args.frames, args.extra_layers, args.live]
            report = page.evaluate('args=>runBench(...args)', options)
            if args.trace:
                browser.stop_tracing()
            if not args.live:
                page.screenshot(path=str(path) + '.png')
            report.update(
                title=page.title(),
                size=args.size,
                mode=mode,
                tier=int(n),
                errors=errors,
                browser=browser.version,
                live=args.live,
                extra_layers=args.extra_layers,
                software=args.software,
            )
            path.with_suffix('.json').write_text(json.dumps(report, indent=2))
            print(path, report['summary'], errors, flush=True)
            context.close()
            if mode == '2d' and not args.live:
                if not {'paintFloor', 'layout'} <= report['summary'].keys():
                    raise RuntimeError('No instrumented floor and marker draws in measured frames')
            if mode == '3d' and not report.get('submitted'):
                raise RuntimeError('No WebGL draws in measured frames')
            if errors:
                raise RuntimeError(errors)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
