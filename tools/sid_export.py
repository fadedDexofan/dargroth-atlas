# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["UnityPy==1.25.4", "numpy>=1.26,<3"]
# ///
"""Read-only Spark in the Dark 0.4 scene export for Atlas. No save files."""

from __future__ import annotations

import argparse
import collections
import gc
import hashlib
import json
import mmap
import re
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Iterator

INDEX_VERSION = 2
NATIVE_LIGHT = 108

Point = tuple[float, float, float]
Face = list[Point]


def tiles(path: Path) -> Iterator[list[Face]]:
    # Unity's little-endian DNAV v16 tile has a 72-byte header, float3
    # vertices and 32-byte polygons with up to six unsigned short indices.
    if not path.is_file() or path.stat().st_size == 0:
        return
    with path.open('rb') as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as buf:
        cursor = 0
        while True:
            p = buf.find(b'VAND\x10\x00\x00\x00', cursor)
            if p < 0 or p + 72 > len(buf):
                break
            cursor = p + 8
            nf, nv = struct.unpack_from('<ii', buf, p + 20)
            base = p + 72 + nv * 12
            if not (1 <= nf <= 65535 and 3 <= nv <= 65535 and base + 32 * nf <= len(buf)):
                continue
            faces = []
            for i in range(nf):
                offset = base + 32 * i
                n = buf[offset + 28]
                if not 3 <= n <= 6:
                    break
                ids = struct.unpack_from(f'<{n}H', buf, offset)
                if max(ids) >= nv:
                    break
                face = [struct.unpack_from('<fff', buf, p + 72 + 12 * j) for j in ids]
                if not all(abs(v) < 1e6 for pt in face for v in pt):
                    break
                faces.append(face)
            else:
                yield faces


def objects(path: Path) -> Iterator[tuple[int, int, bytes]]:
    with path.open('rb') as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as b:
        if int.from_bytes(b[8:12], 'big') != 22:
            raise ValueError(f'Unexpected Unity file format: {path}')
        d = int.from_bytes(b[32:40], 'big')
        i = b.find(b'\0', 48) + 6
        if b[i - 1]:
            raise ValueError('Unexpected type tree')
        types = []
        n = struct.unpack_from('<I', b, i)[0]
        i += 4
        for _ in range(n):
            t = struct.unpack_from('<i', b, i)[0]
            types.append(t)
            i += 39 if t == 114 else 23
        n = struct.unpack_from('<I', b, i)[0]
        i = (i + 7) & ~3
        for _ in range(n):
            k, o, length, t = struct.unpack_from('<qqii', b, i)
            i += 24
            typ = types[t]
            if typ in (1, 4, NATIVE_LIGHT, 114, 115, 224):
                yield k, typ, b[d + o : d + o + length]


def num(b: bytes, i: int = 0) -> int:
    return struct.unpack_from('<i', b, i)[0]


if '--lite' not in sys.argv and '--help' not in sys.argv:
    try:
        import numpy as np
        import UnityPy
        from UnityPy.helpers.MeshHelper import MeshHandler
    except ImportError:
        if __name__ == '__main__':
            sys.exit('For 3D, use uv run --python 3.12. Use --lite to run without dependencies.')


