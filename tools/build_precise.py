# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3"]
# ///
"""Build an offline map outside the repository from a player's own exports."""

import argparse
import gzip
import json
import shutil
import struct
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from build_explorer import surfaces
from build_survey import ROOT
from private_cache import refresh_worker

REPO = ROOT.parents[2]
SIDE = 32


def encode(kind, triangles):
    """Intern only identical float32 positions. Preserve face order and winding."""
    xyz = np.ascontiguousarray(triangles, dtype='<f4').reshape(-1, 3)
    if not np.isfinite(xyz).all():
        raise ValueError('Invalid geometry')
    _, ids, indices = np.unique(xyz.view('V12').ravel(), return_index=True, return_inverse=True)
    if len(ids) > 65535:
        mid = len(triangles) // 2
        yield from encode(kind, triangles[:mid])
        yield from encode(kind, triangles[mid:])
        return
    verts = xyz[ids]
    faces = indices.astype('<u2')
    if not np.array_equal(verts[faces], xyz):
        raise ValueError('Geometry changed during packing')
    yield (
        struct.pack('<ihHI', 0, kind, len(ids), len(triangles))
        + verts.tobytes()
        + faces.tobytes()
        + bytes((len(triangles) % 2) * 2)
    )


def pack(folder, out, tier):
    # Spool to disk to bound peak RAM on the library tier.
    with TemporaryDirectory() as temp:
        blocks = defaultdict(set)
        expected = written = 0
        for k, triangles in surfaces(folder, tier, precise=True):
            expected += len(triangles)
            centres = triangles.mean(axis=1)
            cells = np.floor(centres[:, [0, 2]] / 8).astype('int32')
            keys = cells[:, 0].astype('int64') * 65536 + cells[:, 1]
            order = np.argsort(keys, kind='stable')
            for part in np.split(order, np.flatnonzero(np.diff(keys[order])) + 1):
                if not len(part):
                    continue
                x, z = map(int, cells[part[0]])
                path = Path(temp) / f'{x}_{z}_{k}'
                with path.open('ab') as stream:
                    stream.write(triangles[part].tobytes())
                blocks[x // 4, z // 4].add((k, path))
        files = []
        for (x, z), parts in sorted(blocks.items()):
            name = f'rooms-{tier}-{x}-{z}.bin'
            with (
                (out / name).open('wb') as file,
                gzip.GzipFile(filename='', mode='wb', fileobj=file, compresslevel=3, mtime=0) as dest,
            ):
                dest.write(b'ATX2' + struct.pack('<I', tier))
                for k, path in sorted(parts):
                    tri = np.fromfile(path, dtype='<f4').reshape(-1, 3, 3)
                    written += len(tri)
                    for batch in encode(k, tri):
                        dest.write(batch)
                    path.unlink()
            files.append([name, x * SIDE, z * SIDE, (out / name).stat().st_size, SIDE])
        if written != expected or not files:
            raise ValueError('Incomplete tier')
        manifest = out / f'rooms-{tier}.json'
        manifest.write_text(json.dumps(files, separators=(',', ':')) + '\n')
        print(
            tier,
            written,
            'triangles,',
            len(files),
            'packs,',
            sum(f[3] for f in files),
            'bytes',
            flush=True,
        )
        return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(REPO) or args.output.exists():
        parser.error('Choose a new folder outside the repository.')
    shutil.copytree(REPO / 'web', args.output / 'web', ignore=shutil.ignore_patterns('rooms-*'))
    shutil.copy(REPO / 'docs/GUIDE.md', args.output)
    shutil.copy(REPO / 'start.py', args.output)
    web = args.output / 'web'
    data = web / 'data/v0.4'
    rooms = [pack(args.folder, data, tier) for tier in range(1, 5)]
    # The bundled world would otherwise take precedence over the new tiles.
    path = data / 'art.json'
    art = json.loads(path.read_bytes())
    art['world'] = False
    path.write_bytes((json.dumps(art, separators=(',', ':')) + '\n').encode())
    refresh_worker(web, rooms)


if __name__ == '__main__':
    main()
