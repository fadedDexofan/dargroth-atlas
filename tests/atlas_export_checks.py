# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["UnityPy==1.25.4", "numpy>=1.26,<3", "Pillow>=10", "TypeTreeGeneratorAPI==0.0.10"]
# ///
"""Check selective export and recovery without a game installation."""

import json
import struct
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
            export.ASSEMBLY, 'bdfac814feac097eeac4f4f9db7c6bf59dffe09c6b571b35ea0bb96a98a90907'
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


class ExportDestination(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.game = self.folder / 'Spark in the Dark'
        self.data = self.game / 'sid_Data'
        self.out = self.folder / 'reports'
        self.out.mkdir()
        self.target = self.data / 'Managed/Assembly-CSharp.dll'
        self.target.parent.mkdir(parents=True)
        self.target.write_bytes(b'fixture')
        for name in [*export.TIERS, 'globalgamemanagers.assets']:
            (self.data / name).touch()
        self.enterContext(patch.object(export, 'ASSEMBLY', export.digest(self.target)))

    def symlink(self, path, target):
        try:
            path.symlink_to(target, target_is_directory=target.is_dir())
        except NotImplementedError:
            self.skipTest('Symlinks not supported')
        except OSError as error:
            if getattr(error, 'winerror', None) == 1314:
                self.skipTest('Creating symlinks requires Windows developer mode')
            raise

    def test_named_partials_do_not_redirect_guides_or_archive(self):
        for file in ['Atlas-guides', 'Atlas-report', 'sample-001']:
            self.symlink(self.out / (file + '.partial'), self.target)
        export.save(self.out / 'Atlas-guides.json', {'complete': True})
        with self.subTest('guide JSON'):
            self.assertEqual(self.target.read_bytes(), b'fixture')
        export.summary(self.out, {}, 'icons', 1024, True)
        with self.subTest('map JSON'):
            self.assertEqual(self.target.read_bytes(), b'fixture')
        parts = export.Parts(self.out, 'sample')
        parts.add('test.png', b'sample')
        parts.finish()
        self.assertEqual(self.target.read_bytes(), b'fixture')
        self.assertFalse((self.out / 'Atlas-guides.json').is_symlink())
        self.assertTrue(export.check(self.out / 'sample-001.zip', parts.files[0], True))

    def test_cleanup_on_failed_replace(self):
        for name in ('Atlas-guides.json', 'sample-001.zip'):
            with self.subTest(name=name):
                dest = self.out / name
                dest.mkdir()
                with (
                    patch.object(Path, 'replace', side_effect=OSError('write failed')),
                    self.assertRaises(OSError),
                ):
                    if name.endswith('.zip'):
                        parts = export.Parts(dest, 'sample')
                        parts.add('x', b'x')
                        parts.finish()
                    else:
                        export.save(dest / name, {})
                self.assertEqual(list(dest.iterdir()), [])

    def test_cleanup_on_archive_write_error(self):
        parts = export.Parts(self.out, 'sample')
        with (
            patch.object(ZipFile, 'writestr', side_effect=OSError('I/O error')),
            self.assertRaises(OSError),
        ):
            parts.add('item', b'data')
        self.assertEqual(list(self.out.iterdir()), [])

    def test_cleanup_on_interrupted_stage(self):
        def interrupted(parts):
            parts.add('x', b'x')
            raise KeyboardInterrupt

        with self.assertRaises(KeyboardInterrupt):
            export.run_stage(self.out, 'interrupted', interrupted)
        self.assertEqual(list(self.out.iterdir()), [])

    def test_windows_installation_boundary(self):
        with self.subTest('Windows help'), self.assertRaisesRegex(ValueError, r'\*_Data'):
            export.run(self.game, self.out, True, 1024)
        with patch.object(export, 'export_guides', return_value={}) as guides:
            for target in [self.game, self.game / 'Mods', self.data / 'sub']:
                with (
                    self.subTest(target=target),
                    self.assertRaisesRegex(ValueError, 'outside the game'),
                ):
                    export.run(self.data, target, False, 1024, guides_only=True)
            guides.assert_not_called()
            export.run(self.data, self.out, False, 1024, guides_only=True)
            guides.assert_called_once()

    def test_state_redirect_and_regular_resume(self):
        def icons(root, files, parts):
            parts.add('test.png', b'icon')

        with patch.object(export, 'export_icons', side_effect=icons) as job:
            export.run(self.data, self.out, True, 1024)
            export.run(self.data, self.out, True, 1024)
            job.assert_called_once()
            export.verify(self.out)
            state = self.out / '.state'
            stamp = state / 'stamp'
            stamp.rename(self.game / 'stamp')
            self.symlink(stamp, self.game / 'stamp')
            with self.subTest('stamp'), self.assertRaises(ValueError):
                export.run(self.data, self.out, True, 1024)
            stamp.unlink()
            (self.game / 'stamp').rename(stamp)
            state.rename(self.game / 'state')
            self.symlink(state, self.game / 'state')
            with self.assertRaises(ValueError):
                export.run(self.data, self.out, True, 1024)


class TerrainExport(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / 'Spark in the Dark/sid_Data'
        self.out = Path(tmp.name) / 'ground'
        target = self.root / 'Managed/Assembly-CSharp.dll'
        target.parent.mkdir(parents=True)
        target.write_bytes(b'fixture')
        self.enterContext(patch.object(export, 'ASSEMBLY', export.digest(target)))
        for name in [*export.TIERS, 'globalgamemanagers.assets', 'sharedassets2.assets']:
            (self.root / name).touch()
        self.grid = dict(
            m_Resolution=33,
            m_Scale={'x': 1, 'y': 80, 'z': 1},
            m_Heights=list(range(-1, 33**2 - 1)),
            m_Holes=bytes(range(256)) * 4,
            m_EnableHolesTextureCompression=False,
            unknown='/private/test',
        )

        def asset(name, **fields):
            return Obj(type=Obj(name=name), **fields)

        self.scenes = {}
        for name, tid in zip(export.TIERS, [179841, 238387, 250547, 297557], strict=True):
            refs = [Obj(component=Obj(m_FileID=0, m_PathID=i)) for i in (tid, 3)]
            self.scenes[name] = Obj(
                name=name,
                externals=[Obj(path='sharedassets2.assets')],
                objects={
                    1: asset('GameObject', parse_as_object=lambda r=refs: Obj(m_Component=r)),
                    tid: asset('Transform', get_raw_data=lambda: struct.pack('<iq', 0, 1)),
                    3: asset(
                        'Terrain',
                        parse_as_object=lambda: Obj(
                            m_GameObject=Obj(m_FileID=0, m_PathID=1),
                            m_TerrainData=Obj(m_FileID=1, m_PathID=4),
                            m_DrawHeightmap=True,
                            m_Enabled=1,
                        ),
                    ),
                },
            )
        self.unused = Mock(side_effect=AssertionError('unrelated grid'))
        self.scenes['sharedassets2.assets'] = Obj(
            objects={
                4: asset(
                    'TerrainData', read_typetree=lambda: dict(m_Heightmap=self.grid, m_Name='private')
                ),
                5: asset('TerrainData', read_typetree=self.unused),
            }
        )
        self.enterContext(patch.object(export, 'source', side_effect=lambda _, name: self.scenes[name]))

    def collect(self):
        export.run(self.root, self.out, False, 1024, terrain_only=True)
        return self.out / 'Atlas-terrain.zip'

    def test_shared_surface_stored_once(self):
        with ZipFile(self.collect()) as archive:
            self.assertEqual(set(archive.namelist()), {'index.json', '0.i16', '0.u8'})
            data = archive.read('index.json')
            self.assertNotIn(b'private', data)
            grids = json.loads(data)
            self.assertEqual(
                [t[0]['transform'] for t in grids['tiers']], [179841, 238387, 250547, 297557]
            )
            grid = grids['grids']['sharedassets2.assets:4']
            self.assertEqual(grid['scale'], [1, 80, 1])
            self.assertEqual(
                archive.read(grid['heights']), struct.pack('<1089h', *self.grid['m_Heights'])
            )
            self.assertEqual(archive.read(grid['holes']), self.grid['m_Holes'])
        self.unused.assert_not_called()

    def test_incomplete_export_never_replaces_the_report(self):
        target = self.collect()
        original = target.read_bytes()
        for field, bad in [
            ('m_Resolution', 31),
            ('m_Heights', [40000] * 1089),
            ('m_Heights', [0]),
            ('m_Holes', [256]),
            ('m_Scale', dict(x=1, y=float('nan'), z=1)),
        ]:
            with self.subTest(field=field), patch.dict(self.grid, {field: bad}):
                with self.assertRaises(ValueError):
                    self.collect()
                self.assertEqual(target.read_bytes(), original)
        del self.scenes['level4'].objects[3]
        with self.assertRaisesRegex(ValueError, 'level4'):
            self.collect()
        self.assertEqual(target.read_bytes(), original)
        self.assertEqual(list(self.out.iterdir()), [target])

    def test_terrain_mode_respects_input_guards(self):
        with patch.object(export, 'ASSEMBLY', 'wrong'), self.assertRaisesRegex(ValueError, '0.4.0.3'):
            self.collect()
        self.out = self.root / 'output'
        with self.assertRaisesRegex(ValueError, 'outside the game'):
            self.collect()
        self.assertFalse(self.out.exists())


class GuideExport(unittest.TestCase):
    def test_guide_catalog(self):
        data = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
        names = json.loads((data / 'item-names.json').read_bytes())['en']
        items = json.loads((data / 'items.json').read_bytes())
        known = {v for r in items['items'] + items['armor'] for v in (r['id'], r.get('key'))}
        self.assertEqual(set(names) - known, export.GUIDE_ITEMS)
        journal = json.loads((data / 'collections.json').read_bytes())['creatures']
        self.assertEqual({c[0] for c in journal}, export.JOURNAL)
        tiers = json.loads((data / 'interactions.json').read_bytes())
        self.assertEqual(
            [export.guide_signature([(r[9], r[7]) for r in t['points'] if r[0] == 22]) for t in tiers],
            export.GUIDE_SIGNATURES,
        )

    def fixture(self, character='creature_niss', weight=0.6):
        items = {}
        scene = Obj(objects=items)
        scripts = {1: 'Lamp', 2: 'CharacterBase', 3: 'NissController'}

        def add(index, kind, **fields):
            items[index] = Obj(type=Obj(name=kind), **fields)

        def component(index, owner, code, **data):
            add(
                index,
                'MonoBehaviour',
                header=(code, owner),
                read_typetree=Mock(
                    return_value={'m_GameObject': dict(m_FileID=0, m_PathID=owner), **data}
                ),
            )

        for owner, components in [(10, [1, 11]), (20, [2, 21, 22])]:
            refs = [Obj(component=Obj(m_FileID=0, m_PathID=i)) for i in components]
            add(owner, 'GameObject', parse_as_object=Mock(return_value=Obj(m_Component=refs)))
            add(
                components[0], 'Transform', get_raw_data=Mock(return_value=struct.pack('<iq', 0, owner))
            )
        component(
            11, 10, 1, ItemName='lamp_white', ItemSize=0, Weight=weight, Description='/private/test'
        )
        component(21, 20, 2, CharacterName=character)
        component(22, 20, 3)
        component(33, 99, 1, ItemName='not_a_dictionary_key')
        return scene, scripts

    def extract(self, scene, scripts):
        with patch.object(export, 'script_header', lambda obj, _: obj.header):
            return export.guide_scene('level2', scene, scripts, {'HandItem': 1, 'CharacterBase': 2})

    def test_read_only_approved_guide_fields(self):
        scene, scripts = self.fixture()
        items, actors = self.extract(scene, scripts)
        self.assertEqual(items, [('lamp_white', 'Lamp', 0, 0.6, ['level2', 1, 10, 11])])
        self.assertEqual(actors, [[2, 20, 22, 'NissController', 21, 'creature_niss']])
        scene.objects[22].read_typetree.assert_not_called()
        _, actors = self.extract(*self.fixture('/private/test'))
        self.assertIsNone(actors[0][-1])
        scene.objects[21].header = (2, 10)
        with self.assertRaises(ValueError):
            self.extract(scene, scripts)
        with self.assertRaises(ValueError):
            self.extract(*self.fixture(weight=float('nan')))

    def test_guide_input_guards(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'sid.app/Contents/Resources/Data'
            (data / 'Managed').mkdir(parents=True)
            (data / 'Managed/Assembly-CSharp.dll').write_bytes(b'wrong build')
            out = Path(tmp) / 'report'
            with self.assertRaisesRegex(ValueError, '0.4.0.3'):
                export.run(data, out, False, 1024, guides_only=True)
            with patch.object(export, 'digest', return_value=export.ASSEMBLY):
                with self.assertRaisesRegex(ValueError, 'outside the game'):
                    export.run(data, data.parent, False, 1024, guides_only=True)
                for name in [*export.TIERS, 'globalgamemanagers.assets']:
                    (data / name).touch()
                with self.assertRaisesRegex(ValueError, 'shared assets'):
                    export.run(data, out, False, 1024, guides_only=True)
            self.assertFalse(out.exists())

    def test_guide_summary(self):
        from io import StringIO

        report = dict(
            complete=False,
            items={'lamp_white': [{}, {}]},
            missing=['lamp_green'],
            conflicts=['lamp_white'],
            creatures=[[None], [], [None, None], []],
            unresolved=1,
        )
        with (
            patch.object(sys, 'argv', ['atlas_export.py', '--guides-only']),
            patch.object(export, 'run', return_value=report),
            patch.object(sys, 'stdout', new_callable=StringIO) as output,
        ):
            with self.assertRaisesRegex(SystemExit, 'Keep Atlas-guides.json for review'):
                export.main()
            text = output.getvalue()
            self.assertIn('Saved ', text)
            self.assertIn('Atlas-guides.json', text)
            self.assertIn('Item keys found: 1 of 2. Missing: 1.', text)
            self.assertIn('Keys with multiple definitions: 1. All variants saved.', text)
            self.assertIn('Creature placements: 3. Unresolved journal links: 1.', text)
            self.assertNotIn('passed', text)

            report.update(
                complete=True, items={'lamp_white': [{}]}, missing=[], conflicts=[], unresolved=0
            )
            output.seek(0)
            output.truncate()
            export.main()
            self.assertIn('Item keys found: 1 of 1. Missing: 0.', output.getvalue())
            self.assertIn('All guide checks passed.', output.getvalue())
            self.assertNotIn('variants', output.getvalue())

    def test_coverage_and_conflicts(self):
        items, actors = self.extract(*self.fixture())
        tiers = [actors, [], [], []]
        signatures = [export.guide_signature([(2, 'NissController')])] + [
            export.guide_signature([])
        ] * 3
        with (
            patch.object(export, 'GUIDE_SIGNATURES', signatures),
            patch.object(export, 'GUIDE_ITEMS', {'lamp_white'}),
        ):
            report = export.guide_report(items, tiers)
            self.assertTrue(report['complete'])
            _, unknown = self.extract(*self.fixture('private string'))
            report = export.guide_report(items, [unknown, [], [], []])
            self.assertFalse(report['complete'])
            self.assertNotIn(b'private', export.dump(report))
            _, unexpected = self.extract(*self.fixture('creature_grue'))
            report = export.guide_report(items, [unexpected, [], [], []])
            self.assertEqual(report['unresolved'], 1)
            self.assertEqual(report['creatures'][0][0][-1], 'creature_grue')
            self.assertEqual(export.guide_report([], tiers)['missing'], ['lamp_white'])
            report = export.guide_report(
                items + [('lamp_white', 'Lamp', 1, 0.8, ['level3', 1, 10, 11])], tiers
            )
            self.assertFalse(report['complete'])
            self.assertEqual(report['conflicts'], ['lamp_white'])
            self.assertEqual(len(report['items']['lamp_white']), 2)
            with self.assertRaises(ValueError):
                export.guide_report(items, [[], [], [], []])


if __name__ == '__main__':
    unittest.main()
