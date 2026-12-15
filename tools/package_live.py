"""Build the optional companion locally, then package it for local use."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / 'companion' / 'Dargroth.Live.csproj'


WEB = ROOT / 'web'
# Launcher resources are served by the DLL in both modes.
LAUNCHER = frozenset(
    {
        'connect.html',
        'NOTICE.txt',
        'icon.svg',
        'src/connect.js',
        'src/bridge.js',
        'src/language.js',
        'src/locales.js',
        'data/v0.4/ru.json',
    }
)
MAP_FILE = re.compile(
    r'index\.html|src/[a-z0-9_-]+\.(?:js|wasm)|styles/[a-z0-9_-]+\.css|'
    r'data/v0\.4/(?:[a-z0-9_-]+\.json|(?:overview|terrain)-[1-4]\.bin|rooms-[1-4]--?\d+--?\d+\.bin|art/(?:[a-f0-9]{64}|containers-[1-4])\.bin)'
)


def read_resource(root: Path, name: str) -> bytes:
    path = root / name
    if path.resolve() != root.resolve() / name or path.is_symlink() or root.is_symlink():
        raise ValueError('Linked resource: ' + name)
    return path.read_bytes()


def map_manifest() -> bytes:
    names = sorted(
        path.relative_to(WEB).as_posix()
        for directory in ('', 'src', 'styles', 'data/v0.4', 'data/v0.4/art')
        for path in (WEB / directory).iterdir()
        if MAP_FILE.fullmatch(path.relative_to(WEB).as_posix())
    )
    if 'index.html' not in names or 'src/main.js' not in names:
        raise ValueError('Incomplete map')
    return ''.join(
        f'{sha256(read_resource(WEB, name)).hexdigest()}  {name}\n'
        for name in names
        if name not in LAUNCHER
    ).encode('ascii')


def add_map(archive: ZipFile, dll: bytes) -> str:
    prefix = 'UserData/DargrothAtlas/Map/'
    manifest = map_manifest()
    digest = sha256(manifest).hexdigest()
    # The assembly contains the manifest digest as a UTF-16 string. Reject stale prebuilt DLLs.
    if digest.encode('utf-16le') not in dll:
        raise ValueError('Rebuild the DLL with --managed for this map')
    archive.writestr(prefix + 'manifest.sha256', manifest)
    checksums = [f'{digest}  {prefix}manifest.sha256\n']
    for line in manifest.decode('ascii').splitlines():
        expected, name = line.split('  ', 1)
        data = read_resource(WEB, name)
        if sha256(data).hexdigest() != expected:
            raise ValueError('Map changed during packaging: ' + name)
        archive.writestr(prefix + name, data)
        checksums.append(f'{expected}  {prefix}{name}\n')
    return ''.join(checksums)


def build(managed: Path) -> Path:
    for filename in ('Assembly-CSharp.dll', 'UnityEngine.CoreModule.dll'):
        if not (managed / filename).is_file():
            raise FileNotFoundError(managed / filename)
    subprocess.run(
        [
            'dotnet',
            'build',
            '--no-incremental',
            str(PROJECT),
            '-c',
            'Release',
            f'-p:GameManaged={managed.resolve()}',
            f'-p:MapDigest={sha256(map_manifest()).hexdigest()}',
        ],
        check=True,
    )
    return PROJECT.parent / 'bin' / 'Release' / 'net472' / 'Dargroth.Live.dll'


def add_world(archive: ZipFile, world: Path) -> str:
    prefix = 'UserData/DargrothAtlas/World/'
    raw = read_resource(world, 'index.json')
    manifest = json.loads(raw)
    tiers = manifest['tiers']
    if manifest['version'] != 1 or len(tiers) != 4 or not all(tiers):
        raise ValueError('Expected four world tiers')
    hashes = {row[0] for tier in tiers for row in tier}
    for base, detail, _, _ in manifest['surfaces'].values():
        hashes.add(base)
        if detail:
            hashes.add(detail)
    archive.writestr(prefix + 'index.json', raw)
    checksums = [f'{sha256(raw).hexdigest()}  {prefix}index.json\n']
    # Only referenced blobs belong in the package. Tiles and textures are
    # already compressed. Keep peak memory independent of the tier count.
    for key in sorted(hashes):
        if not re.fullmatch('[0-9a-f]{64}', key):
            raise ValueError('Invalid asset ID')
        name = key + '.bin'
        blob = read_resource(world, name)
        if sha256(blob).hexdigest() != key:
            raise ValueError('Corrupt world file ' + name)
        archive.writestr(prefix + name, blob, compress_type=ZIP_STORED)
        checksums.append(f'{key}  {prefix}{name}\n')
    return ''.join(checksums)


def package(dll: Path, output: Path, world: Path | None = None) -> Path:
    version = ElementTree.parse(PROJECT).findtext('.//Version')
    if not version or dll.name != 'Dargroth.Live.dll':
        raise ValueError('Check version and DLL filename')
    payload = dll.read_bytes()
    entries = {
        'Mods/Dargroth.Live.dll': payload,
        'LICENSE': (ROOT / 'LICENSE').read_bytes(),
        'NOTICE.txt': (ROOT / 'web/NOTICE.txt').read_bytes(),
        'README.md': (PROJECT.parent / 'INSTALL.md').read_bytes(),
        'GUIDE.md': (ROOT / 'docs/GUIDE.md').read_bytes(),
        'MECHANICS.md': (ROOT / 'docs/MECHANICS.md').read_bytes(),
    }
    output.mkdir(parents=True, exist_ok=True)
    suffix = '-offline' if world else ''
    dest = output / f'Dargroth-Live-{version}-alpha{suffix}.zip'
    with ZipFile(dest, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
        checksums = ''.join(f'{sha256(data).hexdigest()}  {name}\n' for name, data in entries.items())
        if world:
            checksums += add_map(archive, payload)
            checksums += add_world(archive, world)
        archive.writestr('SHA256.txt', checksums)
    return dest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--managed', type=Path, help='Build using the game Managed folder')
    source.add_argument('--dll', type=Path, help='Package a prebuilt Dargroth.Live.dll')
    parser.add_argument('--output', type=Path, default=ROOT / 'dist')
    parser.add_argument('--world', type=Path, help='Bundle the offline map and World directory')
    args = parser.parse_args()
    dll = args.dll or build(args.managed)
    print(package(dll, args.output, args.world))


if __name__ == '__main__':
    main()
