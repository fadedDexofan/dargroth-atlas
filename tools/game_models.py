# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["UnityPy==1.25.4", "numpy>=1.26,<3", "Pillow>=10"]
# ///
"""Read container renderers from the user's own Spark 0.4 installation for local Atlas use."""

import argparse
import base64
import gc
import gzip
import hashlib
import io
import json
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

ROOT = Path(__file__).resolve().parents[1]
GAME = Path.home() / 'Library/Application Support/Steam/steamapps/common/Spark in the Dark/sid.app'
DEST = Path.home() / '.dargroth-atlas' / 'v0.4'
ASSEMBLY = '61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad'


def matrix(t):
    q = t.m_LocalRotation
    x, y, z, w = q.x, q.y, q.z, q.w
    s = t.m_LocalScale
    p = t.m_LocalPosition
    mat = np.eye(4)
    mat[:3, :3] = np.asarray(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
        ]
    ) * [s.x, s.y, s.z]
    mat[:3, 3] = [p.x, p.y, p.z]
    return mat


def encoded(data):
    return base64.b64encode(data).decode('ascii')


def submesh(handler, sub):
    if sub.topology != 0 or not sub.indexCount or sub.indexCount % 3:
        raise ValueError('Expected a triangle mesh')
    start = sub.firstByte // (2 if handler.m_Use16BitIndices else 4)
    indices = np.asarray(handler.m_IndexBuffer[start : start + sub.indexCount], dtype='int64') + (
        sub.baseVertex or 0
    )
    if len(indices) != sub.indexCount or indices.min() < 0 or indices.max() >= len(handler.m_Vertices):
        raise ValueError('Invalid vertex reference')
    used, faces = np.unique(indices, return_inverse=True)
    vertices = np.asarray(handler.m_Vertices, dtype='<f4')[used, :3]
    uv = (
        np.asarray(handler.m_UV0, dtype='<f4')[used, :2]
        if handler.m_UV0 is not None
        else np.zeros((len(used), 2), dtype='<f4')
    )
    if not np.isfinite(vertices).all() or not np.isfinite(uv).all():
        raise ValueError('Invalid mesh coordinates')
    return [encoded(a.tobytes()) for a in (vertices, uv, faces.astype('<u4'))]