def exact(root: Path, idx: int, out: Path) -> None:
    scripts = {
        k: b[4 : 4 + num(b)].decode('utf8', 'replace')
        for k, t, b in objects(root / 'globalgamemanagers.assets')
        if t == 115
    }
    counts = collections.Counter()
    files = [root / f'sharedassets{idx}.assets', root / f'level{idx}']
    origin = None
    names = {}
    transforms = {}
    components = collections.defaultdict(list)
    fields = re.compile(
        r'Action$|Trigger$|Location$|Portal|Transition|'
        r'^(?:Book|Note|Key|Lock|Memory|ChestFilling|Container|LevelManager|CreatureSpawnPoint|'
        r'Switch|GrillConstruction|MechanicBridge|OpenHiddenDoor|StonePressurePlate|GreatBell|'
        r'SteelGate|SleepingPlace|HiddenDoor|Artifact|Pedestal|ObjectInteraction|SaveableObject|'
        r'Trap|Door|Bridge|Lamp|Altar|BatteryBox|HeroStatue|NextLevel|MapPoint|SecretRoom|Room|'
        r'Quest|StaticLightPoint|CortStatueLightStone|CortStatueLibraryController|HolyBeacon|'
        r'HeroesSunActivator|Bonfire|BonfireFlicker|LiftController|EnergyCore|ThreeHeadedStatueController)$'
    )
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=4) as z:
        with z.open('nav.xyz', 'w') as f:
            for src in files:
                for tile in tiles(src):
                    counts['tiles'] += 1
                    f.write(struct.pack('<BI', int(src == files[1]), len(tile)))
                    for face in tile:
                        counts['polygons'] += 1
                        f.write(bytes([len(face)]))
                        for x, y, v in face:
                            f.write(struct.pack('<fff', x, y, v))
                            if src == files[0]:
                                if not origin:
                                    origin = [x - 2, v + 2]
                                origin = [min(origin[0], x - 2), max(origin[1], v + 2)]
        with z.open('links.bin', 'w') as f:
            for k, t, b in objects(files[1]):
                if t == 1:
                    offset = 8 + 12 * num(b)
                    names[k] = (
                        b[offset + 4 : offset + 4 + num(b, offset)].decode('utf8', 'replace'),
                        b[-1],
                    )
                elif t in (4, 224):
                    parent = struct.unpack_from('<q', b, 60 + 12 * num(b, 52))[0]
                    transforms[k] = (
                        struct.unpack_from('<q', b, 4)[0],
                        parent,
                        struct.unpack_from('<10f', b, 12),
                    )
                elif t in (114, NATIVE_LIGHT):
                    go = struct.unpack_from('<q', b, 4)[0]
                    tag = (
                        'UnityEngine.Light' if t == NATIVE_LIGHT else scripts.get(num(b, 20), 'Unknown')
                    )
                    components[go].append([k, tag])
                    if t == NATIVE_LIGHT or fields.search(tag):
                        counts[tag] += 1
                        f.write(struct.pack('<qI', k, len(b)))
                        f.write(b)
        with z.open(f'scene-{idx}.jsonl', 'w') as f:
            f.write(
                (
                    json.dumps(
                        dict(
                            origin=origin,
                            columns='transform,parent,gameObject,name,active,qxyzw_xyz_scale,components',
                        )
                    )
                    + chr(10)
                ).encode()
            )
            for key, (go, parent, xyz) in transforms.items():
                label, active = names.get(go, ('', 0))
                f.write(
                    (
                        json.dumps(
                            [key, parent, go, label, active, xyz, components.get(go, [])],
                            ensure_ascii=False,
                            separators=(',', ':'),
                        )
                        + chr(10)
                    ).encode()
                )
        asm = root / 'Managed/Assembly-CSharp.dll'
        report = dict(
            version=INDEX_VERSION,
            level=idx,
            origin=origin,
            objects=len(transforms),
            counts=counts,
            files={p.name: p.stat().st_size for p in files},
            assembly=hashlib.sha256(asm.read_bytes()).hexdigest() if asm.is_file() else None,
            nav='LE uint8 source (shared=0,scene=1), uint32 faces; each uint8 count, float32 xyz[count], world metres; repeat to EOF',
            links='LE int64 component pathID, uint32 byte length, serialized MonoBehaviour or UnityEngine.Light; repeat to EOF',
        )
        z.writestr('report.json', json.dumps(report, indent=2))
    print(f'Tier {idx - 1}: {len(transforms)} objects, {counts["polygons"]} polygons', flush=True)
    if not counts['polygons']:
        print('Warning: no NavMesh found. Check the game version.')


ARCH = re.compile(
    r'wall|door|gate|floor|ground|rock|cave|stair|arch|column|pillar|bridge|ramp|grill|platform|passage|precipice|threshold|plinth|corridor|ladder|fence|shelv|tunnel|terrain|cliff|vault|slab|boulder|step_|rubble',
    re.I,
)
SKIP = re.compile(r'decal|particle|_fx|lightshaft|blood|cobweb|shadow|dust|sparkle', re.I)


