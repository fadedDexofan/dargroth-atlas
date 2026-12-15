# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["UnityPy==1.25.4", "numpy>=1.26,<3", "Pillow>=10", "TypeTreeGeneratorAPI==0.0.10"]
# ///
"""Check selective export and recovery without a game installation."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest.mock import Mock, patch
from zipfile import ZipFile

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import atlas_export as export  # noqa: E402


class AtlasExport(unittest.TestCase):
    def test_coordinates(self):
        data = Path(__file__).resolve().parents[1] / 'web/data/v0.4/places.json'
        self.assertEqual(export.ORIGINS, json.loads(data.read_bytes())['origins'])

    def test_audited_hotfix(self):
        self.assertEqual(
            export.ASSEMBLY, '892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159'
        )

    def test_astral_room_selection(self):
        # Leaf IDs are transform IDs from level2 except synthetic decoys.
        objects = {}

        def add(key, kind, **fields):
            objects[key] = Obj(type=Obj(name=kind), **fields)

        def node(tid, parent, name, render=False):
            go = tid + 1000000
            add(go, 'GameObject', get_raw_data=lambda: (name, True))
            add(tid, 'Transform', get_raw_data=lambda: (go, parent, ()))
            if render:
                obj = Obj(m_PathID=go)
                mesh = Obj(m_FileID=0, m_PathID=tid)
                add(
                    go + 1000000,
                    'MeshFilter',
                    parse_as_object=lambda: Obj(m_GameObject=obj, m_Mesh=mesh),
                )
                add(
                    go + 2000000,
                    'MeshRenderer',
                    parse_as_object=lambda: Obj(
                        m_GameObject=obj, m_Enabled=True, m_Materials=[], m_StaticBatchInfo=None
                    ),
                )

        node(180464, 0, 'LevelStructure')
        node(180795, 180464, 'pivot_Room_StartMenu')
        node(219839, 180795, 'Room_StartMenu')
        node(179476, 219839, 'HolyRoom')
        node(215185, 179476, 'AltarCapsule', True)
        node(200855, 215185, 'pivot_for1Consol')
        node(211170, 200855, 'Altar_Console_1', True)
        node(179336, 219839, 'StartMenuCave')
        node(180470, 179336, 'ROCK_Floors', True)
        node(179471, 219839, 'ROOM_StartScene')
        node(242369, 179471, 'floor', True)
        node(180165, 179471, 'BONES_StartMenu', True)
        node(180503, 219839, 'ROOM')
        node(228564, 219839, 'pivot_LandslideHole')
        node(179406, 219839, 'pivot')
        node(243724, 179406, 'RockWall02_BrokenNL8Ground', True)
        node(1, 180464, 'Hall', True)
        node(2, 179476, 'VFX', True)
        node(3, 219839, 'Menu decoration', True)
        node(4, 180464, 'Room_StartMenu')
        node(5, 4, 'HolyRoom', True)
        node(6, 180464, 'StartMenuCave', True)
        node(7, 179476, 'ChestFill', True)
        node(8, 180503, 'Wall_HoleBottom', True)
        node(9, 228564, 'SteelGate', True)
        node(10, 179476, 'StartMenu_Preview', True)
        scene = Obj(objects=objects, name='level2', externals=[])
        for tier in (1, 2):
            parts = export.Parts(Path('.'), 'test')
            with (
                patch.object(export, 'source', side_effect=[scene, Obj(objects={})]),
                patch.object(export, 'name_record', side_effect=lambda pair: pair),
                patch.object(export, 'transform_record', side_effect=lambda row: row),
                patch.object(parts, 'json', Mock()) as capture,
            ):
                export.export_scene(None, tier, parts)
            ids = {r[0] for r in capture.call_args.args[1]['renderers']}
            self.assertEqual(
                ids, {1, 8, 9, 215185, 211170, 180470, 242369, 243724} if tier == 1 else {1}
            )

    def test_batch_selection(self):
        mesh = Obj(
            m_Use16BitIndices=True,
            m_IndexBuffer=[0, 1, 2, 0, 2, 1],
            m_Vertices=np.arange(18).reshape(6, 3),
            m_UV0=np.arange(12).reshape(6, 2),
        )
        sub = [Obj(firstByte=6 * i, indexCount=3, topology=0, baseVertex=3 * i) for i in range(2)]
        arrays = export.mesh_arrays(mesh, sub, {1})
        self.assertEqual(arrays['xyz'].tolist(), mesh.m_Vertices[3:].tolist())
        self.assertEqual(arrays['uv'].tolist(), mesh.m_UV0[3:].tolist())
        self.assertEqual(arrays['indices'].tolist(), [0, 2, 1])
        self.assertEqual(arrays['ranges'].tolist(), [[1, 0, 3]])
        with self.assertRaises(ValueError):
            export.mesh_arrays(mesh, sub, {2})
        mesh.m_IndexBuffer[-1] = 3
        with self.assertRaises(ValueError):
            export.mesh_arrays(mesh, sub, {1})

    def test_shared_submeshes(self):
        keys = {}
        export.extend_mesh(keys, 'm', 2, 2)
        export.extend_mesh(keys, 'm', 3, 2)
        self.assertEqual(keys, {'m': {2, 3, 4}})
        export.extend_mesh(keys, 'm', 0, 0)
        export.extend_mesh(keys, 'm', 3, 1)
        self.assertIsNone(keys['m'])

    def test_only_icon_and_fallback(self):
        scene = Obj(name='level2', externals=[Obj(path='sharedassets2.assets')])
        fields = dict(
            ItemName='dummy', Icon=dict(m_FileID=1, m_PathID=3), Image=dict(m_FileID=0, m_PathID=4)
        )
        self.assertEqual(
            list(export.links_for(scene, fields, 'Book')),
            [('item', 'dummy', 'Icon', 'sharedassets2.assets:3')],
        )
        fields['Icon']['m_PathID'] = 0
        self.assertEqual(
            list(export.links_for(scene, fields, 'Book')), [('item', 'dummy', 'Image', 'level2:4')]
        )
        fields['Image']['m_PathID'] = 0
        self.assertFalse(list(export.links_for(scene, fields, 'Book')))

    def test_mask(self):
        import io

        data, dim = export.pixels(Image.new('RGBA', (64, 32), (22, 143, 3, 0)), 32)
        self.assertEqual(dim, (32, 16))
        self.assertEqual(Image.open(io.BytesIO(data)).getpixel((0, 0)), (22, 143, 3, 0))

    def test_zip_limits(self):
        data = bytes(range(256)) * 100000
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            parts = export.Parts(folder, 'mesh')
            parts.add('mesh.npz', data)
            parts.finish()
            self.assertEqual(len(parts.files), 2)
            output = []
            for item in parts.files:
                self.assertLessEqual(item['bytes'], 24 * 1024 * 1024)
                path = folder / item['name']
                self.assertTrue(export.check(path, item, True))
                with ZipFile(path) as z:
                    output.extend(z.read(k) for k in z.namelist())
            self.assertEqual(b''.join(output), data)

    def test_corrupt_resume(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            (folder / '.state').mkdir()
            runs = []

            def task(parts):
                runs.append(True)
                parts.add('image.png', b'opaque')

            def run():
                stage = export.run_stage(folder, 'stage', task)
                export.summary(folder, {'stage': stage}, 'icons', 1024, True)

            run()
            run()
            self.assertEqual(len(runs), 1)
            part = folder / 'stage-001.zip'
            part.write_bytes(bytes(part.stat().st_size))
            with self.assertRaises(ValueError):
                export.verify(folder)
            run()
            self.assertEqual(len(runs), 2)
            export.verify(folder)


if __name__ == '__main__':
    unittest.main()
