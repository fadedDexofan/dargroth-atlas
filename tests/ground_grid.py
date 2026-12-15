# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Check raster orientation, sampling and voids without any game files."""

import json
import sys
import unittest
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
import shapely as sh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_prefills import HOTFIX_0402  # noqa: E402
from build_terrain import project  # noqa: E402
from ground_cells import footprints, join_solid, native_mask, strips  # noqa: E402
from unity_ground import Grid, load_ground, read_grid  # noqa: E402


class Field(unittest.TestCase):
    def setUp(self):
        # Atlas increases Z southward. Unity orders rows from south to north.
        heights = np.array([[0, 1, 2], [2, 6, 2], [1, 1, 4]], dtype=np.float64)
        x, z = np.meshgrid([20.0, 22.0, 24.0], [50.0, 47.0, 44.0])
        self.vertices = np.stack([x, heights, z], axis=-1)
        self.solid = np.array([[True, False], [True, True]])
        self.grid = Grid(91, 'test', self.vertices, self.solid)

    def test_no_floor_in_hole_or_outside(self):
        points = np.array([[23, 49], [19, 49], [25, 49], [21, 51], [21, 43], [np.nan, 48]])
        self.assertTrue(np.isnan(self.grid.sample(*points.T)).all())

    def test_all_triangles_face_up_and_match_the_sampler(self):
        faces = self.grid.faces()
        self.assertEqual(faces.shape, (6, 3, 3))
        a, b, c = faces.transpose(1, 0, 2)
        normals = np.cross(b - a, c - a)
        self.assertTrue((normals[:, 1] == 6).all())
        for point in ((a + b + c) / 3, (a * 3 + b + c) / 5, (a + b * 4 + c) / 6):
            np.testing.assert_allclose(self.grid.sample(point[:, 0], point[:, 2]), point[:, 1])
        self.assertEqual(self.grid.sample(20, 50), 0)
        self.assertEqual(self.grid.sample(24, 44), 4)

    def test_rotated_cave(self):
        vertices = self.vertices.copy()
        vertices[:, :, 0] = self.vertices[:, :, 2]
        vertices[:, :, 2] = -self.vertices[:, :, 0]
        grid = Grid(92, 'turn', vertices, self.solid)
        self.assertTrue(np.isnan(grid.sample(49, -23)))
        self.assertEqual(grid.sample(50, -20), 0)
        x, y, z = grid.faces().mean(axis=1).T
        np.testing.assert_allclose(grid.sample(x, z), y)


class RawData(unittest.TestCase):
    def setUp(self):
        self.n = 33
        self.qt = np.full((self.n, self.n), 16383, dtype='<i2')
        self.qt[0, 0] = 0
        self.qt[1, 2] = 32766
        self.solid = np.full((32, 32), 255, dtype=np.uint8)
        self.solid[1, 5] = 0
        self.spec = dict(resolution=self.n, scale=[0.25, 8, 0.5], heights='0.i16', holes='0.u8')
        self.shift = np.diag([1.0, 1.0, -1.0, 1.0])
        self.shift[:3, 3] = (9, -4, 12)

    def read(self):
        with ZipFile(BytesIO(), 'w') as stream:
            stream.writestr('0.i16', self.qt.tobytes())
            stream.writestr('0.u8', self.solid.tobytes())
            return read_grid(stream, self.spec, self.shift)

    def test_match_real_flat_levels_and_the_direction_of_the_mask(self):
        vertices, solid = self.read()
        np.testing.assert_allclose(vertices[0, 0], [9, -4, 12])
        np.testing.assert_allclose(vertices[1, 2], [9.5, 4, 11.5])
        np.testing.assert_allclose(vertices[-1, -1], [17, 0, -4])
        self.assertEqual(solid.sum(), 1023)
        self.assertFalse(solid[1, 5])
        self.assertTrue(solid[5, 1])
        self.qt[:] = 27305
        self.shift[1, 3] = -40
        self.spec['scale'][1] = 48
        self.assertAlmostEqual(float(self.read()[0][1, 1, 1]), 0)

    def test_tower_uses_the_parent_position_but_its_raster_stays_world_aligned(self):
        # The five stacked tiers of the first tower have a quarter-turn parent.
        # Following that rotation places the entire lower shaft west of its floor.
        before = self.read()
        self.shift[:3, :3] = [[0, 0, -1], [0, 1, 0], [-1, 0, 0]]
        after = self.read()
        np.testing.assert_array_equal(before[0], after[0])
        np.testing.assert_array_equal(before[1], after[1])

    def test_absent_mask_is_a_solid_grid(self):
        self.solid = np.empty(0, dtype=np.uint8)
        self.assertEqual(self.read()[1].sum(), 1024)

    def test_reject_invalid_elevations(self):
        for bad in (-1, 32767):
            self.qt[0, 0] = bad
            with self.assertRaisesRegex(ValueError, 'encoding'):
                self.read()

    def test_reject_invalid_or_truncated_mask(self):
        self.solid[0, 0] = 4
        with self.assertRaisesRegex(ValueError, 'encoding'):
            self.read()
        self.solid = self.solid[:-1]
        with self.assertRaisesRegex(ValueError, 'length'):
            self.read()

    def test_reject_invalid_coordinate_system_or_truncated_heights(self):
        for value in (0, -0.1, float('inf'), float('nan')):
            self.spec['scale'][0] = value
            with self.assertRaisesRegex(ValueError, 'spacing'):
                self.read()
        self.spec['scale'][0] = 0.25
        self.qt = self.qt[:-1]
        with self.assertRaisesRegex(ValueError, 'length'):
            self.read()

    def test_reject_unexpected_resolution_before_allocating(self):
        for bad in (True, 1, 30, 34, 8193):
            self.spec['resolution'] = bad
            with self.assertRaisesRegex(ValueError, 'resolution'):
                self.read()


