"""Measure enclosed rest rooms from plan strokes and verified wooden floors."""

import json
from pathlib import Path

import numpy as np
import shapely as sh

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'


# Scene room ID -> number of active floor renderers checked against the mesh export.
# Restrict the fallback to reviewed rooms: a common ancestor can also be a whole level.
WOOD_ROOMS = (
    {179016: 34, 180475: 34},
    {285396: 11},
    {251707: 22},
    {309841: 33, 341812: 34, 306314: 22},
)

# Local mesh silhouettes in metres. Each pivot is on the floor. The trim
# and corner pieces cover only part of the 2 m square around their pivot.
WOOD = {
    'FloorWood_center': [(-1, -1), (-1, 1), (1, 1), (1, -1)],
    'FloorWood_line': [(0, -1), (0, 1), (1, 1), (1, -1)],
    'FloorWood_angle': [(-1, -1), (-1, 0), (0, 0), (0, 1), (1, 1), (1, -1)],
}


def wood_floors(tier, nodes, active, chain, world):
    expected = WOOD_ROOMS[tier - 1]
    pieces = {room: [] for room in expected}
    for tid, (_, name, *_) in nodes.items():
        if not name.startswith('FloorWood_'):
            continue
        shape = WOOD.get(name.partition(' (')[0])
        if shape is None or not active(tid):
            continue
        owner = next((parent for parent in chain(tid) if parent in expected), None)
        if owner is None:
            continue
        xyz = np.array([[x, 0, z, 1] for x, z in shape]) @ world(tid).T
        if np.max(np.abs(xyz[:, 1])) > 0.005:
            raise ValueError(f'Wooden floor {tid} is off the main level')
        pieces[owner].append(sh.Polygon(xyz[:, [0, 2]]))
    floors = {}
    for owner, tiles in pieces.items():
        # Snap the independently transformed seams to the millimetre.
        floor = sh.union_all(tiles, grid_size=0.001)
        if len(tiles) != expected[owner] or floor.geom_type != 'Polygon' or floor.interiors:
            raise ValueError(f'Incomplete wooden floor in room {owner}')
        floors[owner] = floor

    # A shelter link may refer to a door on the floor below. Follow its room
    # hierarchy instead of drawing a rectangle between the bed and the door.
    links = json.loads((DATA / 'interactions.json').read_text())[tier - 1]['links']
    beds = {}
    for bed, kind, door in links:
        if kind != 'shelter':
            continue
        for owner in floors.keys() & set(chain(bed)) & set(chain(door)):
            beds[bed] = floors[owner]
    return beds


def rest_rooms(tier, nodes, active, chain, world):
    plans = json.loads((DATA / f'geometry-{tier}.json').read_text())['plans']
    points = json.loads((DATA / 'places.json').read_text())['poi'][tier - 1]
    floors = wood_floors(tier, nodes, active, chain, world)
    segments = [np.reshape(row, (-1, 2)) for i in (1, 2, 4) for row in plans[i]]
    # Strokes are centrelines in cm. Erode each room by half a wall.
    # In open or multi-level areas, prefer a marker to an invented perimeter.
    walls = sh.MultiLineString(segments).buffer(27, join_style='mitre')
    cells = [
        sh.Polygon(ring)
        for part in sh.get_parts(walls)
        for ring in part.interiors
        if 16e4 < sh.Polygon(ring).area < 256e4
    ]
    result = {}
    for _, x, z, y, _, _, enabled, kind, _, tid in points:
        if kind != 'SleepingPlace' or not enabled or abs(y) > 0.25:
            continue
        rooms = [room for room in cells if room.contains(sh.Point(x * 100, z * 100))]
        if len(rooms) == 1:
            ring = rooms[0].simplify(3).exterior.coords
            result[tid] = [round(v) for pt in ring[:-1] for v in pt]
        elif tid in floors and floors[tid].contains(sh.Point(x, z)):
            ring = floors[tid].simplify(0.005).exterior.coords
            result[tid] = [round(v * 100) for pt in ring[:-1] for v in pt]
    return result
