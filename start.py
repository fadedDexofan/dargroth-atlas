"""Run the standalone Atlas with a stable loopback origin. No third-party modules."""

import shutil
import webbrowser
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class AtlasHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path not in {f'/local/containers-{tier}.bin' for tier in range(1, 5)}:
            return super().do_GET()
        if (
            self.headers.get('X-Atlas-Local') != '1'
            or self.headers.get('Host') != f'127.0.0.1:{self.server.server_port}'
        ):
            self.send_error(403)
            return
        path = Path.home() / '.dargroth-atlas' / 'v0.4' / self.path.rsplit('/', 1)[1]
        if not path.is_file():
            self.send_response(204)
            self.end_headers()
            return
        with path.open('rb') as src:
            self.send_response(200)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
            self.end_headers()
            shutil.copyfileobj(src, self.wfile)


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--port', default=8080, type=int)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent / 'web'
    entry_points = [
        'index.html',
        'sw.js',
        'src/main.js',
        'src/connect.js',
        'src/three.js',
        'src/layout.wasm',
    ]
    source = root.parent / 'src'
    if source.is_dir():
        entry_points.extend(
            f'src/{path.stem}.js' for path in source.glob('*.ts') if not path.name.endswith('.d.ts')
        )
    missing = next((name for name in entry_points if not (root / name).is_file()), None)
    if missing:
        if source.is_dir():
            parser.error(
                f'Missing web/{missing}. From the repository root, run '
                'npm ci --ignore-scripts and then npm run build. Restart start.py afterwards.'
            )
        parser.error(f'Missing web/{missing}. Extract the complete Atlas package and try again.')
    handler = partial(AtlasHandler, directory=str(root))
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), handler)
    except OSError as error:
        parser.error(f'{error}. Try another port with --port 8081.')
    with server:
        url = f'http://127.0.0.1:{server.server_port}/'
        print(f'Dargroth Atlas  {url}   [Ctrl+C to stop]', flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