class Join(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)
        self.archive = self.folder / 'survey.zip'
        self.objects = [dict(transform=179841, grid='main', draw=True, enabled=True)]
        self.doc = dict(
            format=1,
            assembly=HOTFIX_0402,
            tiers=[self.objects, [], [], []],
            grids={
                'main': dict(
                    resolution=513, scale=[0.390625, 48, 0.390625], heights='0.i16', holes='0.u8'
                )
            },
        )

    def join(self, active=True):
        with ZipFile(self.archive, 'w') as zf:
            zf.writestr('index.json', json.dumps(self.doc))
            zf.writestr('0.i16', np.full((513, 513), 27305, dtype='<i2').tobytes())
            zf.writestr('0.u8', bytes())
        nodes = {179841: (0, 'Terrain_Level1_513px'), 22: (0, 'Hidden')}
        transform = np.diag([1.0, 1.0, -1.0, 1.0])
        transform[:3, 3] = [29.5, -40, 272.5]
        scene = (nodes, None, None, lambda k: active, None, None, lambda k: transform, None)
        with patch('build_lights.read_scene', return_value=scene):
            return load_ground(self.archive, self.folder, 1)

    def test_join_uses_the_local_transform_and_component_flags(self):
        self.objects.append(dict(transform=22, grid='main', draw=False, enabled=True))
        [grid] = self.join()
        self.assertEqual(grid.key, 179841)
        self.assertEqual(grid.name, 'Terrain_Level1_513px')
        np.testing.assert_allclose(grid.vertices[-1, -1], [229.5, 0, 72.5])
        self.objects[1].update(draw=True, enabled=False)
        self.assertEqual(len(self.join()), 1)
        with self.assertRaisesRegex(ValueError, 'main terrain'):
            self.join(active=False)

    def test_refuse_mismatched_or_incomplete_scene(self):
        self.doc['assembly'] = 'older'
        with self.assertRaisesRegex(ValueError, '0.4.0.2'):
            self.join()
        self.doc['assembly'] = HOTFIX_0402
        self.objects.append(dict(self.objects[0]))
        with self.assertRaisesRegex(ValueError, 'transform reference'):
            self.join()
        self.objects[-1].update(transform=23)
        with self.assertRaisesRegex(ValueError, 'transform reference'):
            self.join()
        self.objects[-1].update(transform=22, grid='unknown')
        with self.assertRaisesRegex(ValueError, 'Unresolved'):
            self.join()
        self.objects[-1].update(grid='main', enabled='false')
        with self.assertRaisesRegex(ValueError, 'flags'):
            self.join()
        self.objects[-1].update(enabled=True)
        with self.assertRaisesRegex(ValueError, 'main terrain'):
            self.join()