def vec(a: Any) -> list[float]:
    return [a.x, a.y, a.z]


def load(path: Path) -> Any:
    env = UnityPy.Environment()
    f = env.load_file(str(path.resolve()))
    if not hasattr(f, 'objects'):
        raise ValueError(f'Could not open {path}')
    return f


def export(root: Path, level: int, folder: Path, visual: bool, all_renderers: bool = False) -> None:
    name = f'level{level}'
    print(f'Reading {name}…', flush=True)
    scene = load(root / name)
    refs = [name] + [Path(e.path).name for e in scene.externals]
    grouped: dict[tuple[str, int], list[list[Any]]] = collections.defaultdict(list)
    renderers: dict[int, list[int]] = {}
    shapes: list[list[Any]] = []
    triggers = []
    errors: list[list[str]] = []
    stats: collections.Counter[str] = collections.Counter()

    def issue(where: str, e: Exception) -> None:
        stats['errors'] += 1
        if len(errors) < 60:
            errors.append([where, str(e)[:240]])

    def add(go: int, ptr: Any, kind: str, params: list[int]) -> None:
        if not ptr.m_PathID:
            return
        grouped[refs[ptr.m_FileID], ptr.m_PathID].append([go, kind, *params])

    if visual:
        for o in scene.objects.values():
            if o.type.name != 'MeshRenderer':
                continue
            try:
                r = o.read()
                if not r.m_Enabled:
                    continue
                b = r.m_StaticBatchInfo
                renderers[r.m_GameObject.m_PathID] = [
                    b.firstSubMesh,
                    b.subMeshCount,
                    r.m_StaticBatchRoot.m_PathID,
                ]
            except Exception as e:
                issue(f'renderer {o.path_id}', e)
    for o in scene.objects.values():
        typ = o.type.name
        if typ not in (
            'BoxCollider',
            'SphereCollider',
            'CapsuleCollider',
            'MeshCollider',
            'MeshFilter',
        ):
            continue
        if not visual and typ == 'MeshFilter':
            continue
        try:
            v = o.read()
            go = v.m_GameObject.m_PathID
            if typ == 'MeshFilter':
                if go not in renderers:
                    continue
                label = scene.objects[go].read().m_Name
                if all_renderers or (ARCH.search(label) and not SKIP.search(label)):
                    add(go, v.m_Mesh, 'render', renderers[go])
                    stats['render'] += 1
                continue
            if not v.m_Enabled:
                continue
            if v.m_IsTrigger:
                triggers.append(
                    [
                        go,
                        typ,
                        o.path_id,
                        vec(v.m_Center) if hasattr(v, 'm_Center') else None,
                        vec(v.m_Size) if hasattr(v, 'm_Size') else None,
                        getattr(v, 'm_Radius', None),
                        getattr(v, 'm_Height', None),
                        getattr(v, 'm_Direction', None),
                    ]
                )
                continue
            stats[typ] += 1
            if typ == 'MeshCollider':
                add(go, v.m_Mesh, 'collider', [int(v.m_Convex)])
            else:
                size = vec(v.m_Size) if typ == 'BoxCollider' else [v.m_Radius]
                if typ == 'CapsuleCollider':
                    size.extend([v.m_Height, v.m_Direction])
                shapes.append([go, typ, *vec(v.m_Center), *size])
        except Exception as e:
            issue(f'{typ} {o.path_id}', e)
    print(f'{len(shapes)} primitives, {len(grouped)} unique mesh references', flush=True)
    output = folder / f'tier-{level - 1}-geometry.zip.partial'
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED, compresslevel=4, allowZip64=True) as z:

        def write(file: str, value: Any) -> None:
            z.writestr(file, json.dumps(value, ensure_ascii=False, separators=(',', ':')))

        write('colliders.json', shapes)
        write('triggers.json', triggers)
        write('references.json', refs)
        manifest = []
        for fn in sorted(set(key[0] for key in grouped)):
            keys = [k for k in grouped if k[0] == fn]
            print(f'{fn} · {len(keys)}', flush=True)
            try:
                path = root / ('Resources' if fn == 'unity_builtin_extra' else '') / fn
                # macOS stores Unity defaults beside Data in Contents/Resources.
                if fn == 'unity default resources' and not path.is_file():
                    path = root.parent / fn
                src = scene if fn == name else load(path)
            except Exception as e:
                issue(fn, e)
                continue
            for key in keys:
                try:
                    o = src.objects[key[1]]
                    if o.type.name != 'Mesh':
                        raise ValueError('Expected Mesh')
                    mesh = o.read()
                    stream = mesh.m_StreamData
                    if stream and stream.path:
                        resource = root / Path(stream.path).name
                        with resource.open('rb') as fh:
                            fh.seek(stream.offset)
                            raw = fh.read(stream.size)
                        if len(raw) != stream.size:
                            raise ValueError('Incomplete resS')
                        mesh.m_VertexData.m_DataSize = raw
                        stream.path = ''
                    handler = MeshHandler(mesh)
                    handler.process()
                    vertices = np.asarray(handler.m_Vertices, dtype='<f4').reshape(-1, 3)
                    if not np.isfinite(vertices).all():
                        raise ValueError('Invalid vertex')
                    indices = np.asarray(handler.m_IndexBuffer, dtype=np.int64)
                    stride = 2 if handler.m_Use16BitIndices else 4
                    instances = grouped[key]
                    full = any(row[1] == 'collider' or not row[3] for row in instances)
                    subset = (
                        set()
                        if full
                        else {s for row in instances for s in range(row[2], row[2] + row[3])}
                    )
                    if subset and max(subset) >= len(mesh.m_SubMeshes):
                        raise ValueError('Bad static batch')
                    tri = []
                    parts = []
                    offset = 0
                    for si, sub in enumerate(mesh.m_SubMeshes):
                        if not full and si not in subset:
                            continue
                        if not sub.indexCount:
                            continue
                        if sub.topology != 0 or sub.indexCount % 3:
                            raise ValueError('Non-triangle topology')
                        start = sub.firstByte // stride
                        ids = indices[start : start + sub.indexCount] + (sub.baseVertex or 0)
                        if len(ids) != sub.indexCount:
                            raise ValueError('Bad index count')
                        parts.append([si, offset, len(ids) // 3])
                        offset += len(ids) // 3
                        tri.append(ids)
                    if not tri:
                        raise ValueError('Empty mesh')
                    ids = np.concatenate(tri)
                    if ids.min() < 0 or ids.max() >= len(vertices):
                        raise ValueError('Invalid indices')
                    keep, inv = np.unique(ids, return_inverse=True)
                    verts = vertices[keep]
                    faces = inv.astype('<u2' if len(keep) <= 65536 else '<u4')
                    mid = len(manifest)
                    z.writestr(f'mesh/{mid}.bin', verts.tobytes() + faces.tobytes())
                    manifest.append(
                        [mid, fn, key[1], mesh.m_Name, len(verts), faces.itemsize, parts, instances]
                    )
                    stats['triangles'] += offset
                except Exception as e:
                    issue(str(key), e)
            del src
            gc.collect()
        stats['meshes'] = len(manifest)
        stats['missing_meshes'] = len(grouped) - len(manifest)
        write('meshes.json', manifest)
        write(
            'report.json',
            dict(
                scene=name,
                visual=visual,
                all_renderers=all_renderers,
                counts=stats,
                errors=errors,
                schema={
                    'colliders': 'GO, type, center xyz, size xyz or radius [height direction]',
                    'meshes': 'id, source, pathID, name, vertexCount, indexBytes, parts, instances',
                    'parts': 'submesh, triangleOffset, triangleCount',
                    'instances': 'GO, collider, convex OR GO, render, firstSubMesh, subMeshCount, batchRootTransform',
                    'coordinates': 'Join GO to gameObject in scene-N.jsonl. Local to GO except static render batches (count>0), which use batchRoot or world if 0.',
                    'bin': 'little endian float32 xyz then unsigned triangle indices',
                },
            ),
        )
    print(dict(stats), flush=True)
    if errors:
        print('Some data is unavailable. First warning:', errors[0], flush=True)
    print(f'{output.stem}  ({output.stat().st_size / 1048576:.1f} MiB)', flush=True)


def verify(file: Path) -> None:
    with zipfile.ZipFile(file) as z:
        bad = z.testzip()
        if bad:
            raise ValueError('CRC failure: ' + bad)
    file.rename(file.with_suffix(''))


def main() -> None:
    parser = argparse.ArgumentParser(description='Spark in the Dark 0.4 · Export four tiers')
    parser.add_argument('--tier', type=int, choices=range(1, 5))
    parser.add_argument('--data', type=Path, default=Path.cwd())
    parser.add_argument('--out', type=Path, default=Path.home() / 'Desktop')
    parser.add_argument('--lite', action='store_true', help='Heights, objects and links only')
    parser.add_argument('--colliders-only', action='store_true', help='Skip render meshes')
    parser.add_argument(
        '--all-renderers',
        action='store_true',
        help='Include every enabled MeshRenderer with a MeshFilter regardless of name',
    )
    parser.add_argument('--resume', type=Path, help='Previous export directory for the same build')
    parser.add_argument('--worker', type=int, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.all_renderers and (args.lite or args.colliders_only):
        parser.error('--all-renderers requires render meshes')
    root = args.data.expanduser().resolve()
    for sub in ('Contents/Resources/Data', 'Resources/Data', 'sid.app/Contents/Resources/Data'):
        if (root / sub).is_dir():
            root = root / sub
            break
    if not (root / 'globalgamemanagers.assets').is_file():
        parser.error('Open sid.app/Contents/Resources/Data or use --data "/path/to/sid.app"')
    if args.worker:
        export(root, args.worker + 1, args.out, not args.colliders_only, args.all_renderers)
        return
    args.out.mkdir(parents=True, exist_ok=True)
    folder = args.resume or Path(tempfile.mkdtemp(prefix='sid-atlas-', dir=args.out))
    if not folder.is_dir():
        parser.error('The --resume directory does not exist')
    print('Output:', folder, flush=True)
    tiers = [args.tier] if args.tier else list(range(1, 5))
    failures = []
    for step in ['index'] + ([] if args.lite else ['geometry']):
        for tier in tiers:
            output = folder / f'tier-{tier}-{step}.zip'
            if output.exists():
                with zipfile.ZipFile(output) as z:
                    report = json.loads(z.read('report.json'))
                    if step == 'index' and report.get('version') != INDEX_VERSION:
                        raise ValueError('Index schema mismatch. Run without --resume.')
                    if step == 'geometry':
                        if (
                            bool(report.get('all_renderers')) != args.all_renderers
                            or bool(report.get('visual')) == args.colliders_only
                        ):
                            raise ValueError('Export mode mismatch. Run without --resume.')
                    if z.testzip() is None:
                        print('Already exported:', output.name)
                        continue
                raise ValueError('Invalid archive. Retry in a new directory.')
            part = output.with_suffix('.zip.partial')
            try:
                if step == 'index':
                    exact(root, tier + 1, part)
                else:
                    cmd = [
                        sys.executable,
                        str(Path(__file__).resolve()),
                        '--data',
                        str(root),
                        '--worker',
                        str(tier),
                        '--out',
                        str(folder),
                    ]
                    if args.colliders_only:
                        cmd.append('--colliders-only')
                    if args.all_renderers:
                        cmd.append('--all-renderers')
                    subprocess.run(cmd, check=True)
                verify(part)
                print('Ready:', output.name, flush=True)
            except Exception as exc:
                failures.append([output.name, str(exc)])
                print('Error:', output.name, exc, flush=True)
    print('Directory:', folder)
    if failures:
        sys.exit(
            'Some exports failed. Check the messages above. Remove personal paths from bug reports and do not attach archives.'
        )


if __name__ == '__main__':
    main()
