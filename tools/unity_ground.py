"""Read the private terrain survey in Atlas coordinates. Nothing here adds a Walk path."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from build_prefills import HOTFIX_0402

# Unity stores a full-height sample at 32766 (32766/65535 in its R16 texture).
# The two zero planes in this survey are −4 + 8 × 16383 / 32766 and
# −40 + 48 × 27305 / 32766. Both give zero to within transform rounding.
FULL_HEIGHT = 32766


@dataclass(frozen=True)
class Grid:
    key: int
    name: str
    vertices: np.ndarray
    solid: np.ndarray

    def faces(self) -> np.ndarray:
        """Split solid cells from NW to SE. Vertices are in Atlas X, Y, Z order."""
        row, col = self.solid.nonzero()
        a = self.vertices[row, col]
        b = self.vertices[row, col + 1]
        c = self.vertices[row + 1, col]
        d = self.vertices[row + 1, col + 1]
        return np.stack((a, b, c, d, c, b), axis=1).reshape(-1, 3, 3)

    def sample(self, x, z) -> np.ndarray:
        """Intersect a vertical ray with faces(), returning NaN for absent ground."""
        p = self.vertices
        dx = p[0, 1, ::2] - p[0, 0, ::2]
        dz = p[1, 0, ::2] - p[0, 0, ::2]
        ox, oz = np.asarray(x) - p[0, 0, 0], np.asarray(z) - p[0, 0, 2]
        u = (ox * dx[0] + oz * dx[1]) / (dx @ dx)
        v = (ox * dz[0] + oz * dz[1]) / (dz @ dz)
        n = len(p) - 1
        inside = (u >= 0) & (v >= 0) & (u <= n) & (v <= n)
        i = np.where(inside, np.minimum(u, n - 1), 0).astype(np.intp)
        j = np.where(inside, np.minimum(v, n - 1), 0).astype(np.intp)
        a, b = p[j, i, 1], p[j, i + 1, 1]
        c, d = p[j + 1, i, 1], p[j + 1, i + 1, 1]
        u, v = u - i, v - j
        low = a + u * (b - a) + v * (c - a)
        high = d + (1 - u) * (c - d) + (1 - v) * (b - d)
        return np.where(inside & self.solid[j, i], np.where(u + v <= 1, low, high), np.nan)


def read_grid(zf: ZipFile, spec: dict, transform: np.ndarray):
    n = spec['resolution']
    scale = np.asarray(spec['scale'], dtype=float)
    if (
        type(n) is not int
        or not 33 <= n <= 4097
        or (n - 1) & (n - 2)
        or scale.shape != (3,)
        or not np.all(np.isfinite(scale) & (scale > 0))
    ):
        raise ValueError('Invalid terrain resolution or spacing')
    heights, holes = zf.getinfo(spec['heights']), zf.getinfo(spec['holes'])
    if heights.file_size != 2 * n**2 or holes.file_size not in (0, (n - 1) ** 2):
        raise ValueError('Invalid terrain payload length')
    samples = np.frombuffer(zf.read(heights), '<i2').reshape(n, n)
    mask = np.frombuffer(zf.read(holes), np.uint8)
    if (samples < 0).any() or (samples > FULL_HEIGHT).any() or ((mask != 0) & (mask != 255)).any():
        raise ValueError('Unknown terrain sample or hole encoding')
    size = n - 1, n - 1
    solid = mask.reshape(size) == 255 if mask.size else np.ones(size, bool)
    # A Terrain uses the hierarchy for its origin but the raster stays aligned
    # to world axes. In tier I the parent of the five DeepTower fields is
    # rotated by 90 degrees. Rotating their samples moves the shaft 24 m west.
    # Atlas increases Z from north to south, the reverse of Unity.
    basis = transform[:3, :3]
    if (
        not np.isfinite(transform).all()
        or not np.allclose(basis[:, 1], [0, 1, 0])
        or not np.allclose(basis.T @ basis, np.eye(3))
        or np.linalg.det(basis) >= 0
    ):
        raise ValueError('Unsupported terrain transform')
    row, col = np.indices((n, n))
    local = np.stack((col, samples / FULL_HEIGHT, row), axis=-1)
    return local * (scale * [1, 1, -1]) + transform[:3, 3], solid


def load_ground(archive: Path, folder: Path, tier: int) -> list[Grid]:
    """Join a terrain-only export to the same build's active scene transforms."""
    from build_lights import read_scene

    if tier not in range(1, 5):
        raise ValueError('Invalid tier')
    with ZipFile(archive) as zf:
        if (
            len(set(zf.namelist())) != len(zf.namelist())
            or zf.getinfo('index.json').file_size > 1_000_000
        ):
            raise ValueError('Ambiguous terrain archive')
        doc = json.loads(zf.read('index.json'))
        if (
            type(doc['format']) is not int
            or doc['format'] != 1
            or doc['assembly'] != HOTFIX_0402
            or len(doc['tiers']) != 4
        ):
            raise ValueError('Expected Spark 0.4.0.2 terrain')
        expected = {tile['grid'] for group in doc['tiers'] for tile in group}
        if expected != doc['grids'].keys():
            raise ValueError('Unresolved terrain data')
        nodes, _, _, active, _, _, world, _ = read_scene(folder, tier, assembly=HOTFIX_0402)
        fields = []
        seen = set()
        for tile in doc['tiers'][tier - 1]:
            key = tile['transform']
            if type(key) is not int or key in seen or key not in nodes:
                raise ValueError('Invalid terrain transform reference')
            seen.add(key)
            if type(tile['draw']) is not bool or type(tile['enabled']) is not bool:
                raise ValueError('Invalid terrain visibility flags')
            if not (active(key) and tile['draw'] and tile['enabled']):
                continue
            spec = doc['grids'][tile['grid']]
            fields.append(Grid(key, nodes[key][1], *read_grid(zf, spec, world(key))))
        main = [g.key for g in fields if len(g.vertices) == 513]
        if main != [(179841, 238371, 250539, 297802)[tier - 1]]:
            raise ValueError('Missing or duplicate main terrain')
        return fields
