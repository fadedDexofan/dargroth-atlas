"""Build and verify the public Live mod or assemble a private offline copy."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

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
        'data/v0.4/connect-ru.json',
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
        if (WEB / directory).is_dir()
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
    if not (WEB / 'data/v0.4/ru.json').is_file():
        raise ValueError('The offline map needs a full Git checkout with game data')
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


def version() -> str:
    release = ElementTree.parse(PROJECT).findtext('.//Version')
    if not release or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', release):
        raise ValueError('Expected a three-part Live version')
    guide = (PROJECT.parent / 'INSTALL.md').read_text(encoding='utf8')
    if not guide.startswith(f'# Dargroth Live {release}\n'):
        raise ValueError('Live project and installation instructions must match')
    return release


def public_files() -> dict[str, bytes]:
    return {
        'LICENSE': (ROOT / 'LICENSE').read_bytes(),
        'NOTICE.txt': (WEB / 'NOTICE.txt').read_bytes(),
        'README.md': (PROJECT.parent / 'INSTALL.md').read_bytes(),
    }


DLL = 'Mods/Dargroth.Live.dll'


def audit_dll(payload: bytes) -> None:
    # Inspect metadata and every embedded resource. No game assemblies are loaded.
    subprocess.run(
        [
            'dotnet',
            'run',
            '--project',
            str(ROOT / 'tests/live-package'),
            '-c',
            'Release',
            '--',
            '-',
            version(),
            str(WEB),
        ],
        input=payload,
        check=True,
    )


def checksums(entries: dict[str, bytes]) -> str:
    return ''.join(f'{sha256(data).hexdigest()}  {name}\n' for name, data in entries.items())


def sidecar(path: Path) -> bytes:
    return f'{sha256(path.read_bytes()).hexdigest()}  {path.name}\n'.encode('ascii')


def verify_public(path: Path) -> None:
    docs = public_files()
    with ZipFile(path) as archive:
        if sorted(archive.namelist()) != sorted([DLL, *docs, 'SHA256.txt']):
            raise ValueError('Unexpected or missing public ZIP entry')
        if any(file.file_size > 1024 * 1024 for file in archive.infolist()):
            raise ValueError('Unexpectedly large public ZIP entry')
        payload = archive.read(DLL)
        for name, data in docs.items():
            if archive.read(name) != data:
                raise ValueError(f'Mismatched release document: {name}')
        if archive.read('SHA256.txt') != checksums({DLL: payload, **docs}).encode('ascii'):
            raise ValueError('Public ZIP checksum mismatch')
        audit_dll(payload)


def write(archive: ZipFile, name: str, data: bytes) -> None:
    # A second build of the same mod should not differ due to a ZIP timestamp.
    entry = ZipInfo(name)
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)


def package(dll: Path, output: Path, world: Path | None = None) -> Path:
    if dll.name != 'Dargroth.Live.dll':
        raise ValueError('Check DLL filename')
    payload = dll.read_bytes()
    entries = {DLL: payload, **public_files()}
    if world:
        for name in ('GUIDE.md', 'MECHANICS.md'):
            entries[name] = (ROOT / 'docs' / name).read_bytes()
    output.mkdir(parents=True, exist_ok=True)
    suffix = '-offline' if world else ''
    dest = output / f'Dargroth-Live-{version()}-alpha{suffix}.zip'
    with ZipFile(dest, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, content in entries.items():
            write(archive, name, content)
        manifest = checksums(entries)
        if world:
            manifest += add_map(archive, payload)
            manifest += add_world(archive, world)
        write(archive, 'SHA256.txt', manifest.encode('ascii'))
    return dest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--managed', type=Path, help='Build using the game Managed folder')
    source.add_argument('--dll', type=Path, help='Package a prebuilt Dargroth.Live.dll')
    source.add_argument('--verify', type=Path, help='Verify a public ZIP against the built checkout')
    parser.add_argument('--output', type=Path, default=ROOT / 'dist')
    parser.add_argument('--world', type=Path, help='Bundle the private offline map and World directory')
    args = parser.parse_args()
    if args.verify:
        if args.world:
            parser.error('--verify only accepts the standalone mod')
        verify_public(args.verify)
        checksum = args.verify.with_suffix('.zip.sha256')
        if checksum.exists() and checksum.read_bytes() != sidecar(args.verify):
            raise ValueError('Public ZIP SHA-256 mismatch')
        print('Verified', args.verify)
        return
    dll = args.dll or build(args.managed)
    if args.world:
        audit_dll(dll.read_bytes())
    archive = package(dll, args.output, args.world)
    if not args.world:
        verify_public(archive)
        archive.with_suffix('.zip.sha256').write_bytes(sidecar(archive))
    print(archive)


if __name__ == '__main__':
    main()