class SurfaceTest(unittest.TestCase):
    @staticmethod
    def field(n=9):
        row, col = np.indices((n + 1, n + 1))
        vertices = np.stack((col, col * 0, -row), axis=-1).astype(float)
        return Grid(10, 'test', vertices, np.ones((n, n), bool))

    def test_raster_void_survives_gap_closure(self):
        field = self.field()
        seed = field.solid.copy()
        seed[3:6, 3:6] = False
        field.solid[4, 4:6] = False
        self.assertTrue(np.array_equal(join_solid(seed, field.solid), field.solid))
        self.assertFalse(join_solid(~field.solid, field.solid).any())

    def test_corners_and_edges_never_wrap(self):
        field = self.field()
        seed = np.zeros_like(field.solid)
        seed[-1, :] = True
        seed[:, -1] = True
        chosen = join_solid(seed, field.solid)
        self.assertFalse(chosen[0, 0])
        self.assertTrue(chosen[7, 7])
        self.assertFalse(chosen[4, 4])
        self.assertTrue(np.all(chosen[seed]))

    def test_flat_runs_stop_at_each_hole_and_preserve_the_steep_cell_diagonal(self):
        field = self.field()
        field.solid[4, 3:6] = False
        field.vertices[2, 2, 1] = 2
        triangles = strips(field, field.solid)
        self.assertLess(len(triangles), len(field.faces()))

        def steep(q):
            return q[q[:, :, 1].max(axis=1) > 0]

        np.testing.assert_array_equal(steep(triangles), steep(field.faces()))
        projected = sh.polygons(triangles[:, :, [0, 2]])
        actual = sh.union_all(projected)
        np.testing.assert_allclose(sh.area(projected).sum(), field.solid.sum())
        expected = sh.difference(sh.box(0, -9, 9, 0), sh.box(3, -5, 6, -4))
        self.assertTrue(sh.equals(expected, actual))
        self.assertTrue(sh.equals(expected, sh.union_all(footprints(field, field.solid))))

    def test_a_grid_below_the_room_cannot_supply_its_floor(self):
        field = self.field()
        nav = np.array([[[2, 0, -3], [3, 0, -4], [2, 0, -4]]], float)
        tree = sh.STRtree(sh.polygons(nav[:, :, [0, 2]]))
        vacant = sh.Polygon()
        self.assertTrue(native_mask(field, nav, tree, 2, vacant)[3, 2])
        field.vertices[:, :, 1] -= 5
        self.assertFalse(native_mask(field, nav, tree, 2, vacant).any())

    def test_rendered_slab_wins_only_where_it_covers_an_entire_cell(self):
        field = self.field()
        nav = np.array([[[2, 0, -3], [4, 0, -4], [2, 0, -5]]], float)
        tree = sh.STRtree(sh.polygons(nav[:, :, [0, 2]]))
        slab = sh.box(2, -4, 3.75, -3)
        chosen = native_mask(field, nav, tree, 2, slab)
        self.assertFalse(chosen[3, 2])
        self.assertTrue(chosen[3, 3])
        self.assertFalse(chosen[7, 7])

    def test_projection_cuts_on_native_boundaries_without_flattening_a_ramp(self):
        # Coordinates of the navigation survey are X, Z, Y, in metres.
        nav = np.array([[[0, 0, 0], [2, 0, 0.2], [0, 2, 0.1]]])
        slab = sh.box(0.75, 0, 1.25, 1.25)
        actual = project(nav, sh.Polygon(), slab, 2)
        x, y, z = actual.transpose(2, 0, 1)
        np.testing.assert_allclose(y, 0.1 * x + 0.05 * z - 0.145, atol=1e-6)
        shapes = sh.polygons(actual[:, :, [0, 2]])
        expected = sh.difference(sh.Polygon(nav[0, :, :2]), slab)
        self.assertTrue(sh.equals(expected, sh.union_all(shapes)))
        self.assertAlmostEqual(sh.area(expected), sh.area(shapes).sum())

    def test_projection_skips_fragments_without_a_floor(self):
        ramp = np.array([[[0, 0, 0], [2, 0, 0.2], [0, 2, 0.1]]])
        covered = sh.box(-1, -1, 5, 5)
        for world, stone in ((covered, sh.Polygon()), (sh.Polygon(), covered)):
            self.assertEqual(project(ramp, world, stone, 2).shape, (0, 3, 3))


if __name__ == '__main__':
    unittest.main()