def read_tier(root, tier, places):
    env = UnityPy.Environment()
    env.path = str(root)
    scene = env.load_file(str(root / f'level{tier + 1}'))
    ox, oz = places['origins'][tier - 1]
    base = np.array([[1, 0, 0, -ox], [0, 1, 0, 0], [0, 0, -1, oz], [0, 0, 0, 1]])
    rows = {r[9]: r for r in places['poi'][tier - 1] if r[0] == 7}
    images, meshes, instances = [], [], []
    seen, shared = {}, set()
    errors = []
    furniture = set()

    @lru_cache(None)
    def transform(tid):
        return scene.objects[tid].parse_as_object()

    @lru_cache(None)
    def world(tid):
        if not tid:
            return base
        tr = transform(tid)
        return world(tr.m_Father.m_PathID) @ matrix(tr)

    @lru_cache(None)
    def obj(tid):
        return transform(tid).m_GameObject.deref_parse_as_object()

    def asset_key(ref):
        src = ref.deref()
        return src.assets_file.name, src.path_id

    @lru_cache(None)
    def image(key):
        pic = assets[key].parse_as_object().image.convert('RGB')
        pic.thumbnail((2048, 2048))
        out = io.BytesIO()
        pic.save(out, 'JPEG', quality=94, subsampling=0)
        images.append(encoded(out.getvalue()))
        return len(images) - 1

    assets = {}

    def texture(ref):
        if not ref or not ref.m_PathID:
            return -1, [1, 1, 0, 0]
        key = asset_key(ref)
        if key not in seen:
            mat = ref.deref_parse_as_object()
            envs = dict(mat.m_SavedProperties.m_TexEnvs)
            tex = next(
                (
                    envs[k]
                    for k in ('_BaseMap', '_MainTex', '_BaseColorMap', '_Albedo')
                    if k in envs and envs[k].m_Texture.m_PathID
                ),
                None,
            )
            if not tex:
                return -1, [1, 1, 0, 0]
            ptr = tex.m_Texture
            uid = asset_key(ptr)
            assets[uid] = ptr.deref()
            seen[key] = image(uid), [tex.m_Scale.x, tex.m_Scale.y, tex.m_Offset.x, tex.m_Offset.y]
        return seen[key]

    @lru_cache(8)
    def geometry(key):
        mesh = assets[key].parse_as_object()
        stream = mesh.m_StreamData
        if stream and stream.path:
            with (root / Path(stream.path).name).open('rb') as f:
                f.seek(stream.offset)
                raw = f.read(stream.size)
            if len(raw) != stream.size:
                raise ValueError('Incomplete streamed mesh')
            mesh.m_VertexData.m_DataSize = raw
            stream.path = ''
        handler = MeshHandler(mesh)
        handler.process()
        return handler, mesh.m_SubMeshes

    @lru_cache(None)
    def shape(key, number):
        handler, parts = geometry(key)
        meshes.append(submesh(handler, parts[number]))
        return len(meshes) - 1

    def render(tid, owner):
        refs = [entry.component for entry in obj(tid).m_Component if entry.component.m_PathID]
        parts = {ptr.type.name: ptr for ptr in refs}
        if 'MeshRenderer' not in parts or 'MeshFilter' not in parts:
            return
        renderer = parts['MeshRenderer'].deref_parse_as_object()
        if not renderer.m_Enabled:
            return
        ptr = parts['MeshFilter'].deref_parse_as_object().m_Mesh
        if not ptr.m_PathID:
            return
        key = asset_key(ptr)
        assets[key] = ptr.deref()
        batch = renderer.m_StaticBatchInfo
        count = batch.subMeshCount if batch else 0
        first = batch.firstSubMesh if count else 0
        frame = world(renderer.m_StaticBatchRoot.m_PathID if count else tid)
        materials = renderer.m_Materials
        for index in range(count or len(geometry(key)[1])):
            mid = shape(key, first + index)
            try:
                tex, uv = texture(materials[min(index, len(materials) - 1)] if materials else None)
            except Exception as e:
                errors.append((tid, 'texture', str(e)[:160]))
                tex, uv = -1, [1, 1, 0, 0]
            instances.append([owner, mid, tex, frame[:3].ravel().tolist(), uv])

    def visit(tid, owner):
        if tid in rows and tid != owner:
            return
        node = obj(tid)
        if tid != owner and not node.m_IsActive:
            return
        # Decorative sample contents do not describe a run's inventory.
        if node.m_Name.startswith(('ChestFill', 'CupboardTechnicalLong_Filling')):
            return
        try:
            render(tid, owner)
        except Exception as e:
            errors.append((tid, 'mesh', str(e)[:160]))
        furniture.add(tuple(np.rint(world(tid)[:3] * 1000).astype(int).ravel().tolist()))
        for child in transform(tid).m_Children:
            visit(child.m_PathID, owner)

    for tid, row in rows.items():
        if not np.allclose(world(tid)[:3, 3], [row[1], row[3], row[2]], atol=0.016):
            raise ValueError(f'Wrong scene transform {tid}')
        visit(tid, tid)
        parent = transform(tid).m_Father.m_PathID
        if row[8].startswith('container') and parent and obj(parent).m_Name.startswith('Cupboard'):
            shared.add(parent)
    # Cabinet bodies belong to the housing, never to an arbitrary drawer.
    for parent in sorted(shared):
        visit(parent, 0)
    owners = {r[0] for r in instances}
    missing = sorted(set(rows) - owners)
    active = {tid for tid, r in rows.items() if r[6] and not r[5]}
    print(
        f'Tier {tier} — {len(active & owners)}/{len(active)} active, {len(rows) - len(missing)}/{len(rows)} total, {len(meshes)} meshes, {len(images)} textures',
        flush=True,
    )
    if errors or missing:
        print('Missing IDs', missing, 'first issues', errors[:5], flush=True)
    if not active & owners:
        raise ValueError('No active container geometry. Existing files kept.')
    return dict(
        version=1,
        tier=tier,
        meshes=meshes,
        images=images,
        instances=instances,
        furniture=sorted(furniture),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=GAME)
    parser.add_argument('--open', action='store_true', help='Launch the standalone map after importing')
    parser.add_argument('--tier', type=int, choices=range(1, 5))
    parser.add_argument('--out', type=Path, default=DEST)
    args = parser.parse_args()
    root = args.data.expanduser().resolve()
    if (root / 'Contents/Resources/Data').is_dir():
        root = root / 'Contents/Resources/Data'
    dll = root / 'Managed/Assembly-CSharp.dll'
    if not dll.is_file() or hashlib.sha256(dll.read_bytes()).hexdigest() != ASSEMBLY:
        parser.error('Expected the audited Spark 0.4 Mono build. Use --data "/path/to/sid.app"')
    places = json.loads((ROOT / 'docs/data/v0.4/places.json').read_text())
    args.out.mkdir(exist_ok=True, parents=True)
    for tier in [args.tier] if args.tier else range(1, 5):
        pack = read_tier(root, tier, places)
        path = args.out / f'containers-{tier}.bin'
        temp = path.with_suffix('.partial')
        with gzip.open(temp, 'wt', encoding='utf8', compresslevel=4) as f:
            json.dump(pack, f, separators=(',', ':'), allow_nan=False)
        temp.replace(path)
        print(path, path.stat().st_size, 'bytes', flush=True)
        del pack
        gc.collect()
    if args.open:
        subprocess.run([sys.executable, str(ROOT / 'start.py')], check=True)


if __name__ == '__main__':
    main()
