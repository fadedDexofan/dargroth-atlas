# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Check the shader texture channels without requiring private game exports."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_world import cook, finish, shaders


class SamplePack:
    textures = {'base': ('base', 'a'), 'normal': ('normal', 'n'), 'smooth': ('smooth', 's')}
    materials = {
        'wall': (
            'Wall',
            {
                '_Albedo': ['base', 1, 1, 0, 0],
                '_Normal': ['normal', 1, 1, 0, 0],
                '_MetallicGlossMap': ['smooth', 1, 1, 0, 0],
            },
            {},
        )
    }

    def __init__(self, red):
        self.red = red

    def read(self, key):
        if key == 'textures/n.png':
            # The centre has X = 128 in Unity's packed A/G format. The first
            # quarter has X = 0, and still has a valid Y component.
            image = Image.new('RGBA', (1024, 64), (self.red, 152, 255, 128))
            image.paste((self.red, 152, 255, 0), (0, 0, 256, 64))
        else:
            image = Image.new('RGBA', (32, 32), (180, 200, 220, 73))
        out = io.BytesIO()
        image.save(out, 'PNG')
        return out.getvalue()


class WorldTextures(unittest.TestCase):
    def test_collider_room_requires_rendered_altar_walls_and_floor(self):
        class RoomPack:
            meshes = {'mesh'}
            materials = {'visible': ('Stone', {}, {}), 'effect': ('Shadow', {}, {})}

            def mesh(self, key):
                xyz = np.array([[45, 0, -20], [45, 1, -20], [46, 0, -20]], dtype='f4')
                return xyz, np.zeros((3, 2)), np.arange(3), {0: (0, 3)}

            def json(self, name):
                return {'origin': [0, 0], 'transforms': transforms, 'renderers': renderers}

        transforms = []
        for tid, parent, name in [
            (219839, 0, 'Room_StartMenu'),
            (179476, 219839, 'HolyRoom'),
            (215185, 179476, 'AltarCapsule'),
            (224590, 179476, 'StoneWall_4m_OneSide (68)'),
            (179471, 219839, 'ROOM_StartScene'),
            (258353, 179471, 'StoneWall_4m_OneSide'),
            (242369, 179471, 'floor'),
            (12, 215185, 'Glass'),
            (13, 0, 'AltarCapsule'),
        ]:
            transforms.append([tid, parent, tid, name, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1])

        def part(tid, slot='visible', off=0):
            # Static batch basis differs from renderer transform.
            return [tid, 'mesh', [slot], 0, 0, 1, off, 0, 0]

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            world = folder / 'World'
            world.mkdir()
            pack = RoomPack()
            for tier in [2, 3, 4]:
                (folder / f'tier{tier}.json').write_text('{"tiles":[],"materials":[]}')
            for altar, expected in [
                (part(12), True),
                (part(12, 'effect'), False),
                (part(12, off=1), False),
                (part(13), False),
            ]:
                renderers = [part(224590), part(258353), part(242369), altar]
                cook(pack, 1, world)
                finish(pack, folder)
                self.assertIs(
                    json.loads((world / 'index.json').read_bytes()).get('colliderRoom', False), expected
                )
            for missing in (224590, 258353, 242369):
                renderers = [part(i) for i in (224590, 258353, 242369, 12) if i != missing]
                cook(pack, 1, world)
                finish(pack, folder)
                self.assertNotIn('colliderRoom', json.loads((world / 'index.json').read_bytes()))

    def test_detail_channels(self):
        # X is stored in alpha only when the original red channel is solid white.
        for red, expected in [(255, (0, 128)), (84, (84, 84))]:
            with tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                _, key, _, _ = shaders(SamplePack(red), {0}, folder)[0]
                with Image.open(folder / (key + '.bin')) as detail:
                    self.assertEqual(detail.size, (512, 32))
                    for x, slope in zip((64, 256), expected, strict=True):
                        with self.subTest(red=red, x=x):
                            rgb = detail.getpixel((x, 16))
                            for actual, value in zip(rgb, (slope, 152, 73), strict=True):
                                self.assertAlmostEqual(actual, value, delta=3)


if __name__ == '__main__':
    unittest.main()
