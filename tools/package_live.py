"""Build the optional companion locally, then package only the distributable files."""

from __future__ import annotations

import argparse
import subprocess
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / 'companion' / 'Dargroth.Live.csproj'


def build(managed: Path) -> Path:
    for filename in ('Assembly-CSharp.dll', 'UnityEngine.CoreModule.dll'):
        if not (managed / filename).is_file():
            raise FileNotFoundError(managed / filename)
    subprocess.run(
        ['dotnet', 'build', str(PROJECT), '-c', 'Release', f'-p:GameManaged={managed.resolve()}'],
        check=True,
    )
    return PROJECT.parent / 'bin' / 'Release' / 'net472' / 'Dargroth.Live.dll'


def package(dll: Path, output: Path) -> Path:
    version = ElementTree.parse(PROJECT).findtext('.//Version')
    if not version or dll.name != 'Dargroth.Live.dll':
        raise ValueError('Check version and DLL filename')
    payload = dll.read_bytes()
    entries = {
        'Mods/Dargroth.Live.dll': payload,
        'README.md': (PROJECT.parent / 'INSTALL.md').read_bytes(),
        'GUIDE.md': (ROOT / 'GUIDE.md').read_bytes(),
        'MECHANICS.md': (ROOT / 'MECHANICS.md').read_bytes(),
        'SHA256.txt': f'{sha256(payload).hexdigest()}  Mods/Dargroth.Live.dll\n'.encode(),
    }
    output.mkdir(parents=True, exist_ok=True)
    dest = output / f'Dargroth-Live-{version}-alpha.zip'
    with ZipFile(dest, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return dest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--managed', type=Path, help='Build using the game Managed folder')
    source.add_argument('--dll', type=Path, help='Package a prebuilt Dargroth.Live.dll')
    parser.add_argument('--output', type=Path, default=ROOT / 'dist')
    args = parser.parse_args()
    print(package(args.dll or build(args.managed), args.output))


if __name__ == '__main__':
    main()
