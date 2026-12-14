# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Check the shader texture channels without requiring private game exports."""

import io
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_world import shaders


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
