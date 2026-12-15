"""Load self-contained TypeScript functions for Playwright without timing Node startup."""

import json
import subprocess
from functools import cache, partial
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@cache
def _scripts(module: str) -> dict[str, str]:
    return json.loads(subprocess.check_output(['node', 'bench/browser-scripts.ts', module], cwd=ROOT))


def script(module: str, name: str) -> str:
    """Return a function expression for evaluate() or wait_for_function()."""
    return _scripts(module)[name]


class _Site(SimpleHTTPRequestHandler):
    def __init__(self, *args, modules, **kwargs):
        self.modules = modules
        super().__init__(*args, **kwargs)

    def log_message(self, *args):
        pass

    def do_GET(self):
        body = self.modules.get(Path(self.translate_path(self.path)))
        if body is None:
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def instrumented_site(directory: Path, suite: str, *options: str):
    """Prepare a fixed set of modules before serving the benchmark site."""
    root = directory.resolve()
    sources = json.loads(
        subprocess.check_output(['node', 'bench/instrumentation.ts', root, suite, *options], cwd=ROOT)
    )
    modules = {root / 'src' / name: source.encode() for name, source in sources.items()}
    return partial(_Site, directory=str(root), modules=modules)
