"""Check what accompanies the mod without using game files."""

import json
import sys
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from package_live import LAUNCHER, WEB, map_manifest, package

ROOT = Path(__file__).resolve().parents[1]

if __name__ == '__main__':
    with TemporaryDirectory() as directory:
        folder = Path(directory)
        dll = folder / 'Dargroth.Live.dll'
        dll.write_bytes(b'test payload')
        (folder / 'Assembly-CSharp.dll').write_bytes(b'private')
        with ZipFile(package(dll, folder)) as archive:
            assert not any(path.startswith('UserData/') for path in archive.namelist())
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

        inventory = set()
        for row in map_manifest().decode().splitlines():
            digest, name = row.split('  ', 1)
            assert digest == sha256((WEB / name).read_bytes()).hexdigest()
            inventory.add(name)
        assert not inventory.intersection(LAUNCHER)
        assert inventory | LAUNCHER == {
            path.relative_to(WEB).as_posix()
            for path in WEB.rglob('*')
            if path.is_file()
            and not path.is_relative_to(WEB / 'data/v0.4/world')
            and path.name != 'three.d.ts'
            and path.name not in ('.nojekyll', 'sw.js', '.DS_Store')
        }

        # Tiny synthetic map and world. The same DLL accompanies both packages.
        site = folder / 'web'
        for name in ('src', 'styles', 'data/v0.4/art'):
            (site / name).mkdir(parents=True)
        (site / 'src/main.js').write_bytes(b'module')
        (site / 'index.html').write_bytes(b'map')
        key = sha256(b'tile').hexdigest()
        (folder / (key + '.bin')).write_bytes(b'tile')
        world = {'version': 1, 'tiers': [[[key]]] * 4, 'surfaces': {}}
        (folder / 'index.json').write_text(json.dumps(world))
        with patch('package_live.WEB', site):
            manifest = map_manifest()
            dll.write_bytes(sha256(manifest).hexdigest().encode('utf-16le'))
            small = package(dll, folder)
            full = package(dll, folder, folder)
            assert small != full
            with ZipFile(small) as online, ZipFile(full) as offline:
                name = 'Mods/Dargroth.Live.dll'
                assert online.read(name) == offline.read(name) == dll.read_bytes()
                assert offline.read('UserData/DargrothAtlas/Map/manifest.sha256') == manifest
                assert offline.read('UserData/DargrothAtlas/Map/index.html') == b'map'
                assert offline.read('UserData/DargrothAtlas/World/' + key + '.bin') == b'tile'
                assert all('Assembly-CSharp' not in entry for entry in offline.namelist())
                for line in offline.read('SHA256.txt').decode().splitlines():
                    digest, name = line.split('  ', 1)
                    assert sha256(offline.read(name)).hexdigest() == digest
            (site / 'index.html').write_bytes(b'different')
            try:
                package(dll, folder, folder)
            except ValueError as error:
                assert 'Rebuild' in str(error)
            else:
                raise AssertionError('Mismatched DLL and map accepted')
