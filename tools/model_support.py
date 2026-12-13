"""Cull detached proxy clusters using the same room surfaces that ship to players."""

import gzip
import json
import struct
from itertools import product

import numpy as np
from build_survey import ROOT
from scipy.spatial import cKDTree
from vtkmodules.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray
from vtkmodules.vtkCommonCore import reference, vtkPoints
from vtkmodules.vtkCommonDataModel import (
    vtkCellArray,
    vtkPolyData,
    vtkStaticCellLocator,
)


def locator(points, indices):
    verts = vtkPoints()
    verts.SetData(numpy_to_vtk(np.asarray(points, dtype='f8'), deep=True))
    faces = vtkCellArray()
    faces.SetData(
        3,
        numpy_to_vtkIdTypeArray(np.asarray(indices, dtype='int64').ravel(), deep=True),
    )
    poly = vtkPolyData()
    poly.SetPoints(verts)
    poly.SetPolys(faces)
    tree = vtkStaticCellLocator()
    tree.SetDataSet(poly)
    tree.BuildLocator()
    return tree


def room(path):
    raw = gzip.decompress(path.read_bytes())
    if raw[:4] != b'ATX1':
        raise ValueError(path)
    offset = 8
    points = []
    faces = []
    count = 0
    while offset < len(raw):
        _, _, v, f = struct.unpack_from('<ihHI', raw, offset)
        offset += 12
        points.append(np.frombuffer(raw, '<i2', v * 3, offset).reshape(-1, 3))
        offset += v * 6
        faces.append(np.frombuffer(raw, '<u2', f * 3, offset).astype('int64') + count)
        offset += f * 6
        count += v
    return locator(np.concatenate(points) * 0.02, np.concatenate(faces))


def plan(n):
    # Static deck and navigation floor, including the edges outside room packs.
    survey = json.loads((ROOT / f'survey-{n}.json').read_text())
    geom = json.loads((ROOT / f'geometry-{n}.json').read_text())
    vertices = [
        (x, 0, z) for ring in survey['tiles'] for x, z in zip(ring[::2], ring[1::2], strict=True)
    ]
    faces = survey['deck']
    for j in geom['terrainMask']:
        clipped = survey['clip'].get(str(j))
        if clipped is not None:
            for i in range(0, len(clipped), 3):
                x, z, h = clipped[i : i + 3]
                faces.append(len(vertices))
                vertices.append((x, h, z))
            continue
        h, _, *xy = geom['data'][j]
        heights = survey['slopes'].get(str(j), [h] * (len(xy) // 2))
        start = len(vertices)
        vertices.extend(zip(xy[::2], heights, xy[1::2], strict=True))
        for k in range(start + 2, len(vertices)):
            faces.extend((start, k - 1, k))
    return locator(np.asarray(vertices) * 0.01, faces)


def supported_instances(n, shapes, instances):
    # Sample every local box before transforming it. A stacked crate may touch
    # another crate, but the connected group must reach the floor or room mesh.
    cloud = []
    ids = []
    boxes = []
    grid = np.array(list(product([-0.5, 0, 0.5], repeat=3)))
    for idx, (s, *row) in enumerate(instances):
        m = np.array(row).reshape(3, 4) / 1000
        for box in shapes[s][1]:
            center = m[:, :3] @ np.array(box[:3]) / 100 + m[:, 3]
            half = np.array(box[3:]) / 200
            cloud.extend((grid * box[3:]) @ m[:, :3].T / 100 + center)
            ids.extend([idx] * len(grid))
            boxes.append((idx, center, m[:, :3], half))
    cloud = np.asarray(cloud)
    ids = np.asarray(ids)
    tree = cKDTree(cloud)
    links = [set() for _ in instances]
    for idx, center, axes, half in boxes:
        radius = np.linalg.norm(abs(axes) @ half) + 0.1
        near = tree.query_ball_point(center, radius)
        local = (cloud[near] - center) @ np.linalg.pinv(axes).T
        close = np.all(abs(local) <= half + 0.09, axis=1)
        for j in set(ids[near][close]) - {idx}:
            links[idx].add(j)
            links[j].add(idx)
    anchors = set()

    def check(surface, group):
        for i in group:
            if ids[i] not in anchors and surface.FindClosestPointWithinRadius(
                cloud[i],
                0.155,
                [0.0, 0.0, 0.0],
                reference(0),
                reference(0),
                reference(0.0),
            ):
                anchors.add(ids[i])

    check(plan(n), range(len(cloud)))
    for name, x, z, _ in json.loads((ROOT / f'rooms-{n}.json').read_text()):
        if name == 'relief':
            continue
        group = np.flatnonzero((abs(cloud[:, 0] - x - 32) < 35) & (abs(cloud[:, 2] - z - 32) < 35))
        if len(group):
            check(room(ROOT / name), group)
    todo = list(anchors)
    while todo:
        j = todo.pop()
        for k in links[j] - anchors:
            anchors.add(k)
            todo.append(k)
    return [r for i, r in enumerate(instances) if i in anchors]
