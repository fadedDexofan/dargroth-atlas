"""Refresh the offline worker after replacing data in a private map copy."""

import json
import re
from base64 import b64encode
from hashlib import sha256
from pathlib import Path

HEADER = "'use strict';\nconst atlasInstall = "


def _header(namespace, files):
    # Match tools/build-web.ts, including the order used by JSON.stringify.
    files = dict(sorted(files.items()))
    revision = sha256(json.dumps(files, separators=(',', ':')).encode('ascii')).hexdigest()
    install = dict(namespace=namespace, revision=revision, files=files)
    return HEADER + json.dumps(install, separators=(',', ':')) + ';\n'


def refresh_worker(web: Path, rooms=()):
    worker = web / 'sw.js'
    source = worker.read_bytes().decode()
    payload, _, body = source.removeprefix(HEADER).partition(';\n')
    install = json.loads(payload)
    private = 'dargroth-precise' if rooms else 'dargroth-private'
    # The exact round trip also rejects duplicate keys and stale revisions.
    if (
        not isinstance(install, dict)
        or install.get('namespace') not in ('dargroth', private)
        or not isinstance(files := install.get('files'), dict)
        or not all(
            isinstance(v, str) and re.fullmatch(r'sha256-[A-Za-z0-9+/]{43}=', v) for v in files.values()
        )
        or source != _header(install['namespace'], files) + body
    ):
        raise ValueError('Invalid offline manifest. Rebuild the site before copying it.')
    for path in (web / 'data/v0.4/art.json', *rooms):
        name = path.relative_to(web).as_posix()
        if name not in files:
            raise ValueError('Missing offline entry: ' + name)
        files[name] = 'sha256-' + b64encode(sha256(path.read_bytes()).digest()).decode('ascii')
    worker.write_bytes((_header(private, files) + body).encode())
