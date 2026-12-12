"""Exporter errors must not ask people to post proprietary game archives."""

import subprocess
import sys
import tempfile
from pathlib import Path

with tempfile.TemporaryDirectory() as temp:
    (Path(temp) / 'globalgamemanagers.assets').touch()
    p = subprocess.run(
        [
            sys.executable,
            'tools/sid_export.py',
            '--data',
            temp,
            '--out',
            temp,
            '--lite',
            '--tier',
            '1',
        ],
        check=False,
        capture_output=True,
        text=True,
    )
    print(p.stderr)
    assert (
        p.returncode != 0
        and 'не создана' in p.stderr
        and 'Пришли готовые ZIP' not in p.stderr
    )
