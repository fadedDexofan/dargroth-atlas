"""Check what accompanies the mod without using game files."""

import sys
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from package_live import package

ROOT = Path(__file__).resolve().parents[1]

if __name__ == '__main__':
    with TemporaryDirectory() as directory:
        folder = Path(directory)
        dll = folder / 'Dargroth.Live.dll'
        dll.write_bytes(b'test payload')
        (folder / 'Assembly-CSharp.dll').write_bytes(b'private')
        with ZipFile(package(dll, folder, web_only=True)) as web:
            assert web.filename.endswith('-web.zip')
            assert not any(path.startswith('UserData/') for path in web.namelist())
        try:
            package(dll, folder, folder, web_only=True)
        except ValueError:
            pass
        else:
            raise AssertionError('World data accepted for the web edition')
        with ZipFile(package(dll, folder)) as archive:
            assert archive.read('LICENSE') == (ROOT / 'LICENSE').read_bytes()
            notice = archive.read('NOTICE.txt')
            assert notice == (ROOT / 'web/NOTICE.txt').read_bytes()
            assert archive.read('LICENSE') in notice
            for name in (b'Spark in the Dark', b'Three.js', b'num-traits', b'Rust standard library'):
                assert name in notice
            assert [n for n in archive.namelist() if n.endswith('.dll')] == ['Mods/Dargroth.Live.dll']
            expected = {
                name: sha256(archive.read(name)).hexdigest()
                for name in archive.namelist()
                if name != 'SHA256.txt'
            }
            lines = archive.read('SHA256.txt').decode().splitlines()
            assert {name: digest for digest, name in (s.split('  ', 1) for s in lines)} == expected
