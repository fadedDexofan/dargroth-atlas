"""Check what accompanies the mod without using game files."""

import json
import subprocess
import sys
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from package_live import LAUNCHER, WEB, main, map_manifest, package, sidecar, verify_public, version
from private_cache import refresh_worker

ROOT = Path(__file__).resolve().parents[1]


def check_private_worker(web):
    public = (WEB / 'sw.js').read_text(encoding='utf-8')
    strict, header, body = public.split('\n', 2)
    assert strict == "'use strict';"
    expected = json.loads(header.removeprefix('const atlasInstall = ').removesuffix(';'))
    assert expected['namespace'] == 'dargroth'
    worker = web / 'sw.js'
    data = web / 'data/v0.4'
    data.mkdir(parents=True)
    rooms = [data / f'rooms-{tier}.json' for tier in range(1, 5)]
    for prefix, changed in [('private', []), ('precise', rooms)]:
        worker.write_text(public, encoding='utf-8')
        manifest = expected['files'].copy()
        for path in [data / 'art.json', *changed]:
            path.write_bytes(json.dumps([path.name]).encode())
            digest = b64encode(sha256(path.read_bytes()).digest()).decode('ascii')
            manifest[path.relative_to(web).as_posix()] = 'sha256-' + digest
        refresh_worker(web, changed)
        result = worker.read_text(encoding='utf-8')
        first, line, rest = result.split('\n', 2)
        assert first == strict and rest == body
        install = json.loads(line.removeprefix('const atlasInstall = ').removesuffix(';'))
        revision = sha256(json.dumps(manifest, separators=(',', ':')).encode()).hexdigest()
        assert install == dict(namespace=f'dargroth-{prefix}', revision=revision, files=manifest)
        refresh_worker(web, changed)
        assert worker.read_text(encoding='utf-8') == result

    for invalid in (
        public.replace(expected['revision'], '0' * 64),
        public.replace('"files":{', '"files":{"./":"duplicate",'),
    ):
        worker.write_text(invalid, encoding='utf-8')
        try:
            refresh_worker(web)
        except ValueError:
            assert worker.read_text(encoding='utf-8') == invalid
        else:
            raise AssertionError('Accepted a corrupt offline manifest')


if __name__ == '__main__':
    assert 'data/v0.4/connect-ru.json' in LAUNCHER
    assert 'data/v0.4/ru.json' not in LAUNCHER
    with TemporaryDirectory() as directory:
        folder = Path(directory)
        check_private_worker(folder / 'private-web')
        # Updating only the website must not rename an existing DLL or its ZIP.
        release = version()
        (folder / 'package.json').write_text(json.dumps({'version': '9.9.9'}))
        with patch('package_live.ROOT', folder):
            assert version() == release
        project = folder / 'Dargroth.Live.csproj'
        for invalid in ('wrong', '2.3', '99.4.1'):
            project.write_text(f'<Project><Version>{invalid}</Version></Project>')
            (folder / 'INSTALL.md').write_text(f'# Dargroth Live {release}\n')
            with patch('package_live.PROJECT', project):
                try:
                    version()
                except ValueError:
                    pass
                else:
                    raise AssertionError('Mismatched Live release accepted')
        # GitHub generates separate source archives even when we attach only a mod.
        source = folder / 'sources.zip'
        subprocess.run(
            ['git', 'archive', '--format=zip', '--worktree-attributes', '-o', str(source), 'HEAD'],
            cwd=ROOT,
            check=True,
        )
        with ZipFile(source) as archive:
            paths = {p for p in archive.namelist() if not p.endswith('/')}
            assert 'companion/Atlas.cs' in paths
            assert {p for p in paths if p.startswith('web/data/')} == {'web/data/v0.4/connect-ru.json'}
            assert not any(p.lower().endswith(('.png', '.webp', '.dll', '.bin')) for p in paths)
        dll = folder / 'Dargroth.Live.dll'
        dll.write_bytes(b'test payload')
        (folder / 'Assembly-CSharp.dll').write_bytes(b'private')
        with ZipFile(package(dll, folder)) as archive:
            assert not any(path.startswith('UserData/') for path in archive.namelist())
            assert sorted(archive.namelist()) == [
                'LICENSE',
                'Mods/Dargroth.Live.dll',
                'NOTICE.txt',
                'README.md',
                'SHA256.txt',
            ]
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

        # The DLL auditor has its own PE fixtures. Keep these ZIP tests independent of .NET.
        original = package(dll, folder)
        with patch('package_live.audit_dll') as audit:
            verify_public(original)
            audit.assert_called_once_with(dll.read_bytes())
            with ZipFile(original) as archive:
                entries = {name: archive.read(name) for name in archive.namelist()}
            for changed in (
                'Mods/Dargroth.Live.dll',
                'README.md',
                'SHA256.txt',
                'Assembly-CSharp.dll',
                'UserData/DargrothAtlas/Map/index.html',
            ):
                with ZipFile(folder / 'invalid.zip', 'w') as altered:
                    for name, data in {**entries, changed: b'unexpected'}.items():
                        altered.writestr(name, data)
                try:
                    verify_public(folder / 'invalid.zip')
                except ValueError:
                    pass
                else:
                    raise AssertionError('Invalid public archive accepted: ' + changed)
            assert audit.call_count == 1
        assert original.read_bytes() == package(dll, folder / 'copy').read_bytes()
        with (
            patch('package_live.audit_dll'),
            patch.object(sys, 'argv', ['package_live', '--verify', str(original)]),
        ):
            checksum = original.with_suffix('.zip.sha256')
            checksum.write_bytes(sidecar(original))
            main()
            checksum.write_bytes(b'not this ZIP')
            try:
                main()
            except ValueError as error:
                assert 'SHA-256' in str(error)
            else:
                raise AssertionError('Accepted a different ZIP checksum')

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
        (site / 'data/v0.4/ru.json').write_bytes(b'{}')
        (site / 'NOTICE.txt').write_bytes((WEB / 'NOTICE.txt').read_bytes())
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
                for guide in ('GUIDE.md', 'MECHANICS.md'):
                    assert offline.read(guide) == (ROOT / 'docs' / guide).read_bytes()
                assert offline.read('UserData/DargrothAtlas/Map/data/v0.4/ru.json') == b'{}'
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
